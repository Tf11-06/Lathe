import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildServer } from '../server/bootstrap.js'
import { encodeSession } from '../server/adapters/auth/session.js'
import { SEED_IDEAS } from '../server/lib/seed.js'

const SEED_COUNT = SEED_IDEAS.length
const NEXT_ID = 1001 + SEED_COUNT

// Monday 2026-09-28 10:00 EDT, fixed so SLA math is stable.
const NOW = Date.parse('2026-09-28T14:00:00Z')

let base = ''
let listener = null
let clockNow = NOW

const start = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-api-'))
  const built = buildServer({
    env: { NODE_ENV: 'test', LOG_LEVEL: 'error' },
    overrides: { dataFile: path.join(dir, 'tickets.json') },
    clock: () => clockNow,
    logSink: () => {}
  })
  await new Promise(resolve => { listener = built.app.listen(0, '127.0.0.1', resolve) })
  base = `http://127.0.0.1:${listener.address().port}`
  return built
}

const call = async (method, url, { as, body, headers = {} } = {}) => {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: {
      ...(as ? { 'x-mock-user': as } : {}),
      ...(method !== 'GET' ? { 'x-requested-with': 'lathe', 'content-type': 'application/json' } : {}),
      ...headers
    },
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
  })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch (err) { json = null }
  return { status: res.status, json, headers: res.headers }
}

beforeEach(async () => {
  clockNow = NOW
  await start()
})

afterEach(async () => {
  await new Promise(resolve => listener.close(resolve))
})

const chatToFiled = async (as, text, answers) => {
  const s = await call('POST', '/api/intake/start', { as, body: {} })
  let r = await call('POST', `/api/intake/${s.json.sessionId}/message`, { as, body: { text } })
  for (const a of answers) r = await call('POST', `/api/intake/${s.json.sessionId}/message`, { as, body: { text: a } })
  const confirm = r.json
  const sent = await call('POST', `/api/intake/${s.json.sessionId}/message`, { as, body: { action: 'send', idempotencyKey: 'key-1' } })
  return { sessionId: s.json.sessionId, confirm, sent: sent.json }
}

describe('PRD sample, end to end through the API', () => {
  test('chat files the next idea at ~94 hrs and it shows on the board and in My ideas', async () => {
    const { confirm, sent } = await chatToFiled('dept-procurement', 'automate: I re-key PO numbers from vendor emails into the ERP every day', ['15-30 min', 'skip'])
    expect(confirm.messages[0].card.hours).toBe(94)
    expect(sent.state).toBe('filed')
    expect(sent.messages[0].text).toContain(`Sent as idea #${NEXT_ID}. The Automation team replies by`)

    const board = await call('GET', '/api/board', { as: 'u-maya' })
    const card = board.json.cards.find(c => c.id === NEXT_ID)
    expect(card).toMatchObject({ stage: 'new', hours: 94, sizedAtIntake: true })
    expect(card.reporter.department).toBe('Procurement')

    const mine = await call('GET', '/api/my/ideas', { as: 'dept-procurement' })
    expect(mine.json.ideas[0]).toMatchObject({ id: NEXT_ID, stageLabel: 'New', hours: 94 })
  })

  test('sending twice with the same key files once', async () => {
    const { sessionId } = await chatToFiled('dept-procurement', 'I spend 20 min every day copying the open orders report into a spreadsheet', ['skip'])
    const again = await call('POST', `/api/intake/${sessionId}/message`, { as: 'dept-procurement', body: { action: 'send', idempotencyKey: 'key-1' } })
    expect(again.json.messages[0].text).toMatch(new RegExp('already in as idea #' + NEXT_ID))
    const lost = await call('POST', '/api/intake/not-a-session/message', { as: 'dept-procurement', body: { action: 'send', idempotencyKey: 'key-1' } })
    expect(lost.json.messages[0].text).toMatch(new RegExp('#' + NEXT_ID))
    const board = await call('GET', '/api/board', { as: 'u-maya' })
    expect(board.json.cards.filter(c => c.id >= NEXT_ID)).toHaveLength(1)
  })

  test('lost session returns 410 SESSION_LOST', async () => {
    const r = await call('POST', '/api/intake/nope/message', { as: 'dept-procurement', body: { text: 'hello there friend' } })
    expect(r.status).toBe(410)
    expect(r.json.error.code).toBe('SESSION_LOST')
  })
})

