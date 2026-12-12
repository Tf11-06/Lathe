// Deterministic parser for the three sizing answers. It powers the mock
// assistant and is the fallback whenever a real LLM answer is unusable.
// Every function returns a catalog id or null; null means "not detected".
import { TIME_OPTIONS, FREQUENCY_OPTIONS, OTHERS_OPTIONS } from '../../shared/catalog.js'

const normalize = text => String(text || '')
  .toLowerCase()
  .replace(/[–—]/g, '-')
  .replace(/[’']/g, "'")
  .replace(/\s+/g, ' ')
  .trim()

const WORD_NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, sixty: 60, ninety: 90 }

const toNumber = value => WORD_NUMBERS[value] ?? Number(value)

// Answers that mean "skip this question". "not sure" only counts as a skip for
// time and frequency; for "anyone else?" it is a real option.
const SKIP_RE = /^(skip|pass|next|n\/?a|idk|i don't know|dont know|don't know|no idea|dunno|unsure|not sure|none|-|\.)$/

export const isSkip = (text, field) => {
  const t = normalize(text)
  return field === 'others' && /^not sure$/.test(t) ? false : SKIP_RE.test(t)
}

// Exact chip label or id ("15–30 min", "15-30", "Daily", "whole-team").
const matchOption = (options, text) => {
  const t = normalize(text)
  const found = options.find(o => normalize(o.label) === t || o.id === t)
  return found ? found.id : null
}

const minutesToTimeId = minutes => {
  let id = '2h-plus'
  if (minutes < 15) id = 'under-15'
  else if (minutes <= 30) id = '15-30'
  else if (minutes < 60) id = '30-60'
  else if (minutes <= 120) id = '1-2h'
  return id
}

const NUM = '(\\d+(?:\\.\\d+)?|a|an|one|two|three|four|five|six|ten|fifteen|twenty|thirty|forty|forty-five|sixty|ninety)'
const RANGE_MIN_RE = new RegExp('(\\d+)\\s*(?:-|to)\\s*(\\d+)\\s*(?:min|mins|minutes|m)\\b')
const RANGE_HR_RE = new RegExp('(\\d+(?:\\.\\d+)?)\\s*(?:-|to)\\s*(\\d+(?:\\.\\d+)?)\\s*(?:h|hr|hrs|hour|hours)\\b')
const MIN_RE = new RegExp(`\\b${NUM}\\s*(?:min|mins|minute|minutes|m)\\b`)
const HR_RE = new RegExp(`\\b${NUM}\\s*(?:h|hr|hrs|hour|hours)\\b`)

// Extracts minutes from things like "20 min", "about an hour", "1.5 hrs",
// "15-30 minutes", "half an hour", "a couple hours", "all morning".
export const parseMinutes = text => {
  const t = normalize(text)
  let minutes = null
  const rangeMin = t.match(RANGE_MIN_RE)
  const rangeHr = t.match(RANGE_HR_RE)
  const min = t.match(MIN_RE)
  const hr = t.match(HR_RE)
  if (rangeMin) minutes = (Number(rangeMin[1]) + Number(rangeMin[2])) / 2
  else if (rangeHr) minutes = (Number(rangeHr[1]) + Number(rangeHr[2])) / 2 * 60
  else if (/half an? hour|half hour|30ish/.test(t)) minutes = 30
  else if (/couple (?:of )?hours|few hours/.test(t)) minutes = 150
  else if (/all (?:morning|afternoon|day)|half (?:a|the) day/.test(t)) minutes = 180
  else if (/quarter (?:of an )?hour/.test(t)) minutes = 15
  else if (/(?:a )?few min|couple (?:of )?min|quick|seconds/.test(t)) minutes = 5
  else if (hr) minutes = toNumber(hr[1]) * 60 + (min ? toNumber(min[1]) : 0)
  else if (min) minutes = toNumber(min[1])
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null
}

export const parseTimeEach = text => {
  const exact = matchOption(TIME_OPTIONS, text)
  const t = normalize(text)
  const plain = /^\d+(?:\.\d+)?$/.test(t) ? Number(t) : null
  const minutes = exact ? null : (plain ?? parseMinutes(t))
  let id = exact
  if (!id && /^under 15|less than 15|<\s*15/.test(t)) id = 'under-15'
  else if (!id && /^(?:2\+|over 2|more than 2) ?h/.test(t)) id = '2h-plus'
  else if (!id && minutes !== null) id = minutesToTimeId(minutes)
  return id
}

// Order matters: "a few times a day" must win over "day", and "few times a
// week" over "week".
const FREQUENCY_RULES = [
  ['multiple-daily', /(?:multiple|several|many|few|couple (?:of )?|\d+|two|three|four|five) times (?:a|per|each) day|twice (?:a|per) day|every hour|hourly|all day long|constantly|throughout the day/],
  ['few-weekly', /(?:few|couple (?:of )?|several|\d+|two|three|four|2-3|2 or 3) times (?:a|per|each) week|twice (?:a|per) week|every other day|(?:mon|tues|wednes|thurs|fri)days? and (?:mon|tues|wednes|thurs|fri)days?/],
  ['daily', /\b(?:every|each) (?:day|morning|afternoon|evening|night|workday|business day)\b|\bdaily\b|once a day|per day|a day\b|every single day|end of (?:the )?day|each shift|every shift/],
  ['quarterly', /quarter|every 3 months|every three months/],
  ['monthly', /month|twice a month|every (?:two|2) weeks|bi-?weekly|every other week|fortnight/],
  ['weekly', /\b(?:every|each) (?:week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\bweekly\b|once a week|per week|a week\b|end of (?:the )?week|mondays|tuesdays|wednesdays|thursdays|fridays/],
  ['irregular', /irregular|sometimes|occasionally|whenever|as needed|ad hoc|random|now and then|depends|every so often|rarely|once in a while/]
]

export const parseFrequency = text => {
  const exact = matchOption(FREQUENCY_OPTIONS, text)
  const t = normalize(text)
  const rule = exact ? null : FREQUENCY_RULES.find(([, re]) => re.test(t))
  return exact || (rule ? rule[0] : null)
}

const OTHERS_RULES = [
  ['whole-team', /whole (?:team|department|dept|group|office)|entire (?:team|department|group)|everyone|everybody|all of us|the (?:whole )?team does|we all|all (?:the )?(?:reps|agents|techs|buyers)/],
  ['couple', /couple|a few (?:of us|people|others)|two of us|2 of us|three of us|3 of us|me and|coworker|co-worker|colleague|another person|one other|others do|yes|yeah|yep|some of us|a few/],
  ['not-sure', /not sure|maybe|probably|don't know|dont know|no idea|unsure|possibly/],
  ['just-me', /just me|only me|^me$|myself|^no\b|nobody|no one|noone|just i\b|only i\b|^nope|^i do$|^solo/]
]

export const parseOthers = text => {
  const exact = matchOption(OTHERS_OPTIONS, text)
  const t = normalize(text)
  const rule = exact ? null : OTHERS_RULES.find(([, re]) => re.test(t))
  return exact || (rule ? rule[0] : null)
}

// Pulls whatever sizing is stated in the first message, so the assistant only asks
// for what is missing. "Anyone else" is only taken from strong team phrases,
// never guessed from "I".
const TEAM_IN_DESCRIPTION = /whole (?:team|department)|entire team|everyone on|all of us|we all|our team (?:has to|does|spends)|every (?:rep|agent|tech|buyer) /

export const extractSizing = text => {
  const t = normalize(text)
  return {
    timeEach: parseMinutes(t) !== null ? parseTimeEach(t) : null,
    frequency: parseFrequency(t),
    others: TEAM_IN_DESCRIPTION.test(t) ? 'whole-team' : null
  }
}

export const parseAnswer = (field, text) => {
  const parsers = { timeEach: parseTimeEach, frequency: parseFrequency, others: parseOthers }
  return parsers[field] ? parsers[field](text) : null
}

// Mock title: drop the "automate:" prefix, leading "every morning I" style
// filler and trailing frequency phrases, then clip to 80 chars at a word.
const PREFIX_RE = /^\s*(?:automate|lathe)\s*:\s*/i
const LEAD_FILLER_RE = /^(?:(?:every|each) (?:day|morning|afternoon|evening|week|month|monday|tuesday|wednesday|thursday|friday|quarter)|daily|weekly|monthly|once a (?:day|week|month)|at (?:the )?end of (?:the )?(?:day|week|month))[,\s]+/i
const PRONOUN_RE = /^(?:i|we)\s+(?:have to|need to|must|manually|usually|always|spend (?:time|\w+ minutes?|\w+ hours?) )?\s*/i
const TRAIL_RE = /[,\s]+(?:(?:every|each) (?:single )?(?:day|morning|afternoon|week|month|quarter|monday|tuesday|wednesday|thursday|friday)|daily|weekly|monthly|by hand|manually)\.?$/i

export const stripPrefix = text => String(text || '').replace(PREFIX_RE, '').trim()

export const makeTitle = text => {
  let t = stripPrefix(text).replace(/\s+/g, ' ')
  for (let i = 0; i < 2; i++) t = t.replace(LEAD_FILLER_RE, '').replace(PRONOUN_RE, '')
  t = t.replace(TRAIL_RE, '').replace(TRAIL_RE, '').replace(/[.!?]+$/, '').trim()
  const clipped = t.length > 80 ? `${t.slice(0, 80).replace(/\s+\S*$/, '')}…` : t
  return clipped ? clipped[0].toUpperCase() + clipped.slice(1) : 'Untitled idea'
}
