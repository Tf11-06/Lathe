// Ticket ("idea") operations. Every function here runs INSIDE store.mutate(),
// gets the live state, changes it synchronously and returns the ticket.
// Throwing rolls the whole mutation back, notifications included, so a change
// and its ping are always written together (outbox style).
import {
  TIME_OPTIONS, FREQUENCY_OPTIONS, OTHERS_OPTIONS, REPEATABILITY_OPTIONS,
  SYSTEM_OPTIONS, EFFORT_OPTIONS, STATUSES, findById, isValidId
} from '../../shared/catalog.js'
import { INTAKE_COPY, fill, brandValues } from '../../shared/strings.js'
import { invalid, notFound, conflict, appError } from './errors.js'

export const LIMITS = { description: 2000, comment: 2000, title: 80, reason: 500, headcountMax: 500 }

const iso = date => new Date(date).toISOString()

const cleanText = (value, max) => typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim().slice(0, max) : ''

const nextId = (state, key) => {
  const id = state[key]
  state[key] = id + 1
  return id
}

const addEvent = (state, ticket, event) => {
  ticket.events.push({ id: nextId(state, 'nextEventId'), ...event })
}

export const notify = (state, { userId, ticketId, type, text, at }) => {
  state.notifications.push({ id: nextId(state, 'nextNotificationId'), userId, ticketId, type, text, createdAt: iso(at), readAt: null })
}

export const findTicket = (state, id) => state.tickets.find(t => t.id === Number(id)) || null

const requireTicket = (state, id) => {
  const ticket = findTicket(state, id)
  if (!ticket) throw notFound()
  return ticket
}

const checkVersion = (ticket, expectedVersion) => {
  if (expectedVersion !== undefined && expectedVersion !== null && Number(expectedVersion) !== ticket.version) throw conflict()
}

const touch = (ticket, now) => {
  ticket.version += 1
  ticket.updatedAt = iso(now)
}

const stageLabel = stage => findById(STATUSES, stage)?.label || stage

// ---- create -------------------------------------------------------------

// The same shape the API takes: text, sizing, reporter id.
// Idempotency keys are scoped per user so one person can never replay
// another person's key and get their ticket back.
export const createIdea = (state, { reporter, description, title, sizing = {}, transcript = [], intakeStartedAt = null, source = 'chat', idempotencyKey = '', now, team = [] }) => {
  const key = idempotencyKey ? `${reporter.id}:${idempotencyKey}` : ''
  const existing = key && state.idempotency[key] ? findTicket(state, state.idempotency[key]) : null
  if (existing) return existing

  const text = cleanText(description, LIMITS.description)
  if (text.length < 3) throw invalid('Describe the task in a few words.')
  const cleanSizing = {
    timeEach: isValidId(TIME_OPTIONS, sizing.timeEach) ? sizing.timeEach : null,
    frequency: isValidId(FREQUENCY_OPTIONS, sizing.frequency) ? sizing.frequency : null,
    others: isValidId(OTHERS_OPTIONS, sizing.others) ? sizing.others : null
  }
  const ticket = {
    id: nextId(state, 'nextTicketId'),
    version: 1,
    title: cleanText(title, LIMITS.title) || text.slice(0, LIMITS.title),
    description: text,
    stage: 'new',
    reporterId: reporter.id,
    sizing: cleanSizing,
    sizedAtIntake: Boolean(cleanSizing.timeEach && cleanSizing.frequency),
    triage: { headcount: null, systems: [], repeatability: null, effort: null },
    ai: null,
    assigneeId: null,
    createdAt: iso(now),
    updatedAt: iso(now),
    intakeStartedAt: intakeStartedAt ? iso(intakeStartedAt) : null,
    firstReplyAt: null,
    closedReason: null,
    lastPublicActivityBy: 'submitter',
    source,
    comments: [],
    events: [],
    transcript: transcript.slice(-60).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', text: cleanText(m.text, LIMITS.description) }))
  }
  addEvent(state, ticket, { type: 'filed', byId: reporter.id, at: iso(now) })
  state.tickets.push(ticket)
  if (key) state.idempotency[key] = ticket.id
  team.forEach(member => notify(state, {
    userId: member.id,
    ticketId: ticket.id,
    type: 'new-idea',
    text: `New idea #${ticket.id} from ${reporter.department}: ${ticket.title}`,
    at: now
  }))
  return ticket
}

