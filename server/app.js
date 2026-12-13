// createApp() builds the whole server from injected pieces, so tests can pass
// a temp store, a fixed clock and the mock adapters. server/index.js wires the
// real (well, mock) ones and listens.
import path from 'path'
import { randomUUID } from 'crypto'
import express from 'express'
import { ROOT } from './config.js'
import { ERRORS } from '../shared/strings.js'
import { isTeam, needsDepartment } from './adapters/directory/workspace.js'
import { createIntakeAgent } from './lib/intake-agent.js'
import { createIdea, findTicket, setBrief } from './lib/ideas.js'
import { createRateLimiter } from './lib/rate-limit.js'
import { slaInfo, formatDue } from './lib/sla.js'
import { toSubmitterSummary, toAssistIdea, toSimilarList } from './lib/views.js'
import { authRoutes } from './routes/auth.js'
import { intakeRoutes } from './routes/intake.js'
import { submitterRoutes } from './routes/submitter.js'
import { teamRoutes } from './routes/team.js'
import { workspaceRoutes } from './routes/workspace.js'
import { systemRoutes } from './routes/system.js'

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const errorBody = (code, message, requestId, hint = '') => ({ error: { code, message, hint, requestId } })

export const createApp = ({ config, store, directory, llm, auth, oidc = null, logger, clock = () => Date.now(), version = '0.0.0' }) => {
  const app = express()
  const tz = config.businessTz
  const workspace = () => store.read().workspace
  const viewCtx = () => ({ directory, now: clock(), tz, workspace: workspace(), tickets: store.read().tickets })

  // Writes the assistant's triage brief for one idea. Runs after filing, in
  // the background, so the person filing never waits on a model.
  const briefIdea = async id => {
    const ticket = findTicket(store.read(), id)
    if (!ticket) return null
    const brief = await llm.triageBrief(toAssistIdea(ticket, viewCtx()))
    const { source, ...fields } = brief
    return store.mutate(state => findTicket(state, id) ? setBrief(state, id, { brief: fields, source, now: clock() }) : null)
  }
  const briefInBackground = id => {
    briefIdea(id).catch(err => logger.warn('assist.brief_failed', { ticketId: id, reason: err.message }))
  }
  const dueAt = ticket => slaInfo(ticket, clock(), tz, workspace().replyTargetDays, workspace().holidays).dueAt

  const intake = createIntakeAgent({
    llm,
    logger,
    clock,
    formatDue: iso => formatDue(iso, tz),
    getWorkspace: workspace,
    fileIdea: async ({ user, draft, transcript, intakeStartedAt, idempotencyKey }) => {
      const ticket = await store.mutate(state => createIdea(state, {
        reporter: user,
        description: draft.description,
        title: draft.title,
        sizing: draft.sizing,
        transcript,
        intakeStartedAt,
        idempotencyKey,
        now: clock(),
        team: directory.team()
      }))
      briefInBackground(ticket.id)
      return { id: ticket.id, title: ticket.title, replyDueAt: dueAt(ticket) }
    },
    // Only the requester's own ideas: other departments' ideas stay private.
    findSimilar: (userId, draft) => toSimilarList(
      { title: draft.title, description: draft.description },
      { tickets: store.read().tickets.filter(t => t.reporterId === userId), directory },
      { limit: 2, excludeId: null }
    ).map(s => ({ id: s.id, title: s.title, stageLabel: s.stageLabel })),
    findFiledIdea: (userId, key) => {
      const state = store.read()
      const ticket = findTicket(state, state.idempotency[`${userId}:${key}`])
      return ticket ? { id: ticket.id, title: ticket.title, replyDueAt: dueAt(ticket) } : null
    },
    listIdeasForUser: userId => store.read().tickets
      .filter(t => t.reporterId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(t => toSubmitterSummary(t, viewCtx()))
  })

  app.disable('x-powered-by')
  if (config.trustProxy) app.set('trust proxy', /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy)
  app.set('etag', false)

  // One child logger per request, carrying a request id.
  app.use((req, res, next) => {
    req.id = randomUUID().slice(0, 8)
    req.log = logger.child({ requestId: req.id })
    res.set('x-request-id', req.id)
    next()
  })

  // Strict CSP: no inline scripts, no eval, nothing from another origin.
  // Inline style attributes are allowed because charts and bars set widths
  // at runtime; style ELEMENTS still have to come from this origin.
  // frame-ancestors is configurable so the app can load as a Teams tab or
  // inside an intranet portal.
  app.use((req, res, next) => {
    res.set({
      'content-security-policy': [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "style-src-attr 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self'",
        "base-uri 'none'",
        "form-action 'self'",
        "object-src 'none'",
        `frame-ancestors ${config.frameAncestors}`
      ].join('; '),
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'cross-origin-resource-policy': 'same-origin',
      ...(req.secure ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' } : {}),
      'cache-control': 'no-store'
    })
    next()
  })

  // DNS rebinding guard: only answer to hostnames we expect, so a web page on
  // some other domain that re-points its DNS at 127.0.0.1 gets nothing.
  const publicHost = config.publicUrl ? new URL(config.publicUrl).hostname.toLowerCase() : ''
  const allowedHosts = new Set(['127.0.0.1', 'localhost', '[::1]', config.host, publicHost, ...(config.allowedHosts || [])].filter(Boolean))
  app.use((req, res, next) => {
    const hostname = String(req.get('host') || '').replace(/:\d+$/, '').toLowerCase()
    if (allowedHosts.has(hostname)) next()
    else res.status(421).json(errorBody('BAD_HOST', `Unexpected host "${hostname}". Add it to ALLOWED_HOSTS if this is intended.`, req.id))
  })

  app.use(express.json({ limit: '32kb' }))

  // CSRF: every write must carry our custom header (a cross-site form or
  // image can't set it) and, if the browser sends an Origin, it must be ours.
  app.use((req, res, next) => {
    const origin = req.get('origin')
    const sameOrigin = !origin || origin === `${req.protocol}://${req.get('host')}`
    const ok = !MUTATING.has(req.method) || (req.get('x-requested-with') === 'lathe' && sameOrigin)
    if (ok) next()
    else res.status(403).json(errorBody('CSRF', ERRORS.CSRF, req.id))
  })

  app.use((req, res, next) => {
    req.user = auth.resolveUser(req)
    next()
  })

  // Rate limits: sign-in attempts per address, and writes per account.
  const limiter = createRateLimiter({ clock })
  app.use('/api', (req, res, next) => {
    const isLogin = req.path === '/auth/login' || req.path.startsWith('/auth/oidc/')
    const counted = isLogin || MUTATING.has(req.method)
    const key = isLogin ? `login:${req.ip}` : `write:${req.user?.id || req.ip}`
    const result = counted ? limiter.take(key, isLogin ? config.rateLimit.loginPerMinute : config.rateLimit.perMinute) : { ok: true }
    if (result.ok) next()
    else {
      res.set('retry-after', String(result.retryAfterS))
      res.status(429).json(errorBody('RATE_LIMITED', ERRORS.RATE_LIMITED, req.id))
    }
  })

  const requireUser = (req, res, next) => {
    if (req.user) next()
    else res.status(401).json(errorBody('NOT_SIGNED_IN', ERRORS.NOT_SIGNED_IN, req.id))
  }

  // Someone signed in with SSO files ideas under a department, so they pick
  // one before they can file.
  const requireDepartment = (req, res, next) => {
    if (!needsDepartment(req.user)) next()
    else res.status(409).json(errorBody('DEPARTMENT_REQUIRED', ERRORS.DEPARTMENT_REQUIRED, req.id))
  }

  const requireTeam = (req, res, next) => {
    if (isTeam(req.user)) next()
    else res.status(403).json(errorBody('FORBIDDEN_ROLE', ERRORS.FORBIDDEN_ROLE, req.id))
  }

  const deps = { config, store, directory, llm, auth, oidc, logger, clock, viewCtx, intake, requireUser, requireTeam, requireDepartment, version, briefIdea, briefInBackground }

  app.use('/api/auth', authRoutes(deps))
  app.use('/api/intake', requireUser, requireDepartment, intakeRoutes(deps))
  app.use('/api', systemRoutes(deps))
  app.use('/api/workspace', workspaceRoutes(deps))
  app.use('/api', requireUser, submitterRoutes(deps))
  app.use('/api', requireUser, requireTeam, teamRoutes(deps))

  app.use('/api', (req, res) => res.status(404).json(errorBody('NOT_FOUND', ERRORS.NOT_FOUND, req.id)))

  // Static files: only these folders and files, nothing else from the repo.
  // Express's own cache headers are turned off so the no-store set above wins
  // (otherwise the browser keeps serving a stale page during development).
  const NO_CACHE = { cacheControl: false, etag: false, lastModified: false }
  app.use('/shared', express.static(path.join(ROOT, 'shared'), NO_CACHE))
  // Preact + hooks + htm in one file: tagged templates, no eval, no build step.
  app.get('/vendor/preact.js', (req, res) => res.sendFile(path.join(ROOT, 'node_modules/htm/preact/standalone.module.js'), { maxAge: '1d' }))
  const FONTS = {
    'sans.woff2': '@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2',
    'mono-400.woff2': '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
    'mono-500.woff2': '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2',
    'mono-600.woff2': '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2'
  }
  app.get('/vendor/fonts/:file', (req, res) => {
    const file = FONTS[req.params.file]
    if (file) res.sendFile(path.join(ROOT, 'node_modules', file), { maxAge: '7d' })
    else res.status(404).end()
  })
  app.use(express.static(path.join(ROOT, 'public'), { index: 'index.html', ...NO_CACHE }))

  // The only place errors are caught: turn them into the standard JSON shape.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const requestId = req.id || ''
    let status = err.status || 500
    let code = err.code || 'INTERNAL'
    let message = err.expose ? err.message : ERRORS.INTERNAL
    if (err.type === 'entity.parse.failed') {
      status = 400
      code = 'VALIDATION'
      message = 'Request body is not valid JSON.'
    } else if (err.type === 'entity.too.large') {
      status = 413
      code = 'VALIDATION'
      message = 'Request is too large.'
    }
    if (status >= 500) (req.log || logger).error('request.failed', { code, message: err.message, stack: err.stack })
    res.status(status).json(errorBody(code, message, requestId, err.hint || ''))
  })

  return app
}
