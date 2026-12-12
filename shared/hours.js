// Pure and dependency-free apart from the catalog, so the same formula can run
// in the browser and on the server.
import { TIME_OPTIONS, FREQUENCY_OPTIONS, OTHERS_OPTIONS, EFFORT_OPTIONS, findById } from './catalog.js'

const safeHeadcount = headcount => Number.isFinite(headcount) && headcount > 0 ? headcount : 1

// hours per year = (minutes per run × runs per year ÷ 60) × headcount
// Returns null when the idea is unsized (time or frequency missing), which the
// board shows as "Unsized" and sorts last.
export const estimateHoursPerYear = ({ timeEach, frequency, headcount } = {}) => {
  const time = findById(TIME_OPTIONS, timeEach)
  const freq = findById(FREQUENCY_OPTIONS, frequency)
  return time && freq ? Math.round((time.minutes * freq.runsPerYear / 60) * safeHeadcount(headcount)) : null
}

export const defaultHeadcount = others => {
  const option = findById(OTHERS_OPTIONS, others)
  return option ? option.headcount : 1
}

// Headcount triage set wins; otherwise it comes from "anyone else do this?".
export const effectiveHeadcount = (others, headcount) => Number.isInteger(headcount) && headcount > 0
  ? headcount
  : defaultHeadcount(others)

// The formula written out, for the triage drawer: "22.5 min × 250 ÷ 60 × 1 = 94"
export const formulaLine = ({ timeEach, frequency, headcount } = {}) => {
  const time = findById(TIME_OPTIONS, timeEach)
  const freq = findById(FREQUENCY_OPTIONS, frequency)
  const hours = estimateHoursPerYear({ timeEach, frequency, headcount })
  return time && freq
    ? `${time.minutes} min × ${freq.runsPerYear} ÷ 60 × ${safeHeadcount(headcount)} = ${hours}`
    : ''
}

export const formatHours = hours => hours === null || hours === undefined
  ? 'Unsized'
  : `~${hours.toLocaleString('en-US')} hrs/yr`

// Payback: how long the build takes to earn itself back, from the hours it
// returns each year. buildHours = effort days × 8. Returns null when either
// side is unknown. leverage = hours returned in year one per hour invested.
export const payback = (hoursPerYear, effortId) => {
  const effort = findById(EFFORT_OPTIONS, effortId)
  const ok = effort && Number.isFinite(hoursPerYear) && hoursPerYear > 0
  const buildHours = effort ? effort.days * 8 : 0
  return ok
    ? { buildHours, weeks: Math.max(1, Math.round(buildHours / (hoursPerYear / 52))), leverage: Math.round((hoursPerYear / buildHours) * 10) / 10 }
    : null
}

export const formatPayback = p => {
  let text = ''
  if (p) text = p.weeks > 104 ? 'Pays back in 2+ yrs' : p.weeks >= 52 ? `Pays back in ~${Math.round(p.weeks / 5.2) / 10} yrs` : `Pays back in ~${p.weeks} wk${p.weeks === 1 ? '' : 's'}`
  return text
}
