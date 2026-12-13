// Sign-in. With AUTH_PROVIDER=demo, people pick an account on the sign-in
// screen. With AUTH_PROVIDER=oidc, they sign in with the company's identity
// provider and the picker routes do not exist.
import express from 'express'
import { invalid, appError } from '../lib/errors.js'
import { publicWorkspace } from '../lib/workspace.js'
import { signInPerson, setPersonDepartment } from '../lib/people.js'
import { audit } from '../lib/ideas.js'
import { cookie, sealJson, openJson, readCookie } from '../adapters/auth/session.js'
import { randomToken, profileFrom, OidcError } from '../adapters/auth/oidc.js'
import { needsDepartment, isTeam } from '../adapters/directory/workspace.js'

const FLOW_COOKIE = 'lathe_oidc'
const FLOW_PATH = '/api/auth/oidc'
const FLOW_TTL_S = 600

const publicPerson = p => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  firstName: p.firstName,
  initials: p.initials,
  department: p.department,
  title: p.title,
  team: p.roles.includes('team'),
  admin: p.roles.includes('admin')
})

// Only hash routes inside the app, so the callback can't be turned into an
// open redirect.
const safeReturn = value => typeof value === 'string' && /^#\/[a-z0-9/-]*$/i.test(value) ? value : ''

export const authRoutes = ({ config, directory, auth, oidc, llm, store, clock, logger }) => {
  const router = express.Router()
  const demo = config.auth.provider === 'demo'

  router.get('/me', (req, res) => {
    const user = req.user
    res.json({
      user: user ? { ...publicPerson(user), needsDepartment: needsDepartment(user) } : null,
      departments: user && !isTeam(user) && user.kind === 'person' ? directory.departmentOptions() : [],
      workspace: publicWorkspace(store.read().workspace),
      ai: llm.name,
      aiModel: llm.model || null,
      auth: auth.name,
      signInLabel: demo ? null : config.auth.oidc.providerName,
      demoData: config.demoData
    })
  })

  router.post('/logout', (req, res) => {
    res.set('set-cookie', auth.logoutCookie())
    res.json({ ok: true })
  })

  // A person signed in with SSO tells us their department once (or changes it).
  router.post('/department', (req, res, next) => {
    if (!req.user) throw appError('NOT_SIGNED_IN', 401)
    if (req.user.kind !== 'person' || isTeam(req.user) || !req.user.id.startsWith('p-')) throw appError('FORBIDDEN_ROLE', 403)
    const departmentId = typeof req.body?.departmentId === 'string' ? req.body.departmentId : ''
    store.mutate(state => setPersonDepartment(state, req.user.id, departmentId))
      .then(() => res.json({ user: publicPerson(directory.get(req.user.id)) }))
      .catch(next)
  })

  if (demo) {
    // The demo sign-in picker: active departments and team members.
    router.get('/people', (req, res) => {
      res.json({ people: directory.list().map(publicPerson) })
    })

    router.post('/login', (req, res) => {
      const body = req.body ?? {}
      const found = typeof body.userId === 'string' ? directory.get(body.userId) : null
      const person = found && !found.archived && (found.kind === 'department' || found.roles.includes('team')) ? found : null
      if (!person) throw invalid('Pick someone from the list.')
      res.set('set-cookie', auth.loginCookie(person.id))
      res.json({ user: publicPerson(person) })
    })
  }

  if (oidc) {
    const flowCookie = (value, clear = false) => cookie(FLOW_COOKIE, value, { maxAgeS: FLOW_TTL_S, path: FLOW_PATH, secure: auth.secure, clear })
    const fail = (res, code) => {
      res.append('set-cookie', flowCookie('', true))
      res.redirect(302, `/?signin_error=${encodeURIComponent(code)}`)
    }

    router.get('/oidc/start', async (req, res, next) => {
      try {
        const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), returnTo: safeReturn(req.query.returnTo), exp: Math.floor(clock() / 1000) + FLOW_TTL_S }
        const url = await oidc.authorizationUrl(flow)
        res.set('set-cookie', flowCookie(sealJson(flow, config.sessionSecret)))
        res.redirect(302, url)
      } catch (err) {
        logger.warn('auth.oidc.start_failed', { reason: err.message })
        if (err instanceof OidcError) fail(res, 'unavailable')
        else next(err)
      }
    })

    router.get('/oidc/callback', async (req, res, next) => {
      const flow = openJson(readCookie(req.headers.cookie, FLOW_COOKIE), config.sessionSecret)
      const state = String(req.query.state || '')
      try {
        if (req.query.error) {
          logger.info('auth.oidc.denied', { error: String(req.query.error).slice(0, 60) })
          fail(res, 'denied')
        } else if (!flow || flow.exp < Math.floor(clock() / 1000) || !state || state !== flow.state || typeof req.query.code !== 'string') {
          fail(res, 'expired')
        } else {
          const claims = await oidc.exchange({ code: req.query.code, verifier: flow.verifier, nonce: flow.nonce })
          const profile = profileFrom(claims, { departmentClaim: config.auth.oidc.departmentClaim, trustEmail: config.auth.oidc.trustEmail })
          const result = await store.mutate(s => {
            const signedIn = signInPerson(s, { profile, adminEmails: config.auth.adminEmails, now: clock() })
            if (signedIn.kind === 'admin-added') audit(s, { actor: { id: signedIn.userId, name: profile.name }, action: 'team.admin_added', detail: `${profile.email} signed in as a listed admin`, now: clock() })
            return signedIn
          })
          res.set('set-cookie', [flowCookie('', true), auth.loginCookie(result.userId)])
          res.redirect(302, `/${flow.returnTo || ''}`)
        }
      } catch (err) {
        if (err.code === 'ACCOUNT_DISABLED') fail(res, 'disabled')
        else if (err.code === 'ACCOUNT_CONFLICT') fail(res, 'conflict')
        else if (err instanceof OidcError) {
          logger.warn('auth.oidc.failed', { code: err.code, reason: err.message })
          fail(res, err.code === 'provider_unreachable' ? 'unavailable' : 'failed')
        } else next(err)
      }
    })
  }

  return router
}
