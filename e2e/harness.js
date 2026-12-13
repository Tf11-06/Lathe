// Browser test harness: a fresh Lathe on a free port with its own temp data
// file, and a headless browser that fails the test on any console error.
//
// The browser is the Edge or Chrome already installed on the machine
// (playwright-core downloads nothing). Pick one with E2E_CHANNEL=msedge|chrome,
// or point E2E_BROWSER_PATH at any Chromium build.
import fs from 'fs'
import os from 'os'
import path from 'path'
import net from 'net'
import { chromium } from 'playwright-core'
import { buildServer } from '../server/bootstrap.js'

export const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer()
  probe.unref()
  probe.on('error', reject)
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => resolve(port))
  })
})

export const startApp = async (env = {}) => {
  const port = env.PORT ? Number(env.PORT) : await freePort()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-e2e-'))
  const built = buildServer({
    env: { LOG_LEVEL: 'error', RATE_LIMIT_PER_MINUTE: '5000', RATE_LIMIT_LOGIN_PER_MINUTE: '500', ...env },
    overrides: { dataFile: path.join(dir, 'lathe.json') },
    logSink: () => {}
  })
  if (built.problems.length) throw new Error(built.problems.join('\n'))
  const listener = await new Promise(resolve => { const l = built.app.listen(port, '127.0.0.1', () => resolve(l)) })
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    store: built.store,
    close: () => new Promise(resolve => listener.close(() => { fs.rmSync(dir, { recursive: true, force: true }); resolve() }))
  }
}

export const launchBrowser = () => chromium.launch({
  headless: process.env.E2E_HEADED !== '1',
  ...(process.env.E2E_BROWSER_PATH
    ? { executablePath: process.env.E2E_BROWSER_PATH }
    : { channel: process.env.E2E_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome') })
})

// A page in its own context (own cookies), collecting every console error and
// uncaught exception. Call page.assertClean() before the test ends.
export const openPage = async (browser, { viewport = { width: 1280, height: 860 }, colorScheme = 'light', isMobile = false } = {}) => {
  const context = await browser.newContext({ viewport, colorScheme, isMobile, hasTouch: isMobile, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const errors = []
  // A 4xx the app asked for and handled (a refused save, a 401 before sign-in)
  // is logged by the browser but is not a bug; 5xx and script errors are.
  const expected = text => /Failed to load resource: the server responded with a status of 4\d\d/.test(text)
  page.on('console', msg => { if (msg.type() === 'error' && !expected(msg.text())) errors.push(`console: ${msg.text()}`) })
  page.on('pageerror', err => errors.push(`page: ${err.message}`))
  page.assertClean = () => {
    if (errors.length) throw new Error(`Browser errors:\n${errors.join('\n')}`)
  }
  page.errors = errors
  return page
}

// Signs the page's context in through the demo picker's API (the UI path is
// covered by its own test), then loads `hash`.
export const signInAs = async (page, base, userId, hash = '') => {
  const res = await page.context().request.post(`${base}/api/auth/login`, { headers: { 'x-requested-with': 'lathe' }, data: { userId } })
  if (!res.ok()) throw new Error(`login ${userId}: ${res.status()}`)
  await page.goto(`${base}/${hash}`)
  await page.waitForSelector('#main')
}

// Calls the API with the page's cookies.
export const api = async (page, base, method, url, data) => {
  const res = await page.context().request.fetch(`${base}${url}`, { method, headers: { 'x-requested-with': 'lathe' }, data })
  return res.json()
}

// True when nothing on the page is wider than the viewport.
export const noHorizontalScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

// Basic accessibility checks that need no extra tooling: one h1, every
// control has a name, every form field has a label, no duplicate ids.
export const a11yProblems = page => page.evaluate(() => {
  const problems = []
  const visible = el => el.offsetParent !== null || el.getClientRects().length > 0
  const h1s = [...document.querySelectorAll('h1')].filter(visible)
  if (h1s.length !== 1) problems.push(`${h1s.length} visible h1 elements`)
  const nameOf = el => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim() ||
    (el.getAttribute('aria-labelledby') ? document.getElementById(el.getAttribute('aria-labelledby'))?.textContent?.trim() : '') ||
    (el.labels && [...el.labels].map(l => l.textContent.trim()).join(' ')) || ''
  document.querySelectorAll('button, a[href], [role=button], [role=tab], [role=option]').forEach(el => {
    if (visible(el) && !nameOf(el)) problems.push(`unnamed ${el.tagName.toLowerCase()} ${el.className}`)
  })
  document.querySelectorAll('input:not([type=hidden]):not([type=radio]):not([type=checkbox]), select, textarea').forEach(el => {
    if (!nameOf(el) && !el.getAttribute('aria-labelledby')) problems.push(`unlabelled ${el.tagName.toLowerCase()}#${el.id}`)
  })
  const ids = [...document.querySelectorAll('[id]')].map(el => el.id)
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i)
  if (dupes.length) problems.push(`duplicate ids: ${[...new Set(dupes)].join(', ')}`)
  return problems
})
