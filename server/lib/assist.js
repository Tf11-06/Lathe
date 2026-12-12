// Assistant features for the automation team: a triage brief for each idea,
// reply drafts, and "Ask" over the backlog.
//
// Two halves live here:
//   1. The deterministic versions (heuristic*). They power LLM_PROVIDER=mock
//      and are the fallback whenever a real model's answer is unusable, so
//      every feature works offline and in tests.
//   2. The cleaners (clean*). Whatever a model returns is forced into the
//      catalog's ids and length limits before it is stored or shown. A model
//      can suggest; it can never write a field directly or change access.
import {
  EFFORT_OPTIONS, REPEATABILITY_OPTIONS, SYSTEM_OPTIONS, STATUSES, findById, isValidId
} from '../../shared/catalog.js'
import { payback } from '../../shared/hours.js'

export const REPLY_KINDS = ['acknowledge', 'clarify', 'update', 'decline']
export const ASSIST_LIMITS = { question: 400, line: 240, reply: 1200, list: 4, ideas: 8 }

const clip = (value, max) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
const clipLines = (value, max) => typeof value === 'string' ? value.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim().slice(0, max) : ''
const list = (value, max = ASSIST_LIMITS.list) => (Array.isArray(value) ? value : []).map(v => clip(v, ASSIST_LIMITS.line)).filter(Boolean).slice(0, max)

// ---- cleaners -----------------------------------------------------------

export const cleanBrief = data => {
  const brief = {
    summary: clip(data?.summary, ASSIST_LIMITS.line),
    approach: clip(data?.approach, 400),
    effort: isValidId(EFFORT_OPTIONS, data?.effort) ? data.effort : null,
    repeatability: isValidId(REPEATABILITY_OPTIONS, data?.repeatability) ? data.repeatability : null,
    systems: [...new Set((Array.isArray(data?.systems) ? data.systems : []).filter(s => isValidId(SYSTEM_OPTIONS, s)))],
    questions: list(data?.questions, 3),
    risks: list(data?.risks, 3)
  }
  return brief.summary && brief.approach ? brief : null
}

export const cleanReply = data => {
  const text = clipLines(data?.text, ASSIST_LIMITS.reply)
  return text ? { text } : null
}

export const cleanAnswer = (data, knownIds) => {
  const text = clipLines(data?.text, 1600)
  const ideaIds = [...new Set((Array.isArray(data?.ideaIds) ? data.ideaIds : []).map(Number).filter(id => knownIds.has(id)))].slice(0, ASSIST_LIMITS.ideas)
  return text ? { text, ideaIds } : null
}

// ---- heuristic brief ----------------------------------------------------

const SYSTEM_HINTS = [
  ['spreadsheets', /\b(spreadsheet|excel|sheet|workbook|csv|pivot|vlookup)s?\b/],
  ['email', /\b(e-?mail|inbox|outlook|gmail|mailbox)s?\b/],
  ['erp', /\b(erp|purchase order|po numbers?|pos|invoice|order|inventory|backorder|price list|vendor|gl|ledger|bank)s?\b/],
  ['crm', /\b(crm|opportunit(?:y|ies)|lead|pipeline|account record|quote)s?\b/],
  ['helpdesk', /\b(helpdesk|ticket|return request|support queue|case|macro)s?\b/],
  ['hris', /\b(hr system|hris|payroll|onboarding|timesheet|pto|new hire|benefits)s?\b/],
  ['documents', /\b(pdf|shared drive|folder|document|doc|deck|slide|scan|contract|form)s?\b/],
  ['chat', /\b(chat|slack|teams channel|standup|channel)\b/]
]

const JUDGMENT_RE = /\b(decide|judg|approve|review each|depends|negotiat|evaluate|assess|prioriti[sz]e|interpret)/
const EXCEPTION_RE = /\b(match|reconcil|exception|unless|sometimes|chase|follow up|mismatch|missing|different formats?|clean up|dedupe|duplicate)/

const PATTERNS = [
  { re: /\b(re-?key|retype|copy|paste|enter|transfer|move)\b.*\b(into|to|from)\b/, approach: 'Replace the manual copy with a scheduled sync: read the source on a timer, map the fields once, and write to the destination with a log of every run.' },
  { re: /\b(report|deck|dashboard|kpi|summary|pick list|list)\b/, approach: 'Generate it on a schedule from the source exports, and deliver the finished file to the same place people look today.' },
  { re: /\b(send|email|remind|notify|reply)\b/, approach: 'Trigger the message from the event that causes it, using an approved template, with a copy kept for audit.' },
  { re: /\b(match|reconcil|compare|check)\b/, approach: 'Auto-clear the exact matches and route only the leftovers to a short review list.' },
  { re: /\b(rename|file|sort|upload|download|save)\b/, approach: 'Watch the inbox or folder, apply the naming and filing rule automatically, and flag anything that does not fit the rule.' }
]

