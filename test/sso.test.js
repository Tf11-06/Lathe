// Single sign-on, end to end over HTTP, against a fake identity provider that
// lives in this file. Nothing here reaches the network: the provider's
// discovery, keys and token endpoints are answered by `fakeIdp.fetch`.
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildServer } from '../server/bootstrap.js'
import { verifyIdToken, profileFrom } from '../server/adapters/auth/oidc.js'
import { loadConfig, startupProblems } from '../server/config.js'

const ISSUER = 'https://idp.test/tenant'
const CLIENT_ID = 'lathe-client'
const SECRET = 'x'.repeat(40)
const NOW = Date.parse('2026-09-28T14:00:00Z')

// ---- fake provider ---------------------------------------------------------

const makeIdp = () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' }
  const grants = new Map()
  const calls = []

  const sign = (claims, { key = privateKey, kid = 'k1', alg = 'RS256' } = {}) => {
    const enc = obj => Buffer.from(JSON.stringify(obj)).toString('base64url')
    const data = `${enc({ alg, kid, typ: 'JWT' })}.${enc(claims)}`
    return `${data}.${crypto.sign('sha256', Buffer.from(data), key).toString('base64url')}`
  }

  const json = (status, body) => ({ ok: status < 300, status, json: async () => body })

  const fetchImpl = async (url, init = {}) => {
    calls.push(String(url))
    const u = new URL(url)
    let res = json(404, { error: 'not_found' })
    if (u.pathname === '/tenant/.well-known/openid-configuration') {
      res = json(200, { issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorize`, token_endpoint: `${ISSUER}/token`, jwks_uri: `${ISSUER}/keys` })
    } else if (u.pathname === '/tenant/keys') {
      res = json(200, { keys: [jwk] })
    } else if (u.pathname === '/tenant/token') {
      const form = new URLSearchParams(init.body)
      const grant = grants.get(form.get('code'))
      const auth = init.headers.authorization || ''
      const clientOk = auth === `Basic ${Buffer.from(`${CLIENT_ID}:client-secret`).toString('base64')}`
      const challenge = crypto.createHash('sha256').update(form.get('code_verifier') || '').digest('base64url')
      if (!grant || !clientOk || challenge !== grant.challenge) res = json(400, { error: 'invalid_grant' })
      else res = json(200, { id_token: grant.token, token_type: 'Bearer' })
    }
    return res
  }

  // What the user's browser does at the provider: approve, get a code.
  const approve = (authorizeUrl, claims, opts) => {
    const q = new URL(authorizeUrl).searchParams
    const code = `code-${grants.size + 1}`
    const full = { iss: ISSUER, aud: CLIENT_ID, iat: NOW / 1000, exp: NOW / 1000 + 600, nonce: q.get('nonce'), ...claims }
    grants.set(code, { challenge: q.get('code_challenge'), token: sign(full, opts) })
    return { code, state: q.get('state') }
  }

  return { fetchImpl, approve, sign, calls, jwk, privateKey }
}

// ---- server ----------------------------------------------------------------

let base = ''
let listener = null
let built = null
let idp = null

const start = async (env = {}) => {
  idp = makeIdp()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-sso-'))
  built = buildServer({
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      AUTH_PROVIDER: 'oidc',
      OIDC_ISSUER: ISSUER,
      OIDC_CLIENT_ID: CLIENT_ID,
      OIDC_CLIENT_SECRET: 'client-secret',
      OIDC_DEPARTMENT_CLAIM: 'department',
      PUBLIC_URL: 'https://lathe.test',
      SESSION_SECRET: SECRET,
      LATHE_ADMIN_EMAILS: 'boss@acme.test',
      ...env
    },
    overrides: { dataFile: path.join(dir, 'lathe.json'), fetchImpl: (...a) => idp.fetchImpl(...a) },
    clock: () => NOW,
    logSink: () => {}
  })
  expect(built.problems).toEqual([])
  await new Promise(resolve => { listener = built.app.listen(0, '127.0.0.1', resolve) })
  base = `http://127.0.0.1:${listener.address().port}`
}

afterEach(async () => {
  if (listener) await new Promise(resolve => listener.close(resolve))
  listener = null
})

const cookieFrom = (res, name) => (res.headers.getSetCookie() || []).map(c => c.split(';')[0]).find(c => c.startsWith(`${name}=`)) || ''

const get = (url, cookie = '') => fetch(`${base}${url}`, { redirect: 'manual', headers: cookie ? { cookie } : {} })

const call = async (method, url, cookie, body) => {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { cookie, ...(method !== 'GET' ? { 'x-requested-with': 'lathe', 'content-type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  return { status: res.status, json: await res.json().catch(() => null) }
}

// The whole browser round trip. Returns { res, session } for the callback.
const signIn = async (claims, { returnTo = '', tamper = null, signOpts } = {}) => {
  const startRes = await get(`/api/auth/oidc/start${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`)
  expect(startRes.status).toBe(302)
  const flow = cookieFrom(startRes, 'lathe_oidc')
  const { code, state } = idp.approve(startRes.headers.get('location'), claims, signOpts)
  const q = new URLSearchParams({ code, state: tamper?.state ?? state })
  const res = await get(`/api/auth/oidc/callback?${q}`, tamper?.noCookie ? '' : flow)
  return { res, session: cookieFrom(res, 'lathe_session') }
}

const person = { sub: 'user-1', email: 'ana@acme.test', email_verified: true, name: 'Ana Silva' }
const boss = { sub: 'boss', email: 'boss@acme.test', email_verified: true, name: 'Bea Boss' }

describe('OpenID Connect sign-in', () => {
  beforeEach(() => start())

  test('start redirects to the provider with state, nonce and PKCE', async () => {
    const res = await get('/api/auth/oidc/start')
    const url = new URL(res.headers.get('location'))
    expect(url.origin + url.pathname).toBe(`${ISSUER}/authorize`)
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ response_type: 'code', client_id: CLIENT_ID, redirect_uri: 'https://lathe.test/api/auth/oidc/callback', code_challenge_method: 'S256', scope: 'openid profile email' })
    expect(url.searchParams.get('state')).toHaveLength(43)
    const setCookie = res.headers.getSetCookie().join('\n')
    expect(setCookie).toMatch(/lathe_oidc=.*Path=\/api\/auth\/oidc.*HttpOnly.*SameSite=Lax.*Secure/)
  })

  test('a new person signs in, picks a department once, then can file', async () => {
    const { res, session } = await signIn(person, { returnTo: '#/new' })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/#/new')
    expect(session).toMatch(/^lathe_session=/)
    const me = await call('GET', '/api/auth/me', session)
    expect(me.json.user).toMatchObject({ name: 'Ana Silva', team: false, needsDepartment: true })
    expect(me.json.auth).toBe('oidc')
    expect(me.json.demoData).toBe(false)
    expect(me.json.departments.map(d => d.name)).toContain('Finance')
    expect((await call('POST', '/api/intake/start', session, {})).json.error.code).toBe('DEPARTMENT_REQUIRED')
    expect((await call('POST', '/api/tickets', session, { text: 'Retype invoices' })).status).toBe(409)
    expect((await call('POST', '/api/auth/department', session, { departmentId: 'nope' })).status).toBe(400)
    const picked = await call('POST', '/api/auth/department', session, { departmentId: 'finance' })
    expect(picked.json.user.department).toBe('Finance')
    const filed = await call('POST', '/api/tickets', session, { text: 'Every Friday I copy invoice totals into a spreadsheet' })
    expect(filed.status).toBe(201)
    expect(filed.json.idea.department).toBe('Finance')
  })

  test('the department claim fills the department when it matches one', async () => {
    const { session } = await signIn({ ...person, department: 'operations' })
    const me = await call('GET', '/api/auth/me', session)
    expect(me.json.user).toMatchObject({ department: 'Operations', needsDepartment: false })
  })

  test('signing in again keeps the same account and department', async () => {
    const first = await signIn(person)
    await call('POST', '/api/auth/department', first.session, { departmentId: 'sales' })
    const second = await signIn({ ...person, name: 'Ana S. Silva' })
    const me = await call('GET', '/api/auth/me', second.session)
    expect(me.json.user).toMatchObject({ name: 'Ana S. Silva', department: 'Sales' })
    expect(built.store.read().people).toHaveLength(1)
  })

  test('a listed admin email joins the team as an admin, and that is audited', async () => {
    const { session } = await signIn({ ...boss, email: 'Boss@Acme.test' })
    const me = await call('GET', '/api/auth/me', session)
    expect(me.json.user).toMatchObject({ team: true, admin: true, needsDepartment: false })
    const audit = await call('GET', '/api/workspace/audit', session)
    expect(audit.json.entries[0]).toMatchObject({ action: 'team.admin_added', actor: 'Bea Boss' })
  })

  test('a team member is recognized by the email in Settings', async () => {
    const admin = (await signIn(boss)).session
    const ws = (await call('GET', '/api/workspace/admin', admin)).json.workspace
    await call('PATCH', '/api/workspace', admin, { team: [...ws.team, { name: 'Tom Builder', title: 'Engineer', email: 'TOM@acme.test', admin: false }] })
    const { session } = await signIn({ sub: 'tom', email: 'tom@acme.test', email_verified: true, name: 'Thomas B' })
    const me = await call('GET', '/api/auth/me', session)
    expect(me.json.user).toMatchObject({ name: 'Tom Builder', team: true, admin: false })
    expect((await call('GET', '/api/board', session)).status).toBe(200)
  })

  test('admins see people, move them, and can turn their sign-in off', async () => {
    const admin = (await signIn(boss)).session
    const ana = (await signIn(person)).session
    const list = await call('GET', '/api/workspace/people', admin)
    const id = list.json.people[0].id
    expect(list.json.people[0]).toMatchObject({ name: 'Ana Silva', email: 'ana@acme.test', department: null })
    expect((await call('GET', '/api/workspace/people', ana)).status).toBe(403)
    expect((await call('PATCH', `/api/workspace/people/${id}`, admin, { departmentId: 'it' })).json.person.department).toBe('IT')
    await call('PATCH', `/api/workspace/people/${id}`, admin, { archived: true })
    expect((await call('GET', '/api/auth/me', ana)).json.user).toBeNull()
    const again = await signIn(person)
    expect(again.res.headers.get('location')).toBe('/?signin_error=disabled')
    expect(again.session).toBe('')
  })

  test('the demo picker does not exist with single sign-on', async () => {
    // Unknown API paths answer 401 to someone signed out, so nothing about
    // the server's routes leaks; what matters is that no session is issued.
    const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'x-requested-with': 'lathe', 'content-type': 'application/json' }, body: JSON.stringify({ userId: 'u-maya' }) })
    expect([401, 404]).toContain(res.status)
    expect(res.headers.getSetCookie()).toEqual([])
    expect([401, 404]).toContain((await call('GET', '/api/auth/people', '')).status)
  })

  test('a real workspace starts empty and cannot be reset to demo data', async () => {
    const admin = (await signIn(boss)).session
    const board = await call('GET', '/api/board', admin)
    expect(board.json.cards).toEqual([])
    expect((await call('GET', '/api/auth/me', admin)).json.workspace.companyName).toBe('Your company')
    const reset = await call('POST', '/api/admin/reset', admin, {})
    expect(reset.status).toBe(403)
    expect(reset.json.error.code).toBe('DEMO_ONLY')
  })
})

describe('OpenID Connect sign-in refuses bad callbacks', () => {
  beforeEach(() => start())

  const failsWith = async (code, args) => {
    const { res, session } = await signIn(...args)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`/?signin_error=${code}`)
    expect(session).toBe('')
  }

  test('a state that does not match', () => failsWith('expired', [person, { tamper: { state: 'forged' } }]))
  test('no flow cookie (a callback opened in another browser)', () => failsWith('expired', [person, { tamper: { noCookie: true } }]))
  test('a token for another client', () => failsWith('failed', [{ ...person, aud: 'someone-else' }]))
  test('a token from another issuer', () => failsWith('failed', [{ ...person, iss: 'https://evil.test' }]))
  test('an expired token', () => failsWith('failed', [{ ...person, exp: NOW / 1000 - 3600 }]))
  test('a token with the wrong nonce', () => failsWith('failed', [{ ...person, nonce: 'replayed' }]))

  test('a token signed with another key', () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
    return failsWith('failed', [person, { signOpts: { key: privateKey } }])
  })

  test('the provider reporting an error', async () => {
    const res = await get('/api/auth/oidc/callback?error=access_denied&state=x')
    expect(res.headers.get('location')).toBe('/?signin_error=denied')
  })

  test('returnTo cannot send people off the site', async () => {
    const { res } = await signIn(person, { returnTo: '//evil.test/#/new' })
    expect(res.headers.get('location')).toBe('/')
  })

  test('a provider that is down', async () => {
    idp.fetchImpl = async () => { throw new Error('ECONNREFUSED') }
    const fresh = await get('/api/auth/oidc/start')
    // Discovery was not cached yet in this server, so start fails cleanly.
    expect(fresh.headers.get('location')).toBe('/?signin_error=unavailable')
  })
})