describe('access control', () => {
  test('not signed in → 401', async () => {
    expect((await call('GET', '/api/my/ideas')).status).toBe(401)
    expect((await call('GET', '/api/board')).status).toBe(401)
  })

  test('requester cannot reach team routes', async () => {
    expect((await call('GET', '/api/board', { as: 'dept-finance' })).status).toBe(403)
    expect((await call('GET', '/api/ideas/1001', { as: 'dept-finance' })).status).toBe(403)
    expect((await call('PATCH', '/api/ideas/1001', { as: 'dept-finance', body: { stage: 'shipped' } })).status).toBe(403)
    expect((await call('GET', '/api/export/ideas.csv', { as: 'dept-finance' })).status).toBe(403)
    expect((await call('GET', '/api/impact', { as: 'dept-finance' })).status).toBe(403)
    expect((await call('POST', '/api/admin/reset', { as: 'dept-finance', body: {} })).status).toBe(403)
  })

  test("someone else's idea is 404 for a submitter", async () => {
    const board = await call('GET', '/api/board', { as: 'u-maya' })
    const procurementIdea = board.json.cards.find(c => c.reporter.id === 'dept-procurement')
    expect((await call('GET', `/api/my/ideas/${procurementIdea.id}`, { as: 'dept-finance' })).status).toBe(404)
    expect((await call('POST', `/api/my/ideas/${procurementIdea.id}/comments`, { as: 'dept-finance', body: { body: 'hi' } })).status).toBe(404)
  })

  test('internal notes never reach the submitter view', async () => {
    const seeded = SEED_IDEAS.find(def => (def.steps || []).some(step => step.internal))
    const board = await call('GET', '/api/board', { as: 'u-maya' })
    const withNote = board.json.cards.find(c => c.title === seeded.title)
    const full = await call('GET', `/api/ideas/${withNote.id}`, { as: 'u-maya' })
    const internal = full.json.idea.comments.filter(c => c.internal)
    expect(internal.length).toBeGreaterThan(0)
    const mine = await call('GET', `/api/my/ideas/${withNote.id}`, { as: seeded.reporter })
    const raw = JSON.stringify(mine.json)
    internal.forEach(c => expect(raw).not.toContain(c.body))
    expect(mine.json.idea).not.toHaveProperty('transcript')
    expect(mine.json.idea).not.toHaveProperty('assignee')
    expect(mine.json.idea).not.toHaveProperty('activity')
  })

  test('a submitter cannot post an internal note', async () => {
    const mine = await call('GET', '/api/my/ideas', { as: 'dept-procurement' })
    const id = mine.json.ideas[0].id
    await call('POST', `/api/my/ideas/${id}/comments`, { as: 'dept-procurement', body: { body: 'sneaky', internal: true } })
    const full = await call('GET', `/api/ideas/${id}`, { as: 'u-maya' })
    expect(full.json.idea.comments.find(c => c.body === 'sneaky').internal).toBe(false)
  })

  test('CSRF: writes without the header or from another origin are blocked', async () => {
    const noHeader = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"userId":"u-maya"}' })
    expect(noHeader.status).toBe(403)
    const crossSite = await call('POST', '/api/auth/login', { body: { userId: 'u-maya' }, headers: { origin: 'https://evil.example' } })
    expect(crossSite.status).toBe(403)
  })

  test('login sets a signed HttpOnly cookie; a tampered cookie is signed out', async () => {
    const login = await call('POST', '/api/auth/login', { body: { userId: 'dept-finance' } })
    const cookie = login.headers.get('set-cookie')
    expect(cookie).toMatch(/lathe_session=.*HttpOnly.*SameSite=Lax/)
    const value = cookie.split(';')[0]
    const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: value } })
    expect((await me.json()).user.id).toBe('dept-finance')
    const forged = encodeSession('u-maya', 'wrong-secret')
    const bad = await fetch(`${base}/api/auth/me`, { headers: { cookie: `bw_session=${forged}` } })
    expect((await bad.json()).user).toBeNull()
  })

  test('unknown person cannot log in', async () => {
    expect((await call('POST', '/api/auth/login', { body: { userId: 'u-nobody' } })).status).toBe(400)
  })
})