// ---- comments -----------------------------------------------------------

export const addComment = (state, id, { author, body, internal = false, now, isTeam, team = [] }) => {
  const ticket = requireTicket(state, id)
  const text = cleanText(body, LIMITS.comment)
  if (!text) throw invalid('Write something first.')
  const isInternal = Boolean(internal && isTeam)
  const comment = { id: nextId(state, 'nextCommentId'), authorId: author.id, body: text, internal: isInternal, createdAt: iso(now) }
  ticket.comments.push(comment)
  if (!isInternal) {
    ticket.lastPublicActivityBy = isTeam ? 'team' : 'submitter'
    // Replying on your own idea doesn't count as the team getting back to you.
    if (isTeam && author.id !== ticket.reporterId && !ticket.firstReplyAt) ticket.firstReplyAt = iso(now)
  }
  if (!isInternal && isTeam && ticket.reporterId !== author.id) {
    const preview = text.length > 90 ? `${text.slice(0, 90)}…` : text
    notify(state, { userId: ticket.reporterId, ticketId: ticket.id, type: 'reply', text: fill(INTAKE_COPY.replyPing, { ...brandValues(state.workspace), id: ticket.id, title: ticket.title, preview }), at: now })
  }
  if (!isTeam) {
    const targets = ticket.assigneeId ? team.filter(m => m.id === ticket.assigneeId) : team
    targets.forEach(member => notify(state, { userId: member.id, ticketId: ticket.id, type: 'submitter-reply', text: `${author.name} replied on #${ticket.id}: ${ticket.title}`, at: now }))
  }
  touch(ticket, now)
  return ticket
}

// ---- stage moves --------------------------------------------------------

const applyMove = (state, ticket, { to, reason, by, now }) => {
  if (!isValidId(STATUSES, to)) throw invalid('Unknown stage.')
  const from = ticket.stage
  if (to === from) return false
  const reasonText = cleanText(reason, LIMITS.reason)
  if (to === 'not-a-fit' && reasonText.length < 3) throw appError('REASON_REQUIRED', 400)
  ticket.stage = to
  if (from === 'not-a-fit') ticket.closedReason = null
  addEvent(state, ticket, { type: 'stage', from, to, byId: by.id, at: iso(now) })
  if (to === 'not-a-fit') {
    ticket.closedReason = reasonText
    // The reason goes to the submitter as a public reply (it counts as the
    // first reply) with one clear Not a Fit ping instead of a generic one.
    ticket.comments.push({ id: nextId(state, 'nextCommentId'), authorId: by.id, body: reasonText, internal: false, createdAt: iso(now) })
    ticket.lastPublicActivityBy = 'team'
    if (!ticket.firstReplyAt) ticket.firstReplyAt = iso(now)
    notify(state, { userId: ticket.reporterId, ticketId: ticket.id, type: 'status', text: fill(INTAKE_COPY.notAFitPing, { ...brandValues(state.workspace), id: ticket.id, title: ticket.title, reason: reasonText }), at: now })
  } else if (ticket.reporterId !== by.id) {
    notify(state, { userId: ticket.reporterId, ticketId: ticket.id, type: 'status', text: fill(INTAKE_COPY.movedPing, { id: ticket.id, title: ticket.title, stage: stageLabel(to) }), at: now })
  }
  return true
}

// ---- triage edits (one PATCH covers stage, assignee and fields) ---------

