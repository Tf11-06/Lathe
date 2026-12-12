// Response shapes. Stored tickets are NEVER sent as-is: each view below is an
// explicit allowlist, so a new internal field can't leak to submitters by
// accident. Hours are computed here, on read, from the canonical sizing.
import {
  TIME_OPTIONS, FREQUENCY_OPTIONS, OTHERS_OPTIONS, REPEATABILITY_OPTIONS,
  SYSTEM_OPTIONS, EFFORT_OPTIONS, STATUSES, findById
} from '../../shared/catalog.js'
import { estimateHoursPerYear, effectiveHeadcount, formulaLine, payback } from '../../shared/hours.js'
import { similarIdeas } from './similarity.js'
import { slaInfo } from './sla.js'

const label = (list, id) => findById(list, id)?.label || null

export const ticketHours = ticket => {
  const headcount = effectiveHeadcount(ticket.sizing.others, ticket.triage.headcount)
  return {
    headcount,
    hours: estimateHoursPerYear({ timeEach: ticket.sizing.timeEach, frequency: ticket.sizing.frequency, headcount }),
    formula: formulaLine({ timeEach: ticket.sizing.timeEach, frequency: ticket.sizing.frequency, headcount })
  }
}

const person = (directory, id) => {
  const p = id ? directory.getOrUnknown(id) : null
  return p ? { id: p.id, name: p.name, initials: p.initials } : null
}

const sizingLabels = sizing => ({
  timeEach: label(TIME_OPTIONS, sizing.timeEach),
  frequency: label(FREQUENCY_OPTIONS, sizing.frequency),
  others: label(OTHERS_OPTIONS, sizing.others)
})

// ---- submitter ----------------------------------------------------------

export const toSubmitterView = (ticket, { directory, now, tz, workspace }) => {
  const { hours } = ticketHours(ticket)
  const sla = slaInfo(ticket, now, tz, workspace?.replyTargetDays)
  return {
    id: ticket.id,
    title: ticket.title,
    description: ticket.description,
    stage: ticket.stage,
    stageLabel: label(STATUSES, ticket.stage),
    hours,
    sizing: sizingLabels(ticket.sizing),
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    replied: Boolean(ticket.firstReplyAt),
    replyDueAt: ticket.firstReplyAt ? null : sla.dueAt,
    closedReason: ticket.stage === 'not-a-fit' ? ticket.closedReason : null,
    comments: ticket.comments.filter(c => !c.internal).map(c => {
      const author = directory.getOrUnknown(c.authorId)
      return {
        id: c.id,
        body: c.body,
        createdAt: c.createdAt,
        author: { name: author.name, initials: author.initials, team: author.roles.includes('team') ? (workspace?.teamName || 'Team') : null },
        mine: c.authorId === ticket.reporterId
      }
    }),
    timeline: ticket.events
      .filter(e => e.type === 'filed' || e.type === 'stage')
      .map(e => ({ id: e.id, type: e.type, to: e.to || null, toLabel: e.to ? label(STATUSES, e.to) : null, at: e.at }))
  }
}

export const toSubmitterSummary = (ticket, ctx) => {
  const view = toSubmitterView(ticket, ctx)
  const lastTeamReply = [...view.comments].reverse().find(c => c.author.team)
  return {
    id: view.id,
    title: view.title,
    stage: view.stage,
    stageLabel: view.stageLabel,
    hours: view.hours,
    createdAt: view.createdAt,
    updatedAt: view.updatedAt,
    replyCount: view.comments.filter(c => c.author.team).length,
    lastReplyAt: lastTeamReply ? lastTeamReply.createdAt : null
  }
}

// ---- team ---------------------------------------------------------------

export const toCardView = (ticket, { directory, now, tz, workspace }) => {
  const reporter = directory.getOrUnknown(ticket.reporterId)
  const { hours, headcount } = ticketHours(ticket)
  const sla = slaInfo(ticket, now, tz, workspace?.replyTargetDays)
  return {
    id: ticket.id,
    version: ticket.version,
    title: ticket.title,
    stage: ticket.stage,
    hours,
    headcount,
    sizedAtIntake: ticket.sizedAtIntake,
    reporter: { id: reporter.id, kind: reporter.kind, name: reporter.name, department: reporter.department, initials: reporter.initials },
    assignee: person(directory, ticket.assigneeId),
    repeatability: ticket.triage.repeatability,
    systems: ticket.triage.systems,
    effort: ticket.triage.effort || null,
    payback: payback(hours, ticket.triage.effort),
    hasBrief: Boolean(ticket.ai?.brief),
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    sla,
    submitterReplied: ticket.lastPublicActivityBy === 'submitter' && ticket.comments.some(c => !c.internal && c.authorId === ticket.reporterId),
    searchText: `${ticket.id} ${ticket.title} ${ticket.description} ${reporter.name} ${reporter.department} ${ticket.triage.systems.map(s => label(SYSTEM_OPTIONS, s)).join(' ')}`.toLowerCase()
  }
}

