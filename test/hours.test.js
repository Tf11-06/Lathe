import { estimateHoursPerYear, defaultHeadcount } from '../shared/hours.js'

describe('estimateHoursPerYear', () => {
  test('matches the PRD sample: 15–30 min daily, just me ≈ 94', () => {
    expect(estimateHoursPerYear({ timeEach: '15-30', frequency: 'daily', headcount: 1 })).toBe(94)
  })

  test('uses range midpoints and 250-workday run counts', () => {
    expect(estimateHoursPerYear({ timeEach: 'under-15', frequency: 'multiple-daily', headcount: 1 })).toBe(125)
    expect(estimateHoursPerYear({ timeEach: '2h-plus', frequency: 'weekly', headcount: 1 })).toBe(125)
    expect(estimateHoursPerYear({ timeEach: '1-2h', frequency: 'monthly', headcount: 1 })).toBe(18)
    expect(estimateHoursPerYear({ timeEach: '30-60', frequency: 'quarterly', headcount: 1 })).toBe(3)
    expect(estimateHoursPerYear({ timeEach: '30-60', frequency: 'irregular', headcount: 1 })).toBe(9)
    expect(estimateHoursPerYear({ timeEach: '30-60', frequency: 'few-weekly', headcount: 1 })).toBe(113)
  })

  test('multiplies by headcount', () => {
    expect(estimateHoursPerYear({ timeEach: '15-30', frequency: 'daily', headcount: 5 })).toBe(469)
  })

  test('returns null when unsized', () => {
    expect(estimateHoursPerYear({ timeEach: null, frequency: 'daily', headcount: 1 })).toBeNull()
    expect(estimateHoursPerYear({ timeEach: '15-30', frequency: 'bogus', headcount: 1 })).toBeNull()
    expect(estimateHoursPerYear()).toBeNull()
  })

  test('bad headcount falls back to 1', () => {
    expect(estimateHoursPerYear({ timeEach: '15-30', frequency: 'daily', headcount: 0 })).toBe(94)
    expect(estimateHoursPerYear({ timeEach: '15-30', frequency: 'daily', headcount: NaN })).toBe(94)
  })
})

describe('defaultHeadcount', () => {
  test('maps "anyone else do this?" answers', () => {
    expect(defaultHeadcount('just-me')).toBe(1)
    expect(defaultHeadcount('couple')).toBe(2)
    expect(defaultHeadcount('whole-team')).toBe(5)
    expect(defaultHeadcount('not-sure')).toBe(1)
    expect(defaultHeadcount(null)).toBe(1)
  })
})
