// Regression tests for the pre-release review findings. Each test names the
// problem it guards against.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildServer } from '../server/bootstrap.js'
import { signInPerson } from '../server/lib/people.js'
import { profileFrom } from '../server/adapters/auth/oidc.js'
import { emptyState, createJsonStore, SCHEMA_VERSION } from '../server/lib/json-store.js'
import { blankWorkspace, applyWorkspacePatch } from '../server/lib/workspace.js'
import { createWorkspaceDirectory, needsDepartment } from '../server/adapters/directory/workspace.js'

const NOW = Date.parse('2026-09-28T14:00:00Z')
const ISS = 'https://idp.test'

const stateWithTeam = () => {
  const state = { ...emptyState(), workspace: blankWorkspace() }
  state.workspace.team = [
    { id: 'u-maya', name: 'Maya', title: 'Lead', email: 'maya@acme.test', admin: true, archived: false },
    { id: 'u-old', name: 'Old Member', title: '', email: 'old@acme.test', admin: false, archived: true }
  ]
  return state
}

const profile = claims => profileFrom({ iss: ISS, ...claims })

describe('SSO: only a verified email can make someone a team member or admin', () => {
  test('an unverified email signs in as a requester, not as the team member who owns it', () => {
    const state = stateWithTeam()
    const out = signInPerson(state, { profile: profile({ sub: 'attacker', email: 'maya@acme.test', email_verified: false, name: 'X' }), now: NOW })
    expect(out.kind).toBe('person')
    expect(out.userId).toMatch(/^p-/)
  })

  test('preferred_username or upn alone are ignored unless the operator trusts them', () => {
    expect(profile({ sub: 's', preferred_username: 'maya@acme.test' }).email).toBe('')
    expect(profile({ sub: 's', upn: 'maya@acme.test' }).email).toBe('')
    expect(profileFrom({ iss: ISS, sub: 's', preferred_username: 'Maya@acme.test' }, { trustEmail: true }).email).toBe('maya@acme.test')
  })

  test('an unverified email on the admin list does not create an admin', () => {
    const state = stateWithTeam()
    const out = signInPerson(state, { profile: profile({ sub: 'x', email: 'boss@acme.test', email_verified: false, name: 'X' }), adminEmails: ['boss@acme.test'], now: NOW })
    expect(out.kind).toBe('person')
    expect(state.workspace.team.some(m => m.email === 'boss@acme.test')).toBe(false)
  })

  test('the first identity to sign in as a team member is bound; another claiming the same email is refused', () => {
    const state = stateWithTeam()
    const first = signInPerson(state, { profile: profile({ sub: 'maya-real', email: 'maya@acme.test', email_verified: true, name: 'Maya' }), now: NOW })
    expect(first).toEqual({ userId: 'u-maya', kind: 'team' })
    expect(state.workspace.team[0].ssoSubject).toBe(`${ISS}|maya-real`)
    expect(() => signInPerson(state, { profile: profile({ sub: 'impostor', email: 'maya@acme.test', email_verified: true, name: 'M' }), now: NOW })).toThrow(expect.objectContaining({ code: 'ACCOUNT_CONFLICT' }))
    // The bound identity keeps working even if their email changes at the provider.
    expect(signInPerson(state, { profile: profile({ sub: 'maya-real', email: 'maya.new@acme.test', email_verified: true, name: 'Maya' }), now: NOW }).userId).toBe('u-maya')
  })

  test('an admin changing a member\'s email clears the binding', () => {
    const state = stateWithTeam()
    signInPerson(state, { profile: profile({ sub: 'maya-real', email: 'maya@acme.test', email_verified: true, name: 'Maya' }), now: NOW })
    applyWorkspacePatch(state, { team: state.workspace.team.map(m => m.id === 'u-maya' ? { ...m, email: 'maya2@acme.test' } : m) })
    expect(state.workspace.team.find(m => m.id === 'u-maya').ssoSubject).toBe('')
    // Saving without changing the email keeps it.
    signInPerson(state, { profile: profile({ sub: 'maya-real', email: 'maya2@acme.test', email_verified: true, name: 'Maya' }), now: NOW })
    applyWorkspacePatch(state, { team: state.workspace.team.map(m => ({ ...m })) })
    expect(state.workspace.team.find(m => m.id === 'u-maya').ssoSubject).toBe(`${ISS}|maya-real`)
  })

  test('an archived team member can still sign in, as a requester', () => {
    const state = stateWithTeam()
    const out = signInPerson(state, { profile: profile({ sub: 'old', email: 'old@acme.test', email_verified: true, name: 'Old Member' }), now: NOW })
    expect(out.kind).toBe('person')
  })
})

