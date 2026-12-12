// Assistant, audit and hardening, through the real HTTP API.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildServer } from '../server/bootstrap.js'
import { SEED_IDEAS } from '../server/lib/seed.js'
import { emptyState, SCHEMA_VERSION, createJsonStore } from '../server/lib/json-store.js'

const NOW = Date.parse('2026-09-28T14:00:00Z')
const FIRST_NEW_ID = 1001 + SEED_IDEAS.length

let base = ''
let listener = null
let built = null

const start = async (env = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-assist-'))
  built = buildServer({
    env: { NODE_ENV: 'test', LOG_LEVEL: 'error', ...env },
    overrides: { dataFile: path.join(dir, 'lathe.json') },
    clock: () => NOW,
    logSink: () => {}
  })
  await new Promise(resolve => { listener = built.app.listen(0, '127.0.0.1', resolve) })
  base = `http://127.0.0.1:${listener.address().port}`
}

const call = async (method, url, { as, body } = {}) => {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: {
      ...(as ? { 'x-mock-user': as } : {}),
      ...(method !== 'GET' ? { 'x-requested-with': 'lathe', 'content-type': 'application/json' } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch (err) { json = null }
  return { status: res.status, json, headers: res.headers }
}

// The brief is written in the background after filing; wait for the store.
const settle = () => built.store.mutate(() => null)

afterEach(async () => {
  await settle()
  await new Promise(resolve => listener.close(resolve))
})

describe('triage brief', () => {
  beforeEach(() => start())

  test('seeded ideas carry a brief, and scoped ideas carry effort and payback', async () => {
    const board = (await call('GET', '/api/board', { as: 'u-maya' })).json
    expect(board.cards.every(c => c.hasBrief)).toBe(true)
    const scoped = board.cards.find(c => c.stage === 'scoped' && c.hours)
    expect(scoped.effort).toBeTruthy()
    expect(scoped.payback.weeks).toBeGreaterThan(0)
    const full = (await call('GET', `/api/ideas/${scoped.id}`, { as: 'u-maya' })).json.idea
    expect(full.brief).toMatchObject({ source: 'mock' })
    expect(full.brief.summary).toBeTruthy()
  })

  test('a new idea gets its brief without the requester waiting on it', async () => {
    const filed = await call('POST', '/api/tickets', { as: 'dept-finance', body: { text: 'Every Friday I copy invoice totals from the ERP into a spreadsheet', sizing: { timeEach: '30-60', frequency: 'weekly' } } })
    expect(filed.status).toBe(201)
    expect(filed.json.idea.id).toBe(FIRST_NEW_ID)
    await settle()
    await settle()
    const full = (await call('GET', `/api/ideas/${FIRST_NEW_ID}`, { as: 'u-maya' })).json.idea
    expect(full.brief.systems).toEqual(expect.arrayContaining(['erp', 'spreadsheets']))
  })

  test('the brief never reaches the requester', async () => {
    const mine = (await call('GET', '/api/my/ideas', { as: 'dept-finance' })).json.ideas[0]
    const view = await call('GET', `/api/my/ideas/${mine.id}`, { as: 'dept-finance' })
    expect(JSON.stringify(view.json)).not.toMatch(/"brief"|"similar"|"approach"/)
  })

  test('rewriting the brief does not bump the version, so open drawers keep saving', async () => {
    const before = (await call('GET', '/api/ideas/1001', { as: 'u-maya' })).json.idea
    const after = await call('POST', '/api/ideas/1001/brief', { as: 'u-maya' })
    expect(after.status).toBe(200)
    expect(after.json.idea.version).toBe(before.version)
    expect(after.json.idea.brief.generatedAt).toBe(new Date(NOW).toISOString())
  })

  test('applying a suggestion is an ordinary triage edit, logged in activity', async () => {
    const idea = (await call('GET', '/api/ideas/1001', { as: 'u-maya' })).json.idea
    const next = idea.triage.effort === 'xl' ? 'l' : 'xl'
    const patched = await call('PATCH', '/api/ideas/1001', { as: 'u-maya', body: { effort: next, expectedVersion: idea.version } })
    expect(patched.json.idea.triage.effort).toBe(next)
    expect(patched.json.idea.activity.at(-1).text).toMatch(/changed build effort/)
    expect((await call('PATCH', '/api/ideas/1001', { as: 'u-maya', body: { effort: 'enormous' } })).status).toBe(400)
  })

  test('requesters cannot use team assistant routes', async () => {
    expect((await call('POST', '/api/ideas/1001/brief', { as: 'dept-finance' })).status).toBe(403)
    expect((await call('POST', '/api/ideas/1001/draft-reply', { as: 'dept-finance', body: { kind: 'clarify' } })).status).toBe(403)
    expect((await call('POST', '/api/assist/ask', { as: 'dept-finance', body: { question: 'what is open?' } })).status).toBe(403)
  })
})

describe('reply drafts and ask', () => {
  beforeEach(() => start())

  test('a draft is text only: nothing is posted', async () => {
    const before = (await call('GET', '/api/ideas/1001', { as: 'u-maya' })).json.idea
    const draft = await call('POST', '/api/ideas/1001/draft-reply', { as: 'u-maya', body: { kind: 'update' } })
    expect(draft.json.draft).toMatchObject({ kind: 'update', source: 'mock' })
    expect(draft.json.draft.text).toMatch(before.title)
    const after = (await call('GET', '/api/ideas/1001', { as: 'u-maya' })).json.idea
    expect(after.comments.length).toBe(before.comments.length)
  })

  test('an unknown draft kind falls back to acknowledge', async () => {
    const draft = await call('POST', '/api/ideas/1001/draft-reply', { as: 'u-maya', body: { kind: 'insult' } })
    expect(draft.json.draft.kind).toBe('acknowledge')
  })

  test('ask answers from the backlog and links real ideas', async () => {
    const r = await call('POST', '/api/assist/ask', { as: 'u-maya', body: { question: 'What should we build next?' } })
    expect(r.status).toBe(200)
    expect(r.json.answer.source).toBe('mock')
    expect(r.json.answer.ideas.length).toBeGreaterThan(0)
    const hours = r.json.answer.ideas.map(i => i.hours ?? -1)
    expect(hours).toEqual([...hours].sort((a, b) => b - a))
    expect((await call('POST', '/api/assist/ask', { as: 'u-maya', body: { question: 'a' } })).status).toBe(400)
  })
})

describe('similar ideas', () => {
  beforeEach(() => start())

  test('the confirm card warns a requester about their own near-duplicate only', async () => {
    const mine = SEED_IDEAS.find(d => d.reporter === 'dept-procurement')
    const chat = async as => {
      const s = await call('POST', '/api/intake/start', { as, body: {} })
      let r = await call('POST', `/api/intake/${s.json.sessionId}/message`, { as, body: { text: mine.description } })
      while (r.json.state === 'asking') r = await call('POST', `/api/intake/${s.json.sessionId}/message`, { as, body: { text: 'skip' } })
      return r.json.messages.at(-1).card
    }
    const own = await chat('dept-procurement')
    expect(own.similar[0].title).toBe(mine.title)
    const other = await chat('dept-finance')
    expect(other.similar).toEqual([])
  })
})

describe('audit log', () => {
  beforeEach(() => start())

  test('records settings changes and exports, for admins only', async () => {
    await call('PATCH', '/api/workspace', { as: 'u-maya', body: { teamName: 'Automation CoE' } })
    await call('PATCH', '/api/workspace', { as: 'u-maya', body: { teamName: 'Automation CoE' } })
    await fetch(`${base}/api/export/ideas.csv`, { headers: { 'x-mock-user': 'u-jonah' } })
    const log = (await call('GET', '/api/workspace/audit', { as: 'u-maya' })).json.entries
    expect(log.map(e => e.action)).toEqual(['export.csv', 'settings.update', 'workspace.created'])
    expect(log[1]).toMatchObject({ actor: 'Maya Okafor', detail: 'Changed team name' })
    expect(log[0].actor).toBe('Jonah Reyes')
    expect((await call('GET', '/api/workspace/audit', { as: 'u-jonah' })).status).toBe(403)
    expect((await call('GET', '/api/workspace/audit', { as: 'dept-finance' })).status).toBe(403)
  })

  test('a reset is itself recorded', async () => {
    await call('POST', '/api/admin/reset', { as: 'u-maya' })
    const log = (await call('GET', '/api/workspace/audit', { as: 'u-maya' })).json.entries
    expect(log[0]).toMatchObject({ action: 'demo.reset', actor: 'Maya Okafor' })
  })
})

describe('hardening', () => {
  test('the CSP allows no eval and no inline script', async () => {
    await start()
    const csp = (await fetch(`${base}/`)).headers.get('content-security-policy')
    expect(csp).toMatch(/script-src 'self'(;|$)/)
    expect(csp).not.toMatch(/unsafe-eval/)
    expect((await fetch(`${base}/vendor/preact.js`)).status).toBe(200)
    expect((await fetch(`${base}/vendor/fonts/sans.woff2`)).status).toBe(200)
    expect((await call('GET', '/api/ready')).json).toEqual({ ready: true })
  })

  test('sign-in attempts and writes are rate limited', async () => {
    await start({ RATE_LIMIT_LOGIN_PER_MINUTE: '3', RATE_LIMIT_PER_MINUTE: '5' })
    const tries = []
    for (let i = 0; i < 4; i++) tries.push((await call('POST', '/api/auth/login', { body: { userId: 'nobody' } })).status)
    expect(tries).toEqual([400, 400, 400, 429])
    const writes = []
    for (let i = 0; i < 6; i++) writes.push(await call('POST', '/api/notifications/read', { as: 'u-priya' }))
    expect(writes.map(w => w.status)).toEqual([200, 200, 200, 200, 200, 429])
    expect(writes[5].json.error.code).toBe('RATE_LIMITED')
    expect(writes[5].headers.get('retry-after')).toBeTruthy()
    // Reads are never limited.
    expect((await call('GET', '/api/board', { as: 'u-priya' })).status).toBe(200)
  })

  test('an unknown provider or a missing key stops startup with a clear message', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-cfg-'))
    const make = env => buildServer({ env: { NODE_ENV: 'test', ...env }, overrides: { dataFile: path.join(dir, 'x.json') }, logSink: () => {} }).problems
    expect(make({ LLM_PROVIDER: 'anthropic' })[0]).toMatch(/needs: ANTHROPIC_API_KEY/)
    expect(make({ LLM_PROVIDER: 'skynet' })[0]).toMatch(/not supported/)
    expect(make({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' })).toEqual([])
  })
})

describe('data file upgrade', () => {
  test('a version 1 file gains the audit log, effort and brief fields and keeps its ideas', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-migrate-'))
    const file = path.join(dir, 'lathe.json')
    const old = emptyState()
    old.schemaVersion = 1
    delete old.audit
    delete old.nextAuditId
    old.tickets.push({ id: 1001, version: 1, title: 'Old idea', triage: { headcount: 3, systems: [], repeatability: null } })
    fs.writeFileSync(file, JSON.stringify(old))
    const store = createJsonStore({ file, logger: { warn: () => {} } })
    const state = store.load()
    expect(state.schemaVersion).toBe(SCHEMA_VERSION)
    expect(state.audit).toEqual([])
    expect(state.tickets[0]).toMatchObject({ title: 'Old idea', ai: null, triage: { headcount: 3, effort: null } })
  })
})