describe('team triage', () => {
  const firstNew = async () => (await call('GET', '/api/board', { as: 'u-maya' })).json.cards.find(c => c.stage === 'new')

  test('move notifies the submitter; same-column move is a no-op', async () => {
    const card = await firstNew()
    const moved = await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { stage: 'reviewing', expectedVersion: card.version } })
    expect(moved.status).toBe(200)
    expect(moved.json.idea.stage).toBe('reviewing')
    const pings = await call('GET', '/api/notifications', { as: card.reporter.id })
    expect(pings.json.items[0].text).toMatch(/moved to Reviewing/)
    const again = await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { stage: 'reviewing' } })
    expect(again.json.idea.version).toBe(moved.json.idea.version)
  })

  test('stale version → 409', async () => {
    const card = await firstNew()
    await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { stage: 'reviewing', expectedVersion: card.version } })
    const stale = await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-jonah', body: { stage: 'scoped', expectedVersion: card.version } })
    expect(stale.status).toBe(409)
    expect(stale.json.error.code).toBe('VERSION_CONFLICT')
  })

  test('Not a Fit needs a reason, which becomes a public reply and stops the SLA clock', async () => {
    const card = await firstNew()
    const noReason = await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { stage: 'not-a-fit' } })
    expect(noReason.status).toBe(400)
    expect(noReason.json.error.code).toBe('REASON_REQUIRED')
    const ok = await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { stage: 'not-a-fit', reason: 'Already covered by an existing report.' } })
    expect(ok.json.idea.closedReason).toBe('Already covered by an existing report.')
    expect(ok.json.idea.sla.state).toBe('replied')
    const mine = await call('GET', `/api/my/ideas/${card.id}`, { as: card.reporter.id })
    expect(mine.json.idea.closedReason).toBe('Already covered by an existing report.')
    const reopened = await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { stage: 'reviewing' } })
    expect(reopened.json.idea.closedReason).toBeNull()
  })

  test('moving out of New does not stop the SLA clock; a public reply does; an internal note does not', async () => {
    const card = await firstNew()
    const moved = await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { stage: 'reviewing' } })
    expect(moved.json.idea.firstReplyAt).toBeNull()
    const note = await call('POST', `/api/ideas/${card.id}/comments`, { as: 'u-maya', body: { body: 'just for us', internal: true } })
    expect(note.json.idea.firstReplyAt).toBeNull()
    const replied = await call('POST', `/api/ideas/${card.id}/comments`, { as: 'u-maya', body: { body: 'Thanks, looking at it' } })
    expect(replied.json.idea.firstReplyAt).not.toBeNull()
  })

  test('triage edits recompute hours; headcount is validated', async () => {
    const card = await firstNew()
    const r = await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { timeEach: '15-30', frequency: 'daily', headcount: 3 } })
    expect(r.json.idea.hours).toBe(281)
    expect(r.json.idea.formula).toBe('22.5 min × 250 ÷ 60 × 3 = 281')
    expect(r.json.idea.activity.some(a => /changed headcount/.test(a.text))).toBe(true)
    expect((await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { headcount: '5x' } })).status).toBe(400)
    expect((await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { headcount: 0 } })).status).toBe(400)
    expect((await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { systems: ['nope'] } })).status).toBe(400)
    expect((await call('PATCH', `/api/ideas/${card.id}`, { as: 'u-maya', body: { assigneeId: 'dept-finance' } })).status).toBe(400)
  })

  test('exports every idea as CSV and JSON', async () => {
    const csv = await fetch(`${base}/api/export/ideas.csv`, { headers: { 'x-mock-user': 'u-maya' } })
    const text = await csv.text()
    expect(csv.headers.get('content-type')).toMatch(/text\/csv/)
    const lines = text.replace(/^\uFEFF/, '').split('\r\n')
    expect(lines[0].split(',')).toContain('hours_per_year')
    expect(lines).toHaveLength(SEED_COUNT + 1)
    const json = await call('GET', '/api/export/ideas.json', { as: 'u-maya' })
    expect(json.json.ideas).toHaveLength(SEED_COUNT)
    expect(json.json.ideas[0]).toHaveProperty('comments')
  })

  test('a formula-looking cell is defused in the CSV', async () => {
    await call('POST', '/api/tickets', { as: 'dept-finance', body: { text: '=HYPERLINK("http://x") copy totals daily' } })
    const csv = await (await fetch(`${base}/api/export/ideas.csv`, { headers: { 'x-mock-user': 'u-maya' } })).text()
    expect(csv).toContain("'=HYPERLINK")
  })

  test('reset restores demo data', async () => {
    await chatToFiled('dept-procurement', 'I spend 20 min every day copying the open orders report into a spreadsheet', ['skip'])
    const r = await call('POST', '/api/admin/reset', { as: 'u-maya', body: {} })
    expect(r.json.tickets).toBe(SEED_COUNT)
  })
})

