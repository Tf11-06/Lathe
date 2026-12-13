// Everything a signed-in employee can do with their own ideas, and with ideas
// they follow (their duplicate was merged into one). Any other idea returns
// 404 (not 403) so ids can't be probed.
import express from 'express'
import { createIdea, addComment, findTicket, markNotificationsRead, withdrawIdea } from '../lib/ideas.js'
import { toSubmitterView, toSubmitterSummary, toNotificationView } from '../lib/views.js'
import { notFound } from '../lib/errors.js'
import { isTeam } from '../adapters/directory/workspace.js'

export const submitterRoutes = ({ store, directory, llm, clock, viewCtx, briefInBackground, requireDepartment }) => {
  const router = express.Router()

  const canSee = (ticket, userId) => ticket.reporterId === userId || (ticket.followers || []).includes(userId)
  const ctxFor = req => ({ ...viewCtx(), viewerId: req.user.id })

  const ownTicket = (req) => {
    const ticket = findTicket(store.read(), req.params.id)
    if (!ticket || !canSee(ticket, req.user.id)) throw notFound()
    return ticket
  }

  router.get('/my/ideas', (req, res) => {
    const ideas = store.read().tickets
      .filter(t => canSee(t, req.user.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(t => toSubmitterSummary(t, ctxFor(req)))
    res.json({ ideas })
  })

  router.get('/my/ideas/:id', (req, res) => {
    res.json({ idea: toSubmitterView(ownTicket(req), ctxFor(req)) })
  })

  router.post('/my/ideas/:id/withdraw', async (req, res) => {
    const ticket = ownTicket(req)
    const updated = await store.mutate(state => withdrawIdea(state, ticket.id, { by: req.user, now: clock(), team: directory.team() }))
    res.json({ idea: toSubmitterView(updated, ctxFor(req)) })
  })

  router.post('/my/ideas/:id/comments', async (req, res) => {
    const body = req.body ?? {}
    const ticket = ownTicket(req)
    const updated = await store.mutate(state => addComment(state, ticket.id, {
      author: req.user,
      body: body.body,
      internal: false,
      now: clock(),
      isTeam: false,
      team: directory.team()
    }))
    res.json({ idea: toSubmitterView(updated, ctxFor(req)) })
  })

  // Direct filing: { text, sizing: { timeEach, frequency, others },
  // idempotencyKey }. A company's own chat bot, form or workflow tool can
  // call this instead of the built-in chat.
  router.post('/tickets', requireDepartment, async (req, res) => {
    const body = req.body ?? {}
    const text = typeof body.text === 'string' ? body.text : ''
    const title = text ? await llm.summarize(text) : ''
    const ticket = await store.mutate(state => createIdea(state, {
      reporter: req.user,
      description: text,
      title,
      sizing: body.sizing && typeof body.sizing === 'object' ? body.sizing : {},
      source: 'api',
      idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey.slice(0, 80) : '',
      now: clock(),
      team: directory.team()
    }))
    briefInBackground(ticket.id)
    res.status(201).json({ idea: toSubmitterView(ticket, ctxFor(req)) })
  })

  // In-app notifications. Clients poll with ?since=<last id>; a chat or email
  // notifier adapter would push the same items.
  router.get('/notifications', (req, res) => {
    const since = Number(req.query.since) || 0
    const mine = store.read().notifications.filter(n => n.userId === req.user.id)
    const items = mine.filter(n => n.id > since).slice(-30).reverse().map(toNotificationView)
    res.json({
      items,
      unread: mine.filter(n => !n.readAt).length,
      latestId: mine.length ? mine[mine.length - 1].id : since,
      team: isTeam(req.user)
    })
  })

  router.post('/notifications/read', async (req, res) => {
    const body = req.body ?? {}
    const count = await store.mutate(state => markNotificationsRead(state, req.user.id, { ids: Array.isArray(body.ids) ? body.ids : null, now: clock() }))
    res.json({ marked: count })
  })

  return router
}
