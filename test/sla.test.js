import { addBusinessDays, businessDaysBetween, slaInfo, formatDue } from '../server/lib/sla.js'

const TZ = 'America/New_York'
// 2026-09-25 is a Friday. 15:00 EDT = 19:00Z.
const FRI = '2026-09-25T19:00:00.000Z'

describe('addBusinessDays', () => {
  test('Friday + 2 business days = Tuesday', () => {
    expect(addBusinessDays(FRI, 2, TZ).toISOString()).toBe('2026-09-29T19:00:00.000Z')
  })

  test('Monday + 2 = Wednesday', () => {
    expect(addBusinessDays('2026-09-28T14:00:00.000Z', 2, TZ).toISOString()).toBe('2026-09-30T14:00:00.000Z')
  })

  test('starting on a Saturday counts from the next weekday', () => {
    expect(addBusinessDays('2026-09-26T15:00:00.000Z', 2, TZ).toISOString()).toBe('2026-09-29T15:00:00.000Z')
  })

  test('uses the business timezone, not UTC, to find the weekend', () => {
    // Fri 22:00 EDT is already Saturday 02:00 UTC.
    expect(addBusinessDays('2026-09-26T02:00:00.000Z', 1, TZ).toISOString()).toBe('2026-09-29T02:00:00.000Z')
  })
})

describe('businessDaysBetween', () => {
  test('skips the weekend', () => {
    expect(businessDaysBetween(FRI, '2026-09-29T19:00:00.000Z', TZ)).toBe(2)
  })
})

describe('slaInfo', () => {
  const base = { createdAt: FRI, stage: 'new', firstReplyAt: null }

  test('on track before 1 business day', () => {
    expect(slaInfo(base, '2026-09-28T10:00:00.000Z', TZ).state).toBe('on-track')
  })

  test('owe a reply after 1 business day', () => {
    const info = slaInfo(base, '2026-09-28T20:00:00.000Z', TZ)
    expect(info.state).toBe('owe')
    expect(info.oweReply).toBe(true)
  })

  test('overdue after 2 business days', () => {
    const info = slaInfo(base, '2026-09-30T20:00:00.000Z', TZ)
    expect(info.state).toBe('overdue')
    expect(info.overdueDays).toBe(1)
  })

  test('moving out of New does NOT stop the clock', () => {
    expect(slaInfo({ ...base, stage: 'reviewing' }, '2026-09-30T20:00:00.000Z', TZ).state).toBe('overdue')
  })

  test('a public reply stops the clock and records on-time', () => {
    const info = slaInfo({ ...base, firstReplyAt: '2026-09-28T15:00:00.000Z' }, '2026-10-05T00:00:00.000Z', TZ)
    expect(info.state).toBe('replied')
    expect(info.repliedOnTime).toBe(true)
  })

  test('late reply is recorded as not on time', () => {
    expect(slaInfo({ ...base, firstReplyAt: '2026-10-01T15:00:00.000Z' }, '2026-10-05T00:00:00.000Z', TZ).repliedOnTime).toBe(false)
  })

  test('shipped without a reply is closed, not overdue', () => {
    expect(slaInfo({ ...base, stage: 'shipped' }, '2026-10-30T00:00:00.000Z', TZ).state).toBe('closed')
  })
})

test('formatDue', () => {
  expect(formatDue('2026-09-29T19:00:00.000Z', TZ)).toBe('Tue, Sep 29')
})

describe('daylight saving', () => {
  test('spring forward: Sat 23:30 EST + 2 business days = Tue 23:30 EDT', () => {
    expect(addBusinessDays('2026-03-08T04:30:00.000Z', 2, TZ).toISOString()).toBe('2026-03-11T03:30:00.000Z')
  })

  test('fall back: Fri 00:30 EDT + 2 business days = Tue 00:30 EST', () => {
    expect(addBusinessDays('2026-10-30T04:30:00.000Z', 2, TZ).toISOString()).toBe('2026-11-03T05:30:00.000Z')
  })
})