describe('workspace ids are never reused', () => {
  test('a removed, unreferenced member\'s id is not given to the next person with that name', () => {
    const state = stateWithTeam()
    state.workspace.team.push({ id: 'u-sam', name: 'Sam', title: '', email: '', admin: false, archived: false })
    applyWorkspacePatch(state, { team: state.workspace.team.filter(m => m.id !== 'u-sam') })
    expect(state.workspace.team.some(m => m.id === 'u-sam')).toBe(false)
    expect(state.workspace.retiredIds).toContain('u-sam')
    applyWorkspacePatch(state, { team: [...state.workspace.team, { name: 'Sam', title: '', admin: false }] })
    expect(state.workspace.team.find(m => m.name === 'Sam').id).toBe('u-sam-2')
  })
})

describe('departments used by SSO people', () => {
  test('are archived, not deleted, and their people are asked to choose again', () => {
    const state = stateWithTeam()
    state.people = [{ id: 'p-1', iss: ISS, sub: 'pat', email: 'pat@acme.test', name: 'Pat', departmentId: 'finance', archived: false }]
    const directory = createWorkspaceDirectory({ getWorkspace: () => state.workspace, getPeople: () => state.people })
    expect(needsDepartment(directory.get('p-1'))).toBe(false)
    applyWorkspacePatch(state, { departments: state.workspace.departments.filter(d => d.id !== 'finance') })
    const finance = state.workspace.departments.find(d => d.id === 'finance')
    expect(finance).toMatchObject({ archived: true, name: 'Finance' })
    const pat = directory.get('p-1')
    expect(pat.department).toBe('Finance')
    expect(needsDepartment(pat)).toBe(true)
  })
})

describe('old data files', () => {
  test('a schema 1 file with no workspace still loads', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-v1-'))
    const file = path.join(dir, 'lathe.json')
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, nextTicketId: 1001, nextCommentId: 1, nextEventId: 1, nextNotificationId: 1, tickets: [], notifications: [], idempotency: {} }))
    const state = createJsonStore({ file, logger: { warn: () => {} } }).load()
    expect(state.schemaVersion).toBe(SCHEMA_VERSION)
    expect(state.workspace.departments.length).toBeGreaterThan(0)
  })
})

describe('over HTTP', () => {
  let base = ''
  let listener = null
  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-fixes-'))
    const built = buildServer({ env: { NODE_ENV: 'test', LOG_LEVEL: 'error' }, overrides: { dataFile: path.join(dir, 'lathe.json') }, clock: () => NOW, logSink: () => {} })
    await new Promise(resolve => { listener = built.app.listen(0, '127.0.0.1', resolve) })
    base = `http://127.0.0.1:${listener.address().port}`
  })
  afterEach(() => new Promise(resolve => listener.close(resolve)))

  const call = async (method, url, as, body) => {
    const res = await fetch(`${base}${url}`, { method, headers: { 'x-mock-user': as, ...(method !== 'GET' ? { 'x-requested-with': 'lathe', 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, json: await res.json().catch(() => null) }
  }

  test('only an admin can reset the workspace', async () => {
    expect((await call('POST', '/api/admin/reset', 'u-jonah')).status).toBe(403)
    expect((await call('POST', '/api/admin/reset', 'u-maya')).status).toBe(200)
  })

  test('reopening a merged duplicate undoes the merge', async () => {
    const a = (await call('POST', '/api/tickets', 'dept-finance', { text: 'Copy invoice totals weekly' })).json.idea.id
    const b = (await call('POST', '/api/tickets', 'dept-sales', { text: 'Paste invoice totals weekly' })).json.idea.id
    await call('POST', `/api/ideas/${b}/merge`, 'u-maya', { intoId: a })
    expect((await call('GET', `/api/ideas/${a}`, 'u-maya')).json.idea.followerCount).toBe(1)
    const reopened = await call('PATCH', `/api/ideas/${b}`, 'u-maya', { stage: 'new' })
    expect(reopened.json.idea).toMatchObject({ stage: 'new', duplicateOf: null, closedReason: null })
    expect((await call('GET', `/api/ideas/${a}`, 'u-maya')).json.idea.followerCount).toBe(0)
    expect((await call('GET', `/api/my/ideas/${a}`, 'dept-sales')).status).toBe(404)
    const view = (await call('GET', `/api/my/ideas/${b}`, 'dept-sales')).json.idea
    expect(view).toMatchObject({ duplicateOf: null, canWithdraw: true })
    // It can be merged again.
    expect((await call('POST', `/api/ideas/${b}/merge`, 'u-maya', { intoId: a })).status).toBe(200)
  })

  test('health details are for the team only', async () => {
    expect(Object.keys((await call('GET', '/api/health', 'dept-finance')).json)).toEqual(['ok', 'version'])
    expect((await call('GET', '/api/health', 'u-jonah')).json.tickets).toBeGreaterThan(0)
  })
})