const describeEvent = (event, directory) => {
  const who = directory.getOrUnknown(event.byId).name
  const fieldLabels = { title: 'title', timeEach: 'time each run', frequency: 'frequency', others: 'others doing it', headcount: 'headcount', systems: 'systems', repeatability: 'repeatability', effort: 'build effort' }
  const lists = { timeEach: TIME_OPTIONS, frequency: FREQUENCY_OPTIONS, others: OTHERS_OPTIONS, repeatability: REPEATABILITY_OPTIONS, effort: EFFORT_OPTIONS }
  const show = (field, value) => {
    if (value === null || value === undefined || (Array.isArray(value) && !value.length)) return 'not set'
    if (field === 'systems') return value.map(v => label(SYSTEM_OPTIONS, v)).join(', ')
    return lists[field] ? label(lists[field], value) : String(value)
  }
  const text = {
    filed: () => `${who} submitted the idea`,
    stage: () => `${who} moved it from ${label(STATUSES, event.from)} to ${label(STATUSES, event.to)}`,
    assignee: () => event.to ? `${who} assigned it to ${directory.getOrUnknown(event.to).name}` : `${who} unassigned it`,
    field: () => `${who} changed ${fieldLabels[event.field] || event.field} from ${show(event.field, event.from)} to ${show(event.field, event.to)}`
  }
  return (text[event.type] || (() => `${who} updated it`))()
}

// Other ideas that look like this one (any department: the team sees all).
export const toSimilarList = (subject, { tickets = [], directory }, { limit = 3, excludeId = subject?.id ?? null } = {}) =>
  similarIdeas(subject, tickets, { limit, excludeId }).map(({ ticket, score }) => ({
    id: ticket.id,
    title: ticket.title,
    stage: ticket.stage,
    stageLabel: label(STATUSES, ticket.stage),
    hours: ticketHours(ticket).hours,
    department: directory.getOrUnknown(ticket.reporterId).department,
    score
  }))

// What the assistant is given about one idea. No names, no comments.
export const toAssistIdea = (ticket, { directory }) => ({
  id: ticket.id,
  title: ticket.title,
  description: ticket.description,
  department: directory.getOrUnknown(ticket.reporterId).department,
  stage: ticket.stage,
  stageLabel: label(STATUSES, ticket.stage),
  hours: ticketHours(ticket).hours,
  sizing: { ...ticket.sizing },
  sizingLabels: sizingLabels(ticket.sizing)
})

export const toAuditView = entry => ({ id: entry.id, at: entry.at, actor: entry.actorName, action: entry.action, detail: entry.detail })

export const toTeamView = (ticket, ctx) => {
  const { directory } = ctx
  const card = toCardView(ticket, ctx)
  const { formula } = ticketHours(ticket)
  return {
    ...card,
    description: ticket.description,
    sizing: { ...ticket.sizing },
    sizingLabels: sizingLabels(ticket.sizing),
    triage: { headcount: ticket.triage.headcount, systems: [...ticket.triage.systems], repeatability: ticket.triage.repeatability, effort: ticket.triage.effort || null },
    brief: ticket.ai?.brief ? { ...ticket.ai.brief, source: ticket.ai.source, generatedAt: ticket.ai.generatedAt } : null,
    similar: toSimilarList(ticket, ctx),
    formula,
    firstReplyAt: ticket.firstReplyAt,
    closedReason: ticket.closedReason,
    intakeStartedAt: ticket.intakeStartedAt,
    source: ticket.source,
    reporter: { ...card.reporter, title: directory.getOrUnknown(ticket.reporterId).title },
    comments: ticket.comments.map(c => {
      const author = directory.getOrUnknown(c.authorId)
      return { id: c.id, body: c.body, internal: c.internal, createdAt: c.createdAt, author: { id: author.id, name: author.name, initials: author.initials, team: author.roles.includes('team') } }
    }),
    activity: ticket.events.map(e => ({ id: e.id, type: e.type, at: e.at, text: describeEvent(e, directory) })),
    transcript: ticket.transcript.map(m => ({ role: m.role, text: m.text }))
  }
}

export const toNotificationView = n => ({ id: n.id, ticketId: n.ticketId, type: n.type, text: n.text, createdAt: n.createdAt, read: Boolean(n.readAt) })
