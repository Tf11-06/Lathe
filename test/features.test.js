// Duplicates, followers, withdrawal, measured hours and holidays, through the
// HTTP API on the demo workspace.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildServer } from '../server/bootstrap.js'
import { addBusinessDays, slaInfo } from '../server/lib/sla.js'
import { createJsonStore, SCHEMA_VERSION } from '../server/lib/json-store.js'

const NOW = Date.parse('2026-09-28T14:00:00Z')
const TZ = 'America/New_York'

let base = ''
let listener = null

beforeEach(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-features-'))
  const built = buildServer({ env: { NODE_ENV: 'test', LOG_LEVEL: 'error' }, overrides: { dataFile: path.join(dir, 'lathe.json') }, clock: () => NOW, logSink: () => {} })
  await new Promise(resolve => { listener = built.app.listen(0, '127.0.0.1', resolve) })
  base = `http://127.0.0.1:${listener.address().port}`
})

afterEach(async () => {
  await new Promise(resolve => listener.close(resolve))
})

const call = async (method, url, as, body) => {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { 'x-mock-user': as, ...(method !== 'GET' ? { 'x-requested-with': 'lathe', 'content-type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  return { status: res.status, json: await res.json().catch(() => null) }
}

const file = async (as, text) => (await call('POST', '/api/tickets', as, { text, sizing: { timeEach: '30-60', frequency: 'weekly' } })).json.idea.id
const team = (method, url, body) => call(method, url, 'u-maya', body)

describe('merging a duplicate', () => {
  test('closes the duplicate with a reply, and its requester follows the original', async () => {
    const original = await file('dept-finance', 'Every week I copy invoice totals from the ERP into a spreadsheet')
    const dup = await file('dept-sales', 'Each week I paste invoice totals out of the ERP into Excel')
    const before = (await team('GET', `/api/ideas/${dup}`)).json.idea
    expect(before.similar.map(s => s.id)).toContain(original)

    const merged = await team('POST', `/api/ideas/${dup}/merge`, { intoId: original, expectedVersion: before.version })
    expect(merged.status).toBe(200)
    expect(merged.json.idea).toMatchObject({ id: original, followerCount: 1 })
    expect(merged.json.idea.mergedFrom.map(m => m.id)).toEqual([dup])
    expect(merged.json.merged).toMatchObject({ stage: 'not-a-fit', duplicateOf: dup && original })

    // The sales requester: their idea says where it went, and they follow the original.
    const salesView = (await call('GET', `/api/my/ideas/${dup}`, 'dept-sales')).json.idea
    expect(salesView).toMatchObject({ stage: 'not-a-fit', duplicateOf: { id: original }, canWithdraw: false, replyDueAt: null })
    expect(salesView.comments.at(-1).body).toMatch(`#${original}`)
    const list = (await call('GET', '/api/my/ideas', 'dept-sales')).json.ideas
    expect(list.find(i => i.id === original)).toMatchObject({ following: true, department: 'Finance' })
    const followed = (await call('GET', `/api/my/ideas/${original}`, 'dept-sales')).json.idea
    expect(followed).toMatchObject({ following: true, canWithdraw: false })
    expect(JSON.stringify(followed)).not.toMatch(/"internal"|"brief"/)

    // Followers hear about moves and public replies on the original.
    const v = (await team('GET', `/api/ideas/${original}`)).json.idea.version
    await team('PATCH', `/api/ideas/${original}`, { stage: 'reviewing', expectedVersion: v })
    await team('POST', `/api/ideas/${original}/comments`, { body: 'Looking at both now.' })
    const pings = (await call('GET', '/api/notifications', 'dept-sales')).json.items.map(n => n.text)
    expect(pings.some(p => p.includes(`#${original}`) && /Reviewing/.test(p))).toBe(true)
    expect(pings.some(p => /Looking at both now/.test(p))).toBe(true)

    // A follower may reply, but may not withdraw someone else's idea.
    expect((await call('POST', `/api/my/ideas/${original}/comments`, 'dept-sales', { body: 'Same format for us.' })).status).toBe(200)
    expect((await call('POST', `/api/my/ideas/${original}/withdraw`, 'dept-sales')).json.error.code).toBe('NOT_YOURS')
    // Someone unrelated still can't see either idea.
    expect((await call('GET', `/api/my/ideas/${original}`, 'dept-it')).status).toBe(404)
  })

  test('refuses merging into itself, into a closed idea, or twice', async () => {
    const a = await file('dept-finance', 'Copy totals one')
    const b = await file('dept-sales', 'Copy totals two')
    const c = await file('dept-it', 'Copy totals three')
    expect((await team('POST', `/api/ideas/${a}/merge`, { intoId: a })).json.error.code).toBe('CANNOT_MERGE')
    await team('PATCH', `/api/ideas/${c}`, { stage: 'not-a-fit', reason: 'Out of scope' })
    expect((await team('POST', `/api/ideas/${a}/merge`, { intoId: c })).json.error.code).toBe('CANNOT_MERGE')
    expect((await team('POST', `/api/ideas/${a}/merge`, { intoId: b })).status).toBe(200)
    expect((await team('POST', `/api/ideas/${a}/merge`, { intoId: b })).json.error.code).toBe('CANNOT_MERGE')
    expect((await team('POST', `/api/ideas/${b}/merge`, { intoId: 99999 })).status).toBe(404)
    expect((await call('POST', `/api/ideas/${b}/merge`, 'dept-sales', { intoId: c })).status).toBe(403)
  })

  test('a stale version is refused', async () => {
    const a = await file('dept-finance', 'Copy totals one')
    const b = await file('dept-sales', 'Copy totals two')
    expect((await team('POST', `/api/ideas/${a}/merge`, { intoId: b, expectedVersion: 99 })).status).toBe(409)
  })
})

describe('withdrawing', () => {
  test('the requester closes their own open idea; the team hears about it; the clock stops', async () => {
    const id = await file('dept-people', 'Every new hire I email the same five documents by hand')
    const out = await call('POST', `/api/my/ideas/${id}/withdraw`, 'dept-people')
    expect(out.json.idea).toMatchObject({ stage: 'not-a-fit', closedReason: 'Withdrawn by the requester.', canWithdraw: false, replyDueAt: null, replied: false })
    expect(out.json.idea.timeline.at(-1).type).toBe('withdrawn')
    const pings = (await team('GET', '/api/notifications')).json.items
    expect(pings[0]).toMatchObject({ ticketId: id, type: 'withdrawn' })
    const card = (await team('GET', '/api/board')).json.cards.find(c => c.id === id)
    expect(card.sla.state).toBe('closed')
    expect((await call('POST', `/api/my/ideas/${id}/withdraw`, 'dept-people')).status).toBe(400)
    expect((await call('POST', `/api/my/ideas/${id}/withdraw`, 'dept-it')).status).toBe(404)
  })
})

describe('measured hours', () => {
  test('recorded on shipped ideas, validated, logged and summed on Impact', async () => {
    const before = (await team('GET', '/api/impact')).json.impact.measured
    expect(before.count).toBeGreaterThan(0)
    const shipped = (await team('GET', '/api/board')).json.cards.find(c => c.stage === 'shipped' && c.measuredHours === null)
    expect((await team('PATCH', `/api/ideas/${shipped.id}`, { measuredHours: -5 })).status).toBe(400)
    expect((await team('PATCH', `/api/ideas/${shipped.id}`, { measuredHours: 1.5 })).status).toBe(400)
    const ok = await team('PATCH', `/api/ideas/${shipped.id}`, { measuredHours: 120 })
    expect(ok.json.idea.measuredHours).toBe(120)
    expect(ok.json.idea.activity.at(-1).text).toMatch(/measured hours a year from not set to 120/)
    const after = (await team('GET', '/api/impact')).json.impact.measured
    expect(after).toMatchObject({ count: before.count + 1, measuredHours: before.measuredHours + 120 })
    const requester = (await call('GET', `/api/my/ideas/${shipped.id}`, shipped.reporter.id)).json.idea
    expect(requester.measuredHours).toBe(120)
  })
})

describe('holidays', () => {
  test('admins set them; bad dates are refused; the reply clock skips them', async () => {
    expect((await team('PATCH', '/api/workspace', { holidays: ['2026-13-40'] })).status).toBe(400)
    expect((await team('PATCH', '/api/workspace', { holidays: 'soon' })).status).toBe(400)
    const ok = await team('PATCH', '/api/workspace', { holidays: ['2026-12-25', '2026-11-26', '2026-12-25'] })
    expect(ok.json.workspace.holidays).toEqual(['2026-11-26', '2026-12-25'])
    expect((await call('PATCH', '/api/workspace', 'u-jonah', { holidays: [] })).status).toBe(403)
  })

  test('a holiday pushes the due date a business day later', () => {
    // Wed 2026-11-25 10:00 ET + 2 business days: Fri 27 without holidays,
    // Mon 30 when Thanksgiving (26th) is a holiday.
    const created = Date.parse('2026-11-25T15:00:00Z')
    expect(addBusinessDays(created, 2, TZ).toISOString()).toBe('2026-11-27T15:00:00.000Z')
    expect(addBusinessDays(created, 2, TZ, ['2026-11-26']).toISOString()).toBe('2026-11-30T15:00:00.000Z')
    const ticket = { createdAt: new Date(created).toISOString(), stage: 'new', firstReplyAt: null }
    expect(slaInfo(ticket, Date.parse('2026-11-28T15:00:00Z'), TZ, 2, ['2026-11-26']).state).toBe('owe')
  })
})

describe('team member emails', () => {
  test('are validated and must be unique', async () => {
    const ws = (await team('GET', '/api/workspace/admin')).json.workspace
    expect(ws.team[0].email).toBe('maya@ardent.example')
    const bad = ws.team.map((m, i) => i === 1 ? { ...m, email: 'not an email' } : m)
    expect((await team('PATCH', '/api/workspace', { team: bad })).status).toBe(400)
    const dup = ws.team.map((m, i) => i === 1 ? { ...m, email: 'MAYA@ardent.example' } : m)
    expect((await team('PATCH', '/api/workspace', { team: dup })).json.error.message).toMatch(/same email/)
  })
})

describe('data file upgrade to schema 3', () => {
  test('a schema 2 file gains people, holidays, emails and duplicate fields', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-migrate3-'))
    const dataFile = path.join(dir, 'lathe.json')
    fs.writeFileSync(dataFile, JSON.stringify({
      schemaVersion: 2,
      nextTicketId: 1002,
      nextCommentId: 1,
      nextEventId: 1,
      nextNotificationId: 1,
      nextAuditId: 1,
      tickets: [{ id: 1001, title: 'Old', stage: 'new', triage: { effort: null }, ai: null, comments: [], events: [] }],
      notifications: [],
      idempotency: {},
      audit: [],
      workspace: { companyName: 'Old Co', departments: [], team: [{ id: 'u-a', name: 'A', admin: true }] }
    }))
    const state = createJsonStore({ file: dataFile, logger: { warn: () => {} } }).load()
    expect(state.schemaVersion).toBe(SCHEMA_VERSION)
    expect(state.people).toEqual([])
    expect(state.workspace.holidays).toEqual([])
    expect(state.workspace.team[0].email).toBe('')
    expect(state.tickets[0]).toMatchObject({ followers: [], duplicateOf: null, measuredHours: null, title: 'Old' })
  })
})
