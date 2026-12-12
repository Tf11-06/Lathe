import { parseTimeEach, parseFrequency, parseOthers, extractSizing, isSkip, makeTitle, stripPrefix } from '../server/lib/sizing-parser.js'

describe('parseTimeEach', () => {
  test.each([
    ['15–30 min', '15-30'],
    ['15-30', '15-30'],
    ['Under 15 min', 'under-15'],
    ['2+ hrs', '2h-plus'],
    ['20 min', '15-30'],
    ['about 20 minutes', '15-30'],
    ['5 mins', 'under-15'],
    ['a few minutes', 'under-15'],
    ['half an hour', '15-30'],
    ['45 minutes', '30-60'],
    ['an hour', '1-2h'],
    ['1 hour', '1-2h'],
    ['1.5 hrs', '1-2h'],
    ['2 hours', '1-2h'],
    ['a couple hours', '2h-plus'],
    ['3 hours', '2h-plus'],
    ['all morning', '2h-plus'],
    ['10-20 minutes', '15-30'],
    ['1-2 hours', '1-2h'],
    ['20', '15-30'],
    ['takes like 40 min', '30-60']
  ])('%s → %s', (input, expected) => {
    expect(parseTimeEach(input)).toBe(expected)
  })

  test('returns null when nothing matches', () => {
    expect(parseTimeEach('it depends on the vendor')).toBeNull()
  })
})

describe('parseFrequency', () => {
  test.each([
    ['Daily', 'daily'],
    ['daily', 'daily'],
    ['every day', 'daily'],
    ['every morning', 'daily'],
    ['once a day', 'daily'],
    ['multiple times a day', 'multiple-daily'],
    ['3 times a day', 'multiple-daily'],
    ['twice a day', 'multiple-daily'],
    ['hourly', 'multiple-daily'],
    ['a few times a week', 'few-weekly'],
    ['twice a week', 'few-weekly'],
    ['every other day', 'few-weekly'],
    ['weekly', 'weekly'],
    ['every Friday', 'weekly'],
    ['once a week', 'weekly'],
    ['monthly', 'monthly'],
    ['at month end', 'monthly'],
    ['every two weeks', 'monthly'],
    ['quarterly', 'quarterly'],
    ['every quarter', 'quarterly'],
    ['sometimes', 'irregular'],
    ['whenever a vendor sends one', 'irregular'],
    ['Irregular', 'irregular']
  ])('%s → %s', (input, expected) => {
    expect(parseFrequency(input)).toBe(expected)
  })

  test('returns null when nothing matches', () => {
    expect(parseFrequency('it takes forever')).toBeNull()
  })
})

describe('parseOthers', () => {
  test.each([
    ['Just me', 'just-me'],
    ['just me', 'just-me'],
    ['no, just me', 'just-me'],
    ['nobody else', 'just-me'],
    ['A couple of us', 'couple'],
    ['me and my manager', 'couple'],
    ['yes', 'couple'],
    ['whole team', 'whole-team'],
    ['everyone in accounting', 'whole-team'],
    ['Not sure', 'not-sure'],
    ['maybe', 'not-sure'],
    ['nope, not at all', 'just-me']
  ])('%s → %s', (input, expected) => {
    expect(parseOthers(input)).toBe(expected)
  })
})

describe('isSkip', () => {
  test('recognises skip phrases', () => {
    ['skip', 'Skip', 'pass', 'idk', "don't know", 'n/a', 'not sure'].forEach(t => expect(isSkip(t, 'timeEach')).toBe(true))
  })

  test('"not sure" is an answer, not a skip, for others', () => {
    expect(isSkip('not sure', 'others')).toBe(false)
    expect(isSkip('skip', 'others')).toBe(true)
  })
})

describe('extractSizing', () => {
  test('PRD sample: finds daily, no time, no others', () => {
    expect(extractSizing('automate: I re-key PO numbers from vendor emails into the ERP every day'))
      .toEqual({ timeEach: null, frequency: 'daily', others: null })
  })

  test('finds time and frequency in one line', () => {
    expect(extractSizing('every morning I spend 20 min copying the credit hold list into Excel'))
      .toEqual({ timeEach: '15-30', frequency: 'daily', others: null })
  })

  test('only takes "others" from strong team phrases', () => {
    expect(extractSizing('our whole team copies SOTI counts weekly').others).toBe('whole-team')
    expect(extractSizing('I copy SOTI counts weekly').others).toBeNull()
  })

  test('does not read "a month" as minutes', () => {
    expect(extractSizing('once a month I rebuild the commission sheet').timeEach).toBeNull()
  })
})

describe('makeTitle', () => {
  test.each([
    ['automate: I re-key PO numbers from vendor emails into the ERP every day', 'Re-key PO numbers from vendor emails into the ERP'],
    ['Every morning I pull the credit hold list out of the ERP and paste it into Excel', 'Pull the credit hold list out of the ERP and paste it into Excel'],
    ['Lathe: we have to copy cycle counts into the shared drive weekly.', 'Copy cycle counts into the shared drive']
  ])('%s', (input, expected) => {
    expect(makeTitle(input)).toBe(expected)
  })

  test('clips long titles at a word boundary', () => {
    const title = makeTitle('I ' + 'reconcile the vendor statement lines against open purchase orders and flag mismatches for review '.repeat(2))
    expect(title.length).toBeLessThanOrEqual(81)
    expect(title.endsWith('…')).toBe(true)
  })

  test('strips the prefix', () => {
    expect(stripPrefix('automate:   do the thing')).toBe('do the thing')
  })
})
