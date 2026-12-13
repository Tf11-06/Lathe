// Shared front-end plumbing: the view library, the API client, a tiny store,
// the hash router and formatters. Views import everything from here.
//
// Rendering is Preact + htm tagged templates: no build step, no eval (the CSP
// is script-src 'self'), and every value is escaped by default. There is no
// innerHTML anywhere in this app.
import { html, render, useState, useEffect, useRef, useMemo, useCallback } from '/vendor/preact.js'
import { UI, ERRORS, fill, brandValues } from '/shared/strings.js'

export { html, render, useState, useEffect, useRef, useMemo, useCallback, UI, ERRORS }

// ---- API ------------------------------------------------------------------

// Every write carries x-requested-with (the server's CSRF check). Always
// resolves to { ok, status, data, error } and never throws.
const HEADERS = { 'content-type': 'application/json', 'x-requested-with': 'lathe' }

const request = async (method, url, body) => {
  let result = { ok: false, status: 0, data: null, error: { code: 'NETWORK', message: UI.toast.network } }
  try {
    const res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: method === 'GET' ? {} : HEADERS,
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const data = await res.json().catch(() => null)
    result = { ok: res.ok, status: res.status, data, error: res.ok ? null : (data?.error || { code: `HTTP_${res.status}`, message: ERRORS.INTERNAL }) }
  } catch (err) {
    result.error.detail = err.message
  }
  if (result.status === 401 && !url.startsWith('/api/auth/')) store.set({ user: null })
  return result
}

export const api = {
  get: url => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  patch: (url, body = {}) => request('PATCH', url, body)
}

// ---- store ----------------------------------------------------------------

// One small global store for what several views share: who is signed in,
// the workspace's names, the route, toasts. Everything else is view state.
const listeners = new Set()
let state = { ready: false, user: null, workspace: null, ai: 'mock', route: { name: '', id: null }, toasts: [], unread: 0, paletteOpen: false }

export const store = {
  get: () => state,
  set: patch => {
    state = { ...state, ...patch }
    listeners.forEach(fn => fn(state))
  },
  subscribe: fn => {
    listeners.add(fn)
    return () => listeners.delete(fn)
  }
}

export const useStore = () => {
  const [snapshot, setSnapshot] = useState(state)
  useEffect(() => store.subscribe(setSnapshot), [])
  return snapshot
}

// Fills a template with the workspace's names ({team}, {assistant}, {company}).
export const t = (template, values = {}) => fill(template, { ...brandValues(state.workspace), ...values })

let toastId = 0
export const toast = (text, kind = 'info') => {
  const id = ++toastId
  store.set({ toasts: [...state.toasts, { id, text, kind }] })
  setTimeout(() => store.set({ toasts: state.toasts.filter(x => x.id !== id) }), kind === 'error' ? 6000 : 3500)
}

// ---- router ---------------------------------------------------------------

export const ROUTES = ['board', 'impact', 'new', 'ideas', 'settings']

export const parseRoute = () => {
  const [name = '', id = ''] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/')
  return { name: ROUTES.includes(name) ? name : '', id: /^\d+$/.test(id) ? Number(id) : null }
}

export const go = (name, id = null) => {
  const next = `#/${name}${id ? `/${id}` : ''}`
  if (location.hash === next) store.set({ route: parseRoute() })
  else location.hash = next
}

export const homeFor = user => user?.team ? 'board' : 'new'

// ---- data hooks -----------------------------------------------------------

// Loads `url`, and reloads every `everyMs` while the tab is visible. Returns
// { data, error, loading, reload, setData }. A response that arrives after a
// newer request started is dropped.
export const useResource = (url, { everyMs = 0, pick = d => d } = {}) => {
  const [box, setBox] = useState({ data: null, error: null, loading: true })
  const seq = useRef(0)
  const reload = useCallback(async () => {
    const mine = ++seq.current
    const res = url ? await api.get(url) : null
    if (mine !== seq.current || !res) return
    setBox(prev => res.ok ? { data: pick(res.data), error: null, loading: false } : { data: prev.data, error: res.error, loading: false })
  }, [url])
  useEffect(() => {
    setBox({ data: null, error: null, loading: Boolean(url) })
    reload()
    const timer = everyMs ? setInterval(() => { if (!document.hidden) reload() }, everyMs) : null
    return () => {
      seq.current += 1
      if (timer) clearInterval(timer)
    }
  }, [url])
  // A local update wins over any poll already in flight.
  const setData = data => {
    seq.current += 1
    setBox({ data, error: null, loading: false })
  }
  return { ...box, reload, setData }
}

// ---- formatting -----------------------------------------------------------

const NUM = new Intl.NumberFormat('en-US')
export const num = n => n === null || n === undefined ? '–' : NUM.format(n)

const DAY = 86400000

export const ago = (iso, now = Date.now()) => {
  const ms = Math.max(0, now - new Date(iso).getTime())
  let text = 'just now'
  if (ms >= 365 * DAY) text = `${Math.floor(ms / (365 * DAY))}y ago`
  else if (ms >= 30 * DAY) text = `${Math.floor(ms / (30 * DAY))}mo ago`
  else if (ms >= DAY) text = `${Math.floor(ms / DAY)}d ago`
  else if (ms >= 3600000) text = `${Math.floor(ms / 3600000)}h ago`
  else if (ms >= 60000) text = `${Math.floor(ms / 60000)}m ago`
  return text
}

export const shortDate = iso => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(iso))
export const dateTime = iso => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
export const monthLabel = key => new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(new Date(`${key}-01T00:00:00Z`))

export const cx = (...parts) => parts.filter(Boolean).join(' ')

export const slaText = sla => {
  let text = ''
  if (sla.state === 'overdue') text = fill(UI.sla.overdue, { days: sla.overdueDays })
  else if (sla.state === 'owe') text = UI.sla.owe
  else if (sla.state === 'on-track') text = fill(UI.sla.due, { date: shortDate(sla.dueAt) })
  return text
}

export const sourceLabel = source => ({ mock: UI.assist.sourceMock, anthropic: UI.assist.sourceClaude, openai: UI.assist.sourceOpenAi }[source] || source)
