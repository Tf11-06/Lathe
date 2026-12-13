// Automation-team routes (the router is mounted behind requireTeam).
import express from 'express'
import { updateIdea, addComment, findTicket, audit, mergeIdea } from '../lib/ideas.js'
import { toCardView, toTeamView, toAssistIdea } from '../lib/views.js'
import { computeMetrics, computeImpact } from '../lib/metrics.js'
import { toCsv, toExportRecord } from '../lib/export.js'
import { REPLY_KINDS, ASSIST_LIMITS } from '../lib/assist.js'
import { STATUSES, findById } from '../../shared/catalog.js'
import { notFound, invalid, appError } from '../lib/errors.js'
import { isAdmin } from '../adapters/directory/workspace.js'

const PATCHABLE = ['expectedVersion', 'stage', 'reason', 'assigneeId', 'title', 'timeEach', 'frequency', 'others', 'headcount', 'systems', 'repeatability', 'effort', 'measuredHours']

export const teamRoutes = ({ config, store, directory, clock, viewCtx, intake, llm, briefIdea }) => {
  const router = express.Router()

  const existing = id => {
    const ticket = findTicket(store.read(), id)
    if (!ticket) throw notFound()
    return ticket
  }

  router.get('/board', (req, res) => {
    const ctx = viewCtx()
    const tickets = store.read().tickets
    res.json({
      cards: tickets.map(t => toCardView(t, ctx)),
      metrics: computeMetrics(tickets, ctx),
      team: directory.team().map(p => ({ id: p.id, name: p.name, initials: p.initials })),
      departments: directory.departments(),
      now: new Date(ctx.now).toISOString()
    })
  })

  router.get('/impact', (req, res) => {
    res.json({ impact: computeImpact(store.read().tickets, viewCtx()) })
  })

  router.get('/ideas/:id', (req, res) => {
    res.json({ idea: toTeamView(existing(req.params.id), viewCtx()) })
  })

  // One PATCH for stage moves, assignment and triage fields. Send
  // expectedVersion; a stale one gets 409 and the client refetches.
  router.patch('/ideas/:id', async (req, res) => {
    const body = req.body ?? {}
    const patch = Object.fromEntries(PATCHABLE.filter(k => k in body).map(k => [k, body[k]]))
    const ticket = existing(req.params.id)
    const updated = await store.mutate(state => updateIdea(state, ticket.id, patch, { by: req.user, now: clock(), directory }))
    res.json({ idea: toTeamView(updated, viewCtx()) })
  })

  router.post('/ideas/:id/comments', async (req, res) => {
    const body = req.body ?? {}
    const ticket = existing(req.params.id)
    const updated = await store.mutate(state => addComment(state, ticket.id, {
      author: req.user,
      body: body.body,
      internal: Boolean(body.internal),
      now: clock(),
      isTeam: true
    }))
    res.json({ idea: toTeamView(updated, viewCtx()) })
  })

  // Folds this idea into another one it duplicates. Returns the original.
  router.post('/ideas/:id/merge', async (req, res) => {
    const body = req.body ?? {}
    const ticket = existing(req.params.id)
    const into = existing(body.intoId)
    await store.mutate(state => mergeIdea(state, ticket.id, into.id, { by: req.user, now: clock(), expectedVersion: body.expectedVersion }))
    res.json({ idea: toTeamView(existing(into.id), viewCtx()), merged: toTeamView(existing(ticket.id), viewCtx()) })
  })

  // ---- assistant ----------------------------------------------------------

  // (Re)writes the triage brief. It is stored as a suggestion; triage fields
  // only change when someone applies it with the PATCH above.
  router.post('/ideas/:id/brief', async (req, res) => {
    const ticket = existing(req.params.id)
    await briefIdea(ticket.id)
    res.json({ idea: toTeamView(existing(ticket.id), viewCtx()) })
  })

  // Returns text for the composer. Nothing is posted until a person sends it.
  router.post('/ideas/:id/draft-reply', async (req, res) => {
    const body = req.body ?? {}
    const ticket = existing(req.params.id)
    const kind = REPLY_KINDS.includes(body.kind) ? body.kind : 'acknowledge'
    const ws = store.read().workspace
    const draft = await llm.draftReply(toAssistIdea(ticket, viewCtx()), kind, { teamName: ws.teamName, replyTargetDays: ws.replyTargetDays, brief: ticket.ai?.brief || null })
    res.json({ draft: { text: draft.text, kind, source: draft.source } })
  })

  // "Ask" over the backlog. The model gets a compact, name-free table of
  // ideas and totals; it never gets comments, notes or transcripts.
  router.post('/assist/ask', async (req, res) => {
    const body = req.body ?? {}
    const question = typeof body.question === 'string' ? body.question.replace(/\s+/g, ' ').trim().slice(0, ASSIST_LIMITS.question) : ''
    if (question.length < 3) throw invalid('Ask a question about the backlog.')
    const ctx = viewCtx()
    const tickets = store.read().tickets
    const cards = tickets.map(t => toCardView(t, ctx))
    const metrics = computeMetrics(tickets, ctx)
    const backlog = {
      departments: directory.departments(),
      totals: { open: metrics.open, openHours: metrics.openHours, shippedCount: metrics.shippedCount, shippedHours: metrics.shippedHours, oweReply: metrics.oweReply, openUnsized: metrics.openUnsized },
      ideas: cards.map(c => ({
        id: c.id,
        title: c.title,
        stage: c.stage,
        stageLabel: findById(STATUSES, c.stage)?.label || c.stage,
        open: Boolean(findById(STATUSES, c.stage)?.open),
        hours: c.hours,
        department: c.reporter.department,
        assigned: Boolean(c.assignee),
        oweReply: c.sla.oweReply,
        effort: c.effort,
        leverage: c.payback ? c.payback.leverage : null
      }))
    }
    const answer = await llm.answer(question, backlog)
    const byId = new Map(cards.map(c => [c.id, c]))
    res.json({
      answer: {
        question,
        text: answer.text,
        source: answer.source,
        ideas: answer.ideaIds.map(id => byId.get(id)).filter(Boolean).map(c => ({ id: c.id, title: c.title, stage: c.stage, hours: c.hours, department: c.reporter.department }))
      }
    })
  })

  // ---- export and demo ----------------------------------------------------

  router.get('/export/ideas.csv', async (req, res) => {
    await store.mutate(state => audit(state, { actor: req.user, action: 'export.csv', detail: `${state.tickets.length} ideas`, now: clock() }))
    res.set('content-type', 'text/csv; charset=utf-8')
    res.set('content-disposition', 'attachment; filename="lathe-ideas.csv"')
    // BOM so Excel opens UTF-8 (en dashes, accents) correctly.
    res.send(String.fromCharCode(0xFEFF) + toCsv(store.read().tickets, viewCtx()))
  })

  router.get('/export/ideas.json', async (req, res) => {
    await store.mutate(state => audit(state, { actor: req.user, action: 'export.json', detail: `${state.tickets.length} ideas`, now: clock() }))
    const ctx = viewCtx()
    res.set('content-disposition', 'attachment; filename="lathe-ideas.json"')
    res.json({ exportedAt: new Date(ctx.now).toISOString(), ideas: store.read().tickets.map(t => toExportRecord(t, ctx)) })
  })

  router.post('/admin/reset', async (req, res) => {
    // Never on a real workspace: this replaces every idea with demo data.
    if (!config.demoData) throw appError('DEMO_ONLY', 403)
    if (!isAdmin(req.user)) throw appError('FORBIDDEN_ROLE', 403)
    await store.reset()
    await store.mutate(state => audit(state, { actor: req.user, action: 'demo.reset', detail: 'Demo data restored', now: clock() }))
    // Ticket ids restart, so open conversations would point at the wrong ideas.
    intake.reset()
    res.json({ ok: true, tickets: store.read().tickets.length })
  })

  return router
}
