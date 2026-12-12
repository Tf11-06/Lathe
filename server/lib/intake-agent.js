// The intake assistant's conversation. Deterministic state machine:
//
//   describe ──▶ asking(timeEach) ──▶ asking(frequency) ──▶ asking(others) ──▶ confirm ──▶ filed
//      ▲             (questions already answered by the first line are skipped)   │  │
//      │                                                                          │  └─▶ editing ─▶ confirm
//      └──────────── any new text after filed / cancelled starts a new idea ◀─────┴─▶ cancelled
//
// Global intents (status, help, cancel, start over) are checked first in
// every state. Replies are channel-neutral { text, quickReplies, card } so
// they map 1:1 onto Teams Adaptive Card actions later. The LLM (mock or real)
// only extracts sizing and writes the title; it never drives the flow.
import { randomUUID } from 'crypto'
import { TIME_OPTIONS, FREQUENCY_OPTIONS, OTHERS_OPTIONS, findById, isValidId } from '../../shared/catalog.js'
import { estimateHoursPerYear, defaultHeadcount } from '../../shared/hours.js'
import { INTAKE_COPY, UI, fill, brandValues } from '../../shared/strings.js'
import { isSkip, parseAnswer, stripPrefix } from './sizing-parser.js'
import { LIMITS } from './ideas.js'

export const FIELDS = ['timeEach', 'frequency', 'others']
const OPTIONS = { timeEach: TIME_OPTIONS, frequency: FREQUENCY_OPTIONS, others: OTHERS_OPTIONS }
export const SESSION_TTL_MS = 2 * 60 * 60 * 1000