describe('request hygiene', () => {
  test('invalid JSON → 400 with the standard error shape', async () => {
    const r = await call('POST', '/api/auth/login', { body: '{ nope' })
    expect(r.status).toBe(400)
    expect(r.json.error).toMatchObject({ code: 'VALIDATION' })
    expect(r.json.error.requestId).toBeTruthy()
  })

  test('no body at all does not crash', async () => {
    const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'x-requested-with': 'lathe' } })
    expect(r.status).toBe(400)
  })

  test('oversized body → 413', async () => {
    const r = await call('POST', '/api/auth/login', { body: { userId: 'x'.repeat(40000) } })
    expect(r.status).toBe(413)
  })

  test('security headers are set', async () => {
    const r = await fetch(`${base}/api/health`)
    const csp = r.headers.get('content-security-policy')
    expect(csp).toMatch(/default-src 'self'/)
    expect(csp).toMatch(/frame-ancestors 'self' https:\/\/teams\.microsoft\.com/)
    expect(r.headers.get('x-frame-options')).toBeNull()
    expect(r.headers.get('x-request-id')).toBeTruthy()
  })

  test('unknown API route → 404 JSON, repo files are not served', async () => {
    expect((await call('GET', '/api/nope', { as: 'u-maya' })).status).toBe(404)
    expect((await fetch(`${base}/package.json`)).status).toBe(404)
    expect((await fetch(`${base}/data/tickets.json`)).status).toBe(404)
    expect((await fetch(`${base}/shared/hours.js`)).status).toBe(200)
  })
})

