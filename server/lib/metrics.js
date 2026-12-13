// Board and Impact metrics. Every ratio returns its numerator and
// denominator, and unsized ideas are counted separately instead of being
// treated as zero hours.
import { STATUSES, findById } from '../../shared/catalog.js'
import { ticketHours } from './views.js'
import { slaInfo } from './sla.js'

const pct = (num, den) => den ? Math.round((num / den) * 100) : null

const ratio = (num, den) => ({ num, den, pct: pct(num, den) })

const median = values => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length ? (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) : null
}

const sumHours = list => list.reduce((acc, x) => acc + (x.hours || 0), 0)

const isOpen = t => Boolean(findById(STATUSES, t.stage)?.open)

const enrich = (tickets, { directory, now, tz, workspace }) => tickets.map(t => ({
  t,
  hours: ticketHours(t).hours,
  sla: slaInfo(t, now, tz, workspace?.replyTargetDays, workspace?.holidays),
  reporter: directory.getOrUnknown(t.reporterId)
}))

// When an idea reached Shipped (its last move there), for the trend line.
const shippedAt = t => [...t.events].reverse().find(e => e.type === 'stage' && e.to === 'shipped')?.at || t.updatedAt

export const computeMetrics = (tickets, ctx) => {
  const rows = enrich(tickets, ctx)
  const open = rows.filter(x => isOpen(x.t))
  const shipped = rows.filter(x => x.t.stage === 'shipped')
  // Reply-on-time counts ideas whose clock has resolved: replied, or past due.
  const resolved = rows.filter(x => x.sla.state === 'replied' || x.sla.state === 'overdue')
  const submitSeconds = tickets
    .filter(t => t.intakeStartedAt)
    .map(t => (new Date(t.createdAt) - new Date(t.intakeStartedAt)) / 1000)
    .filter(s => s >= 0)
  const activeDepartments = ctx.directory.departments()
  const reached = new Set(rows.map(x => x.reporter.department).filter(d => activeDepartments.includes(d)))

  return {
    total: tickets.length,
    open: open.length,
    oweReply: open.filter(x => x.sla.oweReply).length,
    openHours: sumHours(open),
    openUnsized: open.filter(x => x.hours === null).length,
    shippedHours: sumHours(shipped),
    shippedCount: shipped.length,
    departmentsReached: reached.size,
    departmentsTotal: activeDepartments.length,
    sizedAtIntake: ratio(tickets.filter(t => t.sizedAtIntake).length, tickets.length),
    slaAttainment: ratio(resolved.filter(x => x.sla.repliedOnTime).length, resolved.length),
    medianSubmitSeconds: median(submitSeconds)
  }
}

const monthKey = iso => iso.slice(0, 7)

// The last `count` calendar months ending with the one `now` falls in.
const lastMonths = (now, count) => {
  const d = new Date(now)
  return Array.from({ length: count }, (_, i) => {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (count - 1 - i), 1))
    return m.toISOString().slice(0, 7)
  })
}

export const computeImpact = (tickets, ctx) => {
  const rows = enrich(tickets, ctx)
  const board = computeMetrics(tickets, ctx)
  const shipped = rows.filter(x => x.t.stage === 'shipped')
  const open = rows.filter(x => isOpen(x.t))

  // Cumulative hours/yr in service at the end of each month: an automation
  // keeps returning its hours after the month it shipped.
  const months = lastMonths(ctx.now, 6)
  let running = shipped.filter(x => monthKey(shippedAt(x.t)) < months[0]).reduce((acc, x) => acc + (x.hours || 0), 0)
  const trend = months.map(month => {
    const inMonth = shipped.filter(x => monthKey(shippedAt(x.t)) === month)
    const added = sumHours(inMonth)
    running += added
    return { month, added, shippedCount: inMonth.length, cumulative: running }
  })

  const departments = ctx.directory.departments()
  const byDepartment = departments.map(name => {
    const mine = rows.filter(x => x.reporter.department === name)
    return {
      department: name,
      ideas: mine.length,
      requestedHours: sumHours(mine.filter(x => x.t.stage !== 'not-a-fit')),
      shippedHours: sumHours(mine.filter(x => x.t.stage === 'shipped'))
    }
  }).sort((a, b) => b.requestedHours - a.requestedHours || a.department.localeCompare(b.department))

  const byStage = STATUSES.filter(s => s.open).map(s => {
    const inStage = open.filter(x => x.t.stage === s.id)
    return { stage: s.id, label: s.label, ideas: inStage.length, hours: sumHours(inStage) }
  })

  const replyHours = rows
    .filter(x => x.t.firstReplyAt)
    .map(x => (new Date(x.t.firstReplyAt) - new Date(x.t.createdAt)) / 3600000)

  return {
    shippedHours: board.shippedHours,
    shippedCount: board.shippedCount,
    openHours: board.openHours,
    openCount: board.open,
    openUnsized: board.openUnsized,
    slaAttainment: board.slaAttainment,
    sizedAtIntake: board.sizedAtIntake,
    replyTargetDays: ctx.workspace?.replyTargetDays ?? null,
    medianFirstReplyHours: median(replyHours) === null ? null : Math.round(median(replyHours) * 10) / 10,
    // Shipped ideas whose real hours were measured afterwards, compared with
    // what was estimated for the same ideas.
    measured: (() => {
      const done = shipped.filter(x => Number.isInteger(x.t.measuredHours))
      return { count: done.length, shippedCount: shipped.length, measuredHours: done.reduce((a, x) => a + x.t.measuredHours, 0), estimatedHours: sumHours(done) }
    })(),
    trend,
    byDepartment,
    byStage
  }
}