const DEFAULT_APPROACH = 'Map the steps with the requester, automate the repeatable part first, and keep a person on the exceptions.'

const detectSystems = text => SYSTEM_HINTS.filter(([, re]) => re.test(text)).map(([id]) => id)

const pickEffort = (systems, repeatability) => {
  let effort = 's'
  if (repeatability === 'judgment') effort = 'l'
  else if (repeatability === 'exceptions') effort = systems.length >= 3 ? 'l' : 'm'
  else if (systems.length >= 3) effort = 'm'
  else if (systems.length <= 1) effort = 'xs'
  return effort
}

const label = (options, id) => findById(options, id)?.label || ''

// idea: { title, description, sizing: { timeEach, frequency, others }, hours }
export const heuristicBrief = idea => {
  const text = `${idea.title || ''} ${idea.description || ''}`.toLowerCase()
  const systems = detectSystems(text)
  let repeatability = 'same'
  if (JUDGMENT_RE.test(text)) repeatability = 'judgment'
  else if (EXCEPTION_RE.test(text)) repeatability = 'exceptions'
  const effort = pickEffort(systems, repeatability)
  const approach = (PATTERNS.find(p => p.re.test(text)) || { approach: DEFAULT_APPROACH }).approach
  const back = payback(idea.hours, effort)
  const where = systems.length ? systems.map(s => label(SYSTEM_OPTIONS, s)).join(', ') : 'systems not named yet'
  const size = idea.hours === null || idea.hours === undefined
    ? 'Not sized yet'
    : `About ${idea.hours.toLocaleString('en-US')} hours a year`
  const questions = []
  if (!idea.sizing?.timeEach) questions.push('About how long does one run take, start to finish?')
  if (!idea.sizing?.frequency) questions.push('How often does this come up in a normal month?')
  if (!systems.length) questions.push('Which systems or files does this touch?')
  questions.push('Can you share a recent example, including one that went wrong?')
  if (repeatability !== 'same') questions.push('Which cases need a person to decide, and what do they look at?')
  const risks = []
  if (repeatability === 'judgment') risks.push('Needs judgment on most runs, so full automation is unlikely; aim to prepare the decision, not make it.')
  if (repeatability === 'exceptions') risks.push('Exceptions need a review path, or people will stop trusting the output.')
  if (systems.includes('email')) risks.push('Email formats drift; parsing rules will need an owner.')
  if (systems.length >= 3) risks.push('Three or more systems means more access requests and more places to break.')
  return cleanBrief({
    summary: `${size}. ${label(REPEATABILITY_OPTIONS, repeatability)}; touches ${where}.${back ? ` At this size it pays back in about ${back.weeks} week${back.weeks === 1 ? '' : 's'}.` : ''}`,
    approach,
    effort,
    repeatability,
    systems,
    questions,
    risks
  })
}

// ---- heuristic replies --------------------------------------------------

// ctx: { teamName, replyTargetDays, brief }
export const heuristicReply = (idea, kind, ctx = {}) => {
  const title = idea.title || 'your idea'
  const questions = (ctx.brief?.questions || []).slice(0, 2)
  const drafts = {
    acknowledge: `Thanks for sending this. "${title}" is with the ${ctx.teamName || 'team'} now and we are sizing it this week. You do not need to do anything yet; we will reply here as soon as we know whether and when we can build it.`,
    clarify: `Thanks for sending this. Before we size "${title}", ${questions.length > 1 ? 'two quick questions' : 'one quick question'}:\n${(questions.length ? questions : ['Can you share a recent example?']).map((q, i) => `${i + 1}. ${q}`).join('\n')}\nA short reply here is all we need.`,
    update: `Quick update on "${title}": it is now in ${findById(STATUSES, idea.stage)?.label || 'progress'}. We will message you here at the next step, and sooner if we need anything from you.`,
    decline: `Thanks for raising "${title}". We looked at it and it is not a fit for automation right now. If the process changes or becomes more regular, send it again and we will take another look.`
  }
  return cleanReply({ text: drafts[REPLY_KINDS.includes(kind) ? kind : 'acknowledge'] })
}