describe('review regressions', () => {
  test('a malformed session cookie reads as signed out, not a 500', async () => {
    const r = await fetch(`${base}/api/auth/me`, { headers: { cookie: 'bw_session=%E0%A4%A' } })
    expect(r.status).toBe(200)
    expect((await r.json()).user).toBeNull()
    const page = await fetch(`${base}/`, { headers: { cookie: 'bw_session=%E0%A4%A' } })
    expect(page.status).toBe(200)
  })

  test('an unexpected Host header is refused (DNS rebinding)', async () => {
    const http = await import('http')
    const status = await new Promise(resolve => {
      const req = http.request({ host: '127.0.0.1', port: listener.address().port, path: '/api/auth/people', headers: { host: 'evil.example:3210' } }, res => resolve(res.statusCode))
      req.end()
    })
    expect(status).toBe(421)
  })

  test("a team member replying on their own idea doesn't stop the reply clock", async () => {
    const created = await call('POST', '/api/tickets', { as: 'u-jonah', body: { text: 'I rebuild the weekly deployment report by hand' } })
    const id = created.json.idea.id
    const r = await call('POST', `/api/ideas/${id}/comments`, { as: 'u-jonah', body: { body: 'Adding detail: it has 4 tabs.' } })
    expect(r.json.idea.firstReplyAt).toBeNull()
  })

  test('health says less when signed out', async () => {
    expect(Object.keys((await call('GET', '/api/health')).json).sort()).toEqual(['ok', 'version'])
    expect((await call('GET', '/api/health', { as: 'u-maya' })).json.tickets).toBe(SEED_COUNT)
  })
})

describe('department sign-in', () => {
  test('the picker lists the ten departments plus the automation team, and nothing else', async () => {
    const r = await call('GET', '/api/auth/people')
    const departments = r.json.people.filter(p => p.kind === 'department').map(p => p.department)
    expect(departments).toEqual(['Finance', 'Customer Support', 'Operations', 'Sales', 'Procurement', 'Marketing', 'People', 'IT', 'Warehouse', 'Leadership'])
    expect(r.json.people.filter(p => p.team).map(p => p.name)).toEqual(['Maya Okafor', 'Jonah Reyes', 'Priya Venkat'])
    expect(r.json.people.filter(p => p.admin).map(p => p.name)).toEqual(['Maya Okafor'])
    expect(r.json.people).toHaveLength(13)
  })

  test('a department account is greeted as a team and files under its department', async () => {
    const s = await call('POST', '/api/intake/start', { as: 'dept-it', body: {} })
    expect(s.json.messages[0].text).toMatch(/^Hi IT team\./)
    const created = await call('POST', '/api/tickets', { as: 'dept-it', body: { text: 'I rotate the shared test device logins by hand every week' } })
    const board = await call('GET', '/api/board', { as: 'u-maya' })
    const card = board.json.cards.find(c => c.id === created.json.idea.id)
    expect(card.reporter).toMatchObject({ kind: 'department', department: 'IT' })
  })

  test('only team accounts can reach the board', async () => {
    expect((await call('GET', '/api/board', { as: 'dept-leadership' })).status).toBe(403)
    expect((await call('GET', '/api/board', { as: 'u-jonah' })).status).toBe(200)
  })

  test('every department has at least one idea in the demo data', async () => {
    const board = await call('GET', '/api/board', { as: 'u-maya' })
    expect(board.json.metrics.departmentsReached).toBe(board.json.metrics.departmentsTotal)
  })
})

describe('impact', () => {
  test('reports shipped and waiting hours with a six-month trend', async () => {
    const r = await call('GET', '/api/impact', { as: 'u-priya' })
    const impact = r.json.impact
    expect(impact.shippedHours).toBeGreaterThan(0)
    expect(impact.trend).toHaveLength(6)
    expect(impact.trend[5].cumulative).toBe(impact.shippedHours)
    expect(impact.byDepartment).toHaveLength(10)
    expect(impact.byStage.map(s => s.stage)).toEqual(['new', 'reviewing', 'scoped', 'building', 'testing'])
  })
})