const FIELD_RULES = {
  title: value => {
    const t = cleanText(value, LIMITS.title)
    if (!t) throw invalid('Title cannot be empty.')
    return t
  },
  timeEach: value => nullableId(TIME_OPTIONS, value, 'time each run'),
  frequency: value => nullableId(FREQUENCY_OPTIONS, value, 'frequency'),
  others: value => nullableId(OTHERS_OPTIONS, value, 'others doing it'),
  repeatability: value => nullableId(REPEATABILITY_OPTIONS, value, 'repeatability'),
  effort: value => nullableId(EFFORT_OPTIONS, value, 'effort'),
  headcount: value => {
    if (value === null || value === '') return null
    const n = Number(value)
    if (!Number.isInteger(n) || n < 1 || n > LIMITS.headcountMax) throw invalid(`Headcount must be a whole number from 1 to ${LIMITS.headcountMax}.`)
    return n
  },
  systems: value => {
    if (!Array.isArray(value) || !value.every(v => isValidId(SYSTEM_OPTIONS, v))) throw invalid('Unknown system.')
    return [...new Set(value)]
  }
}

function nullableId (list, value, label) {
  if (value === null || value === '') return null
  if (!isValidId(list, value)) throw invalid(`Unknown value for ${label}.`)
  return value
}

const readField = (ticket, field) => {
  if (field === 'title') return ticket.title
  if (['timeEach', 'frequency', 'others'].includes(field)) return ticket.sizing[field]
  return ticket.triage[field]
}

const writeField = (ticket, field, value) => {
  if (field === 'title') ticket.title = value
  else if (['timeEach', 'frequency', 'others'].includes(field)) ticket.sizing[field] = value
  else ticket.triage[field] = value
}

export const updateIdea = (state, id, patch, { by, now, directory }) => {
  const ticket = requireTicket(state, id)
  checkVersion(ticket, patch.expectedVersion)
  let changed = false

  Object.keys(FIELD_RULES).filter(field => field in patch).forEach(field => {
    const value = FIELD_RULES[field](patch[field])
    const before = readField(ticket, field)
    if (JSON.stringify(before) !== JSON.stringify(value)) {
      writeField(ticket, field, value)
      addEvent(state, ticket, { type: 'field', field, from: before, to: value, byId: by.id, at: iso(now) })
      changed = true
    }
  })

  if ('assigneeId' in patch) {
    const assignee = patch.assigneeId ? directory.get(patch.assigneeId) : null
    if (patch.assigneeId && (!assignee?.roles.includes('team') || assignee.archived)) throw invalid('Assignee must be an active team member.')
    const next = assignee ? assignee.id : null
    if (next !== ticket.assigneeId) {
      addEvent(state, ticket, { type: 'assignee', from: ticket.assigneeId, to: next, byId: by.id, at: iso(now) })
      ticket.assigneeId = next
      changed = true
    }
  }

  if ('stage' in patch) changed = applyMove(state, ticket, { to: patch.stage, reason: patch.reason, by, now }) || changed

  if (changed) touch(ticket, now)
  return ticket
}

// ---- assistant brief ----------------------------------------------------

// Stores the assistant's triage brief next to the idea. It is a suggestion,
// not an edit: nothing in triage changes until a person applies it, so the
// version is left alone and open drawers don't hit a 409.
export const setBrief = (state, id, { brief, source, now }) => {
  const ticket = requireTicket(state, id)
  ticket.ai = { brief, source, generatedAt: iso(now) }
  return ticket
}

// ---- audit log ----------------------------------------------------------

export const AUDIT_MAX = 500

// Workspace-level record of who changed settings, exported data or reset the
// workspace. Written in the same mutation as the change it describes.
export const audit = (state, { actor, action, detail = '', now }) => {
  state.audit.push({ id: nextId(state, 'nextAuditId'), at: iso(now), actorId: actor?.id || 'system', actorName: actor?.name || 'System', action, detail: cleanText(detail, 300) })
  if (state.audit.length > AUDIT_MAX) state.audit.splice(0, state.audit.length - AUDIT_MAX)
}

// ---- notifications ------------------------------------------------------

export const markNotificationsRead = (state, userId, { ids = null, now }) => {
  const wanted = Array.isArray(ids) ? new Set(ids.map(Number)) : null
  let count = 0
  state.notifications.forEach(n => {
    if (n.userId === userId && !n.readAt && (!wanted || wanted.has(n.id))) {
      n.readAt = iso(now)
      count += 1
    }
  })
  return count
}