// ---- heuristic "Ask" ----------------------------------------------------

const fmt = n => Number(n || 0).toLocaleString('en-US')

// backlog: { ideas: [{ id, title, stage, stageLabel, open, hours, department, assignee, oweReply, effort, leverage }], totals }
export const heuristicAnswer = (question, backlog) => {
  const q = String(question || '').toLowerCase()
  const open = backlog.ideas.filter(i => i.open)
  const byHours = [...open].sort((a, b) => (b.hours ?? -1) - (a.hours ?? -1))
  // Whole-word match; short names such as IT must also match case, so the
  // word "it" in a sentence is not read as a department.
  const words = text => ` ${text.replace(/[^A-Za-z0-9]+/g, ' ').trim()} `
  const asked = words(String(question || ''))
  const dept = backlog.departments.find(d => d.length <= 3
    ? asked.includes(words(d))
    : asked.toLowerCase().includes(words(d).toLowerCase()))
  let picks = []
  let text = ''

  // The text is one or two lead sentences; the ideas themselves go back as
  // ids and the UI lists them underneath.
  if (dept) {
    const mine = backlog.ideas.filter(i => i.department === dept)
    picks = [...mine].sort((a, b) => (b.hours ?? -1) - (a.hours ?? -1)).slice(0, 5)
    const shipped = mine.filter(i => i.stage === 'shipped')
    text = `${dept} has sent ${mine.length} idea${mine.length === 1 ? '' : 's'}: ${mine.filter(i => i.open).length} open, ${shipped.length} shipped (${fmt(shipped.reduce((a, i) => a + (i.hours || 0), 0))} h/yr returned).`
  } else if (/\b(owe|overdue|waiting|late|reply|replies|sla|clock)\b/.test(q)) {
    picks = open.filter(i => i.oweReply).slice(0, 6)
    text = picks.length
      ? `${picks.length} open idea${picks.length === 1 ? ' is' : 's are'} waiting on a first reply.`
      : 'Nobody is waiting on a first reply. Every open idea has been answered or is still inside the target.'
  } else if (/\b(unsized|not sized|missing|size)\b/.test(q)) {
    picks = open.filter(i => i.hours === null).slice(0, 6)
    text = picks.length
      ? `${picks.length} open idea${picks.length === 1 ? ' has' : 's have'} no hours estimate yet. Ask for time per run and frequency.`
      : 'Every open idea is sized.'
  } else if (/\b(quick\w*|easy|easiest|fast\w*|pay\s?backs?|roi|leverage|low.hanging|cheap\w*)\b/.test(q)) {
    picks = open.filter(i => i.leverage !== null).sort((a, b) => b.leverage - a.leverage).slice(0, 5)
    text = picks.length
      ? `Ranked by hours returned per hour of build effort. #${picks[0].id} leads at about ${picks[0].leverage}x back in year one.`
      : 'No open idea has both hours and a build effort yet. Set effort in triage to rank by payback.'
  } else if (/\b(shipped|delivered|returned|impact|saved|done)\b/.test(q)) {
    picks = backlog.ideas.filter(i => i.stage === 'shipped').sort((a, b) => (b.hours ?? 0) - (a.hours ?? 0)).slice(0, 5)
    text = `${backlog.totals.shippedCount} automations shipped, returning about ${fmt(backlog.totals.shippedHours)} hours a year.${picks.length ? ' These returned the most.' : ''}`
  } else if (/\b(next|priorit\w*|build|focus|top|biggest|largest|important|start)\b/.test(q)) {
    picks = byHours.filter(i => ['new', 'reviewing', 'scoped'].includes(i.stage)).slice(0, 5)
    text = picks.length
      ? 'Ranked by hours returned, these are the largest ideas not yet in build.'
      : 'Nothing is waiting to be built.'
  } else {
    picks = byHours.slice(0, 3)
    text = `${open.length} open ideas represent about ${fmt(backlog.totals.openHours)} hours a year, and ${backlog.totals.shippedCount} shipped automations return about ${fmt(backlog.totals.shippedHours)}. ${backlog.totals.oweReply} idea${backlog.totals.oweReply === 1 ? ' is' : 's are'} waiting on a first reply.${picks.length ? ' The largest open ideas:' : ''}`
  }
  return { text, ideaIds: picks.map(i => i.id) }
}