describe('workspace settings', () => {
  test('anyone sees the brand; only admins see or change the full record', async () => {
    expect((await call('GET', '/api/workspace')).json.workspace).toMatchObject({ companyName: 'Ardent Supply Co.', assistantName: 'Lathe' })
    expect((await call('GET', '/api/workspace/admin', { as: 'u-jonah' })).status).toBe(403)
    expect((await call('PATCH', '/api/workspace', { as: 'u-jonah', body: { companyName: 'X' } })).status).toBe(403)
    expect((await call('GET', '/api/workspace/admin', { as: 'u-maya' })).json.workspace.team).toHaveLength(3)
  })

  test('renaming the team and assistant changes the chat right away', async () => {
    const r = await call('PATCH', '/api/workspace', { as: 'u-maya', body: { teamName: 'Ops Engineering team', assistantName: 'Ada' } })
    expect(r.status).toBe(200)
    const s = await call('POST', '/api/intake/start', { as: 'dept-sales', body: {} })
    expect(s.json.messages[0].text).toContain('the Ops Engineering team')
  })

  test('a department with ideas is archived, not deleted, and can no longer sign in', async () => {
    const before = (await call('GET', '/api/workspace/admin', { as: 'u-maya' })).json.workspace.departments
    const r = await call('PATCH', '/api/workspace', { as: 'u-maya', body: { departments: [...before.filter(d => d.id !== 'sales'), { name: 'Legal' }] } })
    expect(r.status).toBe(200)
    const sales = r.json.workspace.departments.find(d => d.id === 'sales')
    expect(sales.archived).toBe(true)
    expect(r.json.workspace.departments.find(d => d.name === 'Legal')).toMatchObject({ id: 'legal', archived: false })
    expect((await call('POST', '/api/auth/login', { body: { userId: 'dept-sales' } })).status).toBe(400)
    const board = await call('GET', '/api/board', { as: 'u-maya' })
    expect(board.json.cards.filter(c => c.reporter.department === 'Sales').length).toBeGreaterThan(0)
  })

  test('rejects duplicates, empty names, a bad reply target and losing the last admin', async () => {
    const ws = (await call('GET', '/api/workspace/admin', { as: 'u-maya' })).json.workspace
    expect((await call('PATCH', '/api/workspace', { as: 'u-maya', body: { departments: [...ws.departments, { name: 'finance' }] } })).status).toBe(400)
    expect((await call('PATCH', '/api/workspace', { as: 'u-maya', body: { companyName: '   ' } })).status).toBe(400)
    expect((await call('PATCH', '/api/workspace', { as: 'u-maya', body: { replyTargetDays: 0 } })).status).toBe(400)
    const noAdmin = ws.team.map(m => ({ ...m, admin: false }))
    expect((await call('PATCH', '/api/workspace', { as: 'u-maya', body: { team: noAdmin } })).status).toBe(400)
  })

  test('removing a team member unassigns their ideas and keeps their name on history', async () => {
    const ws = (await call('GET', '/api/workspace/admin', { as: 'u-maya' })).json.workspace
    const r = await call('PATCH', '/api/workspace', { as: 'u-maya', body: { team: ws.team.filter(m => m.id !== 'u-priya') } })
    expect(r.json.workspace.team.find(m => m.id === 'u-priya').archived).toBe(true)
    const board = await call('GET', '/api/board', { as: 'u-maya' })
    expect(board.json.cards.some(c => c.assignee?.id === 'u-priya')).toBe(false)
    expect(board.json.team.map(m => m.id)).toEqual(['u-maya', 'u-jonah'])
    const shipped = board.json.cards.find(c => c.stage === 'shipped')
    const full = await call('GET', `/api/ideas/${shipped.id}`, { as: 'u-maya' })
    expect(full.json.idea.comments.every(c => c.author.name !== 'Former member')).toBe(true)
  })

  test('a shorter reply target makes more ideas overdue', async () => {
    const before = (await call('GET', '/api/board', { as: 'u-maya' })).json.metrics.oweReply
    await call('PATCH', '/api/workspace', { as: 'u-maya', body: { replyTargetDays: 1 } })
    const after = (await call('GET', '/api/board', { as: 'u-maya' })).json.metrics.oweReply
    expect(after).toBeGreaterThanOrEqual(before)
  })
})