describe('ID token verification', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'ec1' }
  const enc = obj => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const token = (claims, header = { alg: 'ES256', kid: 'ec1' }) => {
    const data = `${enc(header)}.${enc(claims)}`
    return `${data}.${crypto.sign('sha256', Buffer.from(data), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
  }
  const claims = { iss: ISSUER, aud: [CLIENT_ID, 'other'], azp: CLIENT_ID, sub: 's', exp: 2000, nonce: 'n' }
  const opts = { jwks: [jwk], issuer: ISSUER, clientId: CLIENT_ID, nonce: 'n', nowS: 1000 }

  test('accepts ES256 and a list audience with the right azp', () => {
    expect(verifyIdToken(token(claims), opts).sub).toBe('s')
  })

  test('refuses alg none and HMAC algorithms', () => {
    expect(() => verifyIdToken(`${enc({ alg: 'none' })}.${enc(claims)}.`, opts)).toThrow(/not accepted/)
    expect(() => verifyIdToken(token(claims, { alg: 'HS256', kid: 'ec1' }), opts)).toThrow(/not accepted/)
  })

  test('refuses a list audience whose azp is another client', () => {
    expect(() => verifyIdToken(token({ ...claims, azp: 'other' }), opts)).toThrow(/azp/)
  })

  test('reads email only when verified, or from preferred_username and upn when the operator trusts them', () => {
    expect(profileFrom({ iss: 'i', sub: 's', email: 'Ana@Acme.test', email_verified: true }).email).toBe('ana@acme.test')
    expect(profileFrom({ iss: 'i', sub: 's', email: 'ana@acme.test' }).email).toBe('')
    expect(profileFrom({ iss: 'i', sub: 's', preferred_username: 'Ana@Acme.test' }).email).toBe('')
    const trusted = { trustEmail: true }
    expect(profileFrom({ iss: 'i', sub: 's', preferred_username: 'Ana@Acme.test' }, trusted).email).toBe('ana@acme.test')
    expect(profileFrom({ iss: 'i', sub: 's', upn: 'x@acme.test', given_name: 'X', family_name: 'Y' }, trusted)).toMatchObject({ email: 'x@acme.test', name: 'X Y' })
    expect(profileFrom({ iss: 'i', sub: 's', preferred_username: 'not-an-email' }, trusted).email).toBe('')
  })
})

describe('sign-in configuration', () => {
  const problemsFor = env => startupProblems(loadConfig(env))

  test('single sign-on needs its settings and a strong session secret', () => {
    const p = problemsFor({ AUTH_PROVIDER: 'oidc' })
    expect(p.join('\n')).toMatch(/needs: OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, PUBLIC_URL/)
    expect(p.join('\n')).toMatch(/SESSION_SECRET of at least 32/)
  })

  test('production refuses the demo sign-in, and plain http with SSO', () => {
    expect(problemsFor({ NODE_ENV: 'production' })[0]).toMatch(/demo sign-in is not allowed/)
    const sso = { NODE_ENV: 'production', AUTH_PROVIDER: 'oidc', OIDC_ISSUER: ISSUER, OIDC_CLIENT_ID: 'c', OIDC_CLIENT_SECRET: 's', SESSION_SECRET: SECRET }
    expect(problemsFor({ ...sso, PUBLIC_URL: 'http://lathe.test' })).toEqual(['PUBLIC_URL must use https:// in production.'])
    expect(problemsFor({ ...sso, PUBLIC_URL: 'https://lathe.test' })).toEqual([])
    expect(problemsFor({ ...sso, PUBLIC_URL: 'https://lathe.test/app' })[0]).toMatch(/no path/)
  })

  test('an unknown provider is refused', () => {
    expect(problemsFor({ AUTH_PROVIDER: 'ldap' })[0]).toMatch(/not supported/)
  })

  test('demo data follows the sign-in mode unless set', () => {
    expect(loadConfig({}).demoData).toBe(true)
    expect(loadConfig({ AUTH_PROVIDER: 'oidc' }).demoData).toBe(false)
    expect(loadConfig({ AUTH_PROVIDER: 'oidc', DEMO_DATA: 'true' }).demoData).toBe(true)
    expect(loadConfig({ DEMO_DATA: 'false' }).demoData).toBe(false)
  })
})
