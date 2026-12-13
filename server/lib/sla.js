// First-reply clock: the team owes a public reply within the workspace's
// reply target (business days, 2 by default). The clock stops only on the
// first PUBLIC reply by a team member, the way helpdesk first-reply SLAs
// work. Weekends and the workspace's holidays (YYYY-MM-DD in BUSINESS_TZ)
// are skipped.
import { STATUSES, findById } from '../../shared/catalog.js'

export const DEFAULT_TARGET_DAYS = 2
const weekdayIn = (date, tz) => new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: tz }).format(date)

export const isWeekend = (date, tz) => ['Sat', 'Sun'].includes(weekdayIn(date, tz))

const dayKey = (date, tz) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: tz }).format(date)

// A day the reply clock does not count: a weekend, or a listed holiday.
export const isNonWorkingDay = (date, tz, holidays = []) => isWeekend(date, tz) || (holidays.length > 0 && holidays.includes(dayKey(date, tz)))

// Days are stepped on the wall clock in BUSINESS_TZ, not in 24-hour chunks,
// so a daylight-saving change never shifts a due time by an hour or makes a
// Sunday count as Monday.
const partsIn = (date, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-US', {
  timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
}).formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]))

const offsetAt = (ms, tz) => {
  const p = partsIn(new Date(ms), tz)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - (ms - (ms % 1000))
}

// Same wall-clock time, `k` calendar days later, in tz.
const plusCalendarDays = (from, k, tz) => {
  const start = new Date(from)
  const p = partsIn(start, tz)
  const wall = Date.UTC(p.year, p.month - 1, p.day + k, p.hour, p.minute, p.second, start.getUTCMilliseconds())
  let t = wall - offsetAt(wall, tz)
  t = wall - offsetAt(t, tz)
  return new Date(t)
}

// Same calendar day as `from` in tz, at the given local hour (decimal, 9.5 =
// 9:30). Used to give seeded ideas believable business-hours timestamps.
export const atLocalTime = (from, hour, tz) => {
  const p = partsIn(new Date(from), tz)
  const wall = Date.UTC(p.year, p.month - 1, p.day, Math.floor(hour), Math.round((hour % 1) * 60), 0)
  let t = wall - offsetAt(wall, tz)
  t = wall - offsetAt(t, tz)
  return new Date(t)
}

// Walks back `days` business days, keeping the wall-clock time.
export const subtractBusinessDays = (from, days, tz, holidays = []) => {
  let k = 0
  let counted = 0
  let result = new Date(from)
  while (counted < days) {
    k -= 1
    result = plusCalendarDays(from, k, tz)
    if (!isNonWorkingDay(result, tz, holidays)) counted += 1
  }
  return result
}

export const addBusinessDays = (from, days, tz, holidays = []) => {
  let k = 0
  let counted = 0
  let result = new Date(from)
  while (counted < days) {
    k += 1
    result = plusCalendarDays(from, k, tz)
    if (!isNonWorkingDay(result, tz, holidays)) counted += 1
  }
  return result
}

export const businessDaysBetween = (from, to, tz, holidays = []) => {
  const end = new Date(to).getTime()
  let k = 1
  let count = 0
  let next = plusCalendarDays(from, k, tz)
  while (next.getTime() <= end) {
    if (!isNonWorkingDay(next, tz, holidays)) count += 1
    k += 1
    next = plusCalendarDays(from, k, tz)
  }
  return count
}

const isOpenStage = stage => Boolean(findById(STATUSES, stage)?.open)

// state: replied | on-track | owe | overdue | closed
// "Owe a reply" starts one business day before the deadline; with a one-day
// target there is no grace period, so it goes straight to overdue.
export const slaInfo = (ticket, now, tz, targetDays = DEFAULT_TARGET_DAYS, holidays = []) => {
  const dueAt = addBusinessDays(ticket.createdAt, targetDays, tz, holidays)
  const oweAt = targetDays > 1 ? addBusinessDays(ticket.createdAt, targetDays - 1, tz, holidays) : dueAt
  const nowMs = new Date(now).getTime()
  const replied = Boolean(ticket.firstReplyAt)
  const open = isOpenStage(ticket.stage)
  let state = 'on-track'
  if (replied) state = 'replied'
  else if (!open) state = 'closed'
  else if (nowMs > dueAt.getTime()) state = 'overdue'
  else if (nowMs > oweAt.getTime()) state = 'owe'
  const overdueDays = state === 'overdue' ? Math.max(1, businessDaysBetween(dueAt, now, tz, holidays)) : 0
  const repliedOnTime = replied ? new Date(ticket.firstReplyAt).getTime() <= dueAt.getTime() : null
  return { dueAt: dueAt.toISOString(), state, overdueDays, repliedOnTime, oweReply: state === 'owe' || state === 'overdue' }
}

export const formatDue = (iso, tz) => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz }).format(new Date(iso))