// Status questions are short and about "my ideas". A task description like
// "update the order status in the ERP" must NOT be read as one.
const STATUS_RE = /\bmy (?:ideas?|requests?|submissions?|suggestions?)\b|^(?:status|any updates?|updates?)\??$/i
const isStatusQuestion = t => t.split(/\s+/).length <= 9 && STATUS_RE.test(t)
const TRANSCRIPT_MAX = 60
const SESSIONS_PER_USER = 5
const HELP_RE = /^(help|\?|what can you do\??|how does this work\??)$/i
const CANCEL_RE = /^(cancel|never ?mind|stop|forget it|nvm)$/i
const RESTART_RE = /^(start over|restart|new idea|reset)$/i
const YES_RE = /^(y|yes|yep|yeah|sure|ok|okay|send|send it|go|do it|looks good|lgtm|submit)[.!]*$/i
const NO_RE = /^(n|no|nope|don't send|dont send)[.!]*$/i
const EDIT_RE = /^(edit|change|fix|rewrite|edit description)[.!]*$/i

const optionLabel = (field, id) => findById(OPTIONS[field], id)?.label || null

const questionMessage = (field, lead = '') => ({
  text: lead ? `${lead} ${INTAKE_COPY.questions[field]}` : INTAKE_COPY.questions[field],
  quickReplies: [
    ...OPTIONS[field].map(o => ({ label: o.label, value: { choice: { field, value: o.id } } })),
    { label: INTAKE_COPY.skip, value: { choice: { field, value: null } }, ghost: true }
  ]
})

const summaryLine = draft => {
  const parts = [draft.title]
  const time = optionLabel('timeEach', draft.sizing.timeEach)
  const freq = optionLabel('frequency', draft.sizing.frequency)
  const others = optionLabel('others', draft.sizing.others)
  if (time) parts.push(`${time} each`)
  if (freq) parts.push(freq.toLowerCase())
  if (others && draft.sizing.others !== 'not-sure') parts.push(others.toLowerCase())
  return `${parts.join(', ')}.`
}

export const draftHours = draft => estimateHoursPerYear({
  timeEach: draft.sizing.timeEach,
  frequency: draft.sizing.frequency,
  headcount: defaultHeadcount(draft.sizing.others)
})

const confirmMessage = (draft, copy, similar = []) => {
  const hours = draftHours(draft)
  return {
    // Full sentence for text-only channels (Teams); the web card shows the parts.
    text: [`${copy('confirmLead')} "${summaryLine(draft)}"`, hours === null ? copy('confirmUnsized') : copy('confirmHours', { hours }), copy('confirmAsk')].join(' '),
    card: {
      type: 'confirm',
      lead: copy('confirmLead'),
      title: draft.title,
      summary: summaryLine(draft),
      description: draft.description,
      hours,
      similar,
      answers: FIELDS.map(field => ({ field, question: INTAKE_COPY.questions[field], value: draft.sizing[field], valueLabel: optionLabel(field, draft.sizing[field]) })),
      actions: [
        { id: 'send', label: UI.chat.sendIt, primary: true },
        { id: 'edit', label: UI.chat.edit },
        { id: 'cancel', label: UI.chat.cancel, ghost: true }
      ]
    }
  }
}

export const createIntakeAgent = ({ llm, logger, clock, fileIdea, findFiledIdea, listIdeasForUser, formatDue, getWorkspace = () => null, findSimilar = () => [] }) => {
  // Team and assistant names come from the workspace on every message, so a
  // rename in Settings shows up in the very next reply.
  const copy = (key, values = {}) => fill(INTAKE_COPY[key], { ...brandValues(getWorkspace()), ...values })
  const sessions = new Map()
  // Ideas this person already sent that look like the draft, so they can
  // add to one instead of filing it twice.
  const similarFor = session => session.draft ? findSimilar(session.userId, session.draft) : []

  const purge = () => {
    const cutoff = clock() - SESSION_TTL_MS
    sessions.forEach((s, id) => { if (s.lastAt < cutoff) sessions.delete(id) })
  }

  const remember = (session, entry) => {
    session.transcript.push(entry)
    if (session.transcript.length > TRANSCRIPT_MAX) session.transcript.splice(0, session.transcript.length - TRANSCRIPT_MAX)
  }

  const say = (session, message) => {
    const msg = { id: randomUUID(), role: 'assistant', quickReplies: [], ...message }
    remember(session, { role: 'assistant', text: msg.text })
    return msg
  }

  const heard = (session, text) => remember(session, { role: 'user', text: String(text).slice(0, LIMITS.description) })

  // Clears any half-finished question or "change answer" mode.
  const clearTurn = session => {
    session.pendingField = null
    session.returnToConfirm = false
    session.retries = 0
  }

  const reply = (session, messages) => ({ sessionId: session.id, state: session.state, pendingField: session.pendingField, messages })

  const askNext = (session, lead = '') => {
    const { draft } = session
    const next = FIELDS.find(f => draft.sizing[f] === null && !draft.skipped.includes(f) && !draft.asked.includes(f))
    let message = null
    if (next) {
      session.state = 'asking'
      session.pendingField = next
      session.retries = 0
      draft.asked.push(next)
      message = say(session, questionMessage(next, lead))
    } else {
      session.state = 'confirm'
      session.pendingField = null
      message = say(session, confirmMessage(draft, copy, similarFor(session)))
      if (lead) message.text = `${lead} ${message.text}`
    }
    return message
  }

  const statusMessage = session => {
    const ideas = listIdeasForUser(session.userId).slice(0, 6)
    const lines = ideas.map(i => copy('statusLine', { id: i.id, title: i.title, stage: i.stageLabel }))
    return say(session, {
      text: ideas.length ? `${copy('statusLead')}\n${lines.join('\n')}` : copy('statusNone'),
      card: ideas.length ? { type: 'status', lead: copy('statusLead'), ideas } : null
    })
  }

  // After an interruption (status/help) mid-idea, put the current question
  // or confirm card back on screen so the person can carry on.
  const resume = session => {
    let message = null
    if (session.state === 'asking') message = say(session, questionMessage(session.pendingField))
    else if (session.state === 'confirm') message = say(session, confirmMessage(session.draft, copy, similarFor(session)))
    else if (session.state === 'editing') message = say(session, { text: copy('editPrompt'), card: { type: 'edit', description: session.draft.description } })
    return message
  }

  const startDraft = async (session, text) => {
    const description = stripPrefix(text).slice(0, LIMITS.description)
    if (description.length < 8 || description.split(/\s+/).length < 2) {
      session.state = 'describe'
      return [say(session, { text: copy('tooShort') })]
    }
    clearTurn(session)
    const sizing = await llm.extractSizing(description)
    const title = await llm.summarize(description)
    session.draft = { key: randomUUID(), description, title, sizing, skipped: [], asked: [] }
    // Each idea keeps its own transcript, starting from the line that described it.
    session.transcript = session.transcript.slice(-1)
    session.startedAt = clock()
    session.ticketId = null
    const missing = FIELDS.filter(f => sizing[f] === null).length
    logger.info('intake.started', { sessionId: session.id, prefilled: FIELDS.length - missing })
    const lead = missing ? copy('ack', { count: missing, countWord: ['One', 'Two', 'Three'][missing - 1] }) : copy('ackNone')
    return [askNext(session, lead)]
  }

  const answer = (session, field, value) => {
    const { draft } = session
    if (value === null) {
      if (!draft.skipped.includes(field)) draft.skipped.push(field)
    } else {
      draft.sizing[field] = value
      draft.skipped = draft.skipped.filter(f => f !== field)
    }
    logger.info('intake.answered', { sessionId: session.id, field, skipped: value === null })
    const backToConfirm = session.returnToConfirm
    session.returnToConfirm = false
    if (backToConfirm) {
      session.state = 'confirm'
      session.pendingField = null
      return [say(session, confirmMessage(draft, copy, similarFor(session)))]
    }
    return [askNext(session)]
  }

  const send = async (session, user, idempotencyKey) => {
    let messages = []
    if (session.state === 'filed' && session.ticketId) {
      messages = [say(session, { text: copy('alreadySent', { id: session.ticketId }) })]
    } else if (session.state !== 'confirm') {
      messages = [say(session, { text: copy('help') })]
    } else {
      const ticket = await fileIdea({
        user,
        draft: session.draft,
        transcript: session.transcript,
        intakeStartedAt: session.startedAt,
        idempotencyKey: idempotencyKey || session.draft.key
      })
      session.state = 'filed'
      session.ticketId = ticket.id
      session.pendingField = null
      logger.info('intake.filed', { sessionId: session.id, ticketId: ticket.id, durationMs: clock() - session.startedAt, sized: Boolean(session.draft.sizing.timeEach && session.draft.sizing.frequency) })
      messages = [filedMessage(session, ticket)]
    }
    return messages
  }

  const filedMessage = (session, ticket) => say(session, {
    text: copy('sent', { id: ticket.id, due: formatDue(ticket.replyDueAt) }),
    card: { type: 'filed', ideaId: ticket.id, title: ticket.title, dueAt: ticket.replyDueAt }
  })

  const cancel = session => {
    const hadDraft = Boolean(session.draft) && !['filed', 'cancelled'].includes(session.state)
    session.state = 'cancelled'
    session.pendingField = null
    session.returnToConfirm = false
    if (hadDraft) logger.info('intake.cancelled', { sessionId: session.id })
    return [say(session, { text: hadDraft ? copy('cancelled') : copy('greetingBack') })]
  }

  const handleText = async (session, user, text) => {
    const t = String(text || '').trim()
    heard(session, t)
    let messages = null

    if (!t) messages = [say(session, { text: copy('tooShort') })]
    else if (isStatusQuestion(t)) messages = [statusMessage(session), resume(session)].filter(Boolean)
    else if (HELP_RE.test(t)) messages = [say(session, { text: copy('help') }), resume(session)].filter(Boolean)
    else if (CANCEL_RE.test(t)) messages = cancel(session)
    else if (RESTART_RE.test(t)) {
      session.state = 'describe'
      session.draft = null
      clearTurn(session)
      messages = [say(session, { text: copy('greetingBack') })]
    } else if (session.state === 'asking') {
      const field = session.pendingField
      const parsed = isSkip(t, field) ? null : parseAnswer(field, t)
      if (parsed || isSkip(t, field) || session.retries >= 1) messages = answer(session, field, parsed)
      else {
        session.retries += 1
        messages = [say(session, questionMessage(field, copy('reAsk')))]
      }
    } else if (session.state === 'confirm') {
      if (YES_RE.test(t)) messages = await send(session, user)
      else if (NO_RE.test(t)) messages = cancel(session)
      else if (EDIT_RE.test(t)) messages = startEdit(session)
      else messages = [say(session, confirmMessage(session.draft, copy, similarFor(session)))]
    } else if (session.state === 'editing') {
      messages = await finishEdit(session, t)
    } else {
      messages = await startDraft(session, t)
    }
    return messages
  }

  const startEdit = session => {
    session.state = 'editing'
    session.pendingField = null
    return [say(session, { text: copy('editPrompt'), card: { type: 'edit', description: session.draft.description } })]
  }

  const finishEdit = async (session, text) => {
    const description = stripPrefix(text).slice(0, LIMITS.description)
    if (description.length < 8) return [say(session, { text: copy('tooShort') })]
    const { draft } = session
    const extracted = await llm.extractSizing(description)
    draft.description = description
    draft.title = await llm.summarize(description)
    // Keep the person's answers; only fill gaps the new text now covers.
    FIELDS.forEach(f => { if (draft.sizing[f] === null && extracted[f]) draft.sizing[f] = extracted[f] })
    session.state = 'confirm'
    return [say(session, confirmMessage(draft, copy, similarFor(session)))]
  }

  const handleChoice = (session, { field, value }) => {
    let messages = null
    const valid = FIELDS.includes(field) && (value === null || isValidId(OPTIONS[field], value))
    if (session.state !== 'asking' || field !== session.pendingField || !valid) {
      messages = [resume(session) || say(session, { text: copy('greetingBack') })]
    } else {
      heard(session, value === null ? INTAKE_COPY.skip : optionLabel(field, value))
      messages = answer(session, field, value)
    }
    return messages
  }

  const handleAction = async (session, user, { action, field, idempotencyKey }) => {
    let messages = null
    if (action === 'send') {
      heard(session, UI.chat.sendIt)
      messages = await send(session, user, idempotencyKey)
    } else if (action === 'cancel') {
      heard(session, UI.chat.cancel)
      messages = cancel(session)
    } else if (action === 'edit' && session.state === 'confirm') {
      heard(session, UI.chat.edit)
      messages = startEdit(session)
    } else if (action === 'change' && session.state === 'confirm' && FIELDS.includes(field)) {
      // Re-asks just this question; it doesn't count toward the three.
      session.state = 'asking'
      session.pendingField = field
      session.returnToConfirm = true
      session.retries = 0
      messages = [say(session, questionMessage(field))]
    } else {
      messages = [resume(session) || say(session, { text: copy('greetingBack') })]
    }
    return messages
  }

  const start = async (user, seedText = '') => {
    purge()
    // Cap open conversations per person; the oldest is dropped first.
    const mine = [...sessions.values()].filter(s => s.userId === user.id).sort((a, b) => a.lastAt - b.lastAt)
    mine.slice(0, Math.max(0, mine.length - SESSIONS_PER_USER + 1)).forEach(s => sessions.delete(s.id))
    const session = { id: randomUUID(), userId: user.id, state: 'describe', draft: null, pendingField: null, returnToConfirm: false, retries: 0, transcript: [], startedAt: clock(), lastAt: clock(), ticketId: null }
    sessions.set(session.id, session)
    const greeting = say(session, {
      text: copy('greeting', { firstName: user.greetName || user.firstName }),
      quickReplies: INTAKE_COPY.starters.map(s => ({ label: s, value: { text: s }, starter: true }))
    })
    const messages = [greeting]
    if (seedText && seedText.trim()) messages.push(...await handleText(session, user, seedText))
    return reply(session, messages)
  }

  // Returns null when the session is gone (server restart, expiry, or it
  // belongs to someone else); the route turns that into 410 SESSION_LOST.
  const handle = async (sessionId, user, input = {}) => {
    purge()
    const session = sessions.get(sessionId)
    if (!session || session.userId !== user.id) {
      const filed = input.action === 'send' && input.idempotencyKey ? findFiledIdea(user.id, input.idempotencyKey) : null
      return filed ? { sessionId, state: 'filed', pendingField: null, messages: [{ id: randomUUID(), role: 'assistant', quickReplies: [], text: copy('sent', { id: filed.id, due: formatDue(filed.replyDueAt) }), card: { type: 'filed', ideaId: filed.id, title: filed.title, dueAt: filed.replyDueAt } }] } : null
    }
    session.lastAt = clock()
    // Turns in one conversation run one at a time, so a slow LLM call or a
    // second tab can't interleave with a send.
    const run = (session.queue || Promise.resolve()).then(async () => {
      let messages = null
      if (input.choice) messages = handleChoice(session, input.choice)
      else if (input.action) messages = await handleAction(session, user, input)
      else messages = await handleText(session, user, input.text)
      return reply(session, messages)
    })
    session.queue = run.catch(() => null)
    return run
  }

  return { start, handle, sessionCount: () => sessions.size, reset: () => sessions.clear() }
}
