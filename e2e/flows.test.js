// Every user flow, in a real browser. Run with `npm run e2e`.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startApp, launchBrowser, openPage, signInAs, api, noHorizontalScroll, a11yProblems, freePort } from './harness.js'
import { startFakeIdp } from './fake-idp.js'

let browser = null

before(async () => { browser = await launchBrowser() })
after(async () => { await browser?.close() })

// Each test gets its own server and data, so they can't affect each other.
const withApp = async (fn, env) => {
  const app = await startApp(env)
  try {
    await fn(app)
  } finally {
    await app.close()
  }
}

const column = (page, stage) => page.locator(`.column[data-stage="${stage}"]`)

test('requester signs in, files an idea by chat, tracks it and withdraws it', () => withApp(async ({ base }) => {
  const page = await openPage(browser)
  await page.goto(base)
  await page.getByRole('heading', { name: 'Sign in to Ardent Supply Co.' }).waitFor()
  await page.selectOption('#si-dept', 'dept-procurement')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { name: 'New idea' }).waitFor()
  assert.match(page.url(), /#\/new$/)

  await page.fill('#chat-box', 'I rebuild the daily vendor backorder list in Excel from three emails')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: '15–30 min' }).click()
  await page.getByRole('button', { name: 'Skip', exact: true }).click()
  const confirm = page.locator('.card.confirm').last()
  await confirm.waitFor()
  assert.equal(await confirm.locator('.figure').textContent(), '94')
  await page.getByRole('button', { name: 'Send it' }).click()
  const filed = page.locator('.card.filed')
  await filed.waitFor()
  const id = (await filed.textContent()).match(/#(\d+)/)[1]

  await filed.getByRole('link', { name: 'View idea' }).click()
  await page.getByRole('heading', { name: 'Rebuild the daily vendor backorder list in Excel from three emails' }).waitFor()
  assert.match(await page.locator('.track li.now').textContent(), /New/)
  await page.getByText(/No replies yet/).waitFor()

  await page.getByRole('link', { name: 'All ideas' }).click()
  await page.locator('.idea-row', { hasText: `#${id}` }).waitFor()

  await page.locator('.idea-row', { hasText: `#${id}` }).click()
  await page.getByRole('button', { name: 'Withdraw idea' }).click()
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click()
  await page.getByText('Idea withdrawn').waitFor()
  await page.locator('.stage-not-a-fit').first().waitFor()
  assert.equal(await page.getByRole('button', { name: 'Withdraw idea' }).count(), 0)
  assert.deepEqual(await a11yProblems(page), [])
  page.assertClean()
}))

test('team moves cards by keyboard and by drag, and opens the drawer', () => withApp(async ({ base }) => {
  const page = await openPage(browser, { viewport: { width: 1440, height: 900 } })
  await signInAs(page, base, 'u-maya', '#/board')
  const first = column(page, 'new').locator('.kcard').first()
  const id = await first.getAttribute('data-card')

  await first.focus()
  await page.keyboard.press('Shift+ArrowRight')
  await column(page, 'reviewing').locator(`[data-card="${id}"]`).waitFor()
  assert.match(await page.locator('[aria-live=assertive]').textContent(), new RegExp(`Moved #${id} to Reviewing`))

  await column(page, 'reviewing').locator(`[data-card="${id}"]`).dragTo(column(page, 'scoped').locator('.column-body'))
  await column(page, 'scoped').locator(`[data-card="${id}"]`).waitFor()

  // The move stuck on the server, not just on screen.
  const idea = await api(page, base, 'GET', `/api/ideas/${id}`)
  assert.equal(idea.idea.stage, 'scoped')

  await column(page, 'scoped').locator(`[data-card="${id}"]`).click()
  await page.locator('.drawer .mono', { hasText: `#${id}` }).waitFor()
  assert.match(page.url(), new RegExp(`#/board/${id}$`))
  await page.keyboard.press('Escape')
  await page.locator('.drawer').waitFor({ state: 'detached' })
  assert.deepEqual(await a11yProblems(page), [])
  page.assertClean()
}))

test('team triages in the drawer: brief, draft, reply, note, Not a Fit; the requester sees only what they should', () => withApp(async ({ base }) => {
  const team = await openPage(browser, { viewport: { width: 1440, height: 900 } })
  await signInAs(team, base, 'u-maya', '#/board')
  const card = column(team, 'new').locator('.kcard').first()
  const id = await card.getAttribute('data-card')
  const reporter = (await api(team, base, 'GET', `/api/ideas/${id}`)).idea.reporter.id
  await card.click()
  const drawer = team.locator('.drawer')
  await drawer.locator('.brief').waitFor()

  // Apply the brief's suggestions; build effort and payback appear.
  await drawer.getByRole('button', { name: 'Apply' }).click()
  await team.waitForFunction(() => document.querySelector('#d-effort')?.value !== '')
  await drawer.locator('.payback').waitFor()

  // Draft a reply, edit it, post it.
  await drawer.locator('.draft-pick select').selectOption('clarify')
  await team.waitForFunction(() => document.querySelector('#d-body')?.value.length > 20)
  await team.fill('#d-body', `${await team.inputValue('#d-body')}\nThanks!`)
  await drawer.getByRole('button', { name: 'Post' }).click()
  await drawer.locator('.thread-comment', { hasText: 'Thanks!' }).waitFor()

  // An internal note.
  await drawer.getByRole('button', { name: 'Internal note' }).click()
  await team.fill('#d-body', 'Secret: check the vendor contract first.')
  await drawer.getByRole('button', { name: 'Post' }).click()
  await drawer.locator('.thread-comment.internal', { hasText: 'Secret' }).waitFor()

  // Not a Fit needs a reason.
  await team.selectOption('#d-stage', 'not-a-fit')
  const confirm = team.getByRole('button', { name: 'Mark Not a Fit' })
  assert.equal(await confirm.isDisabled(), true)
  await team.fill('#reason-box', 'A vendor portal update next month fixes this.')
  await confirm.click()
  await team.waitForFunction(() => document.querySelector('#d-stage')?.value === 'not-a-fit')
  team.assertClean()

  const requester = await openPage(browser)
  await signInAs(requester, base, reporter, `#/ideas/${id}`)
  await requester.getByText('Thanks!').waitFor()
  await requester.getByText('A vendor portal update next month fixes this.').first().waitFor()
  assert.equal(await requester.getByText('Secret').count(), 0)
  const body = await requester.content()
  assert.doesNotMatch(body, /check the vendor contract/)
  // The inbox has the pings.
  await requester.locator('.badge-count').waitFor()
  await requester.getByRole('button', { name: /Notifications/ }).click()
  await requester.locator('.inbox-item', { hasText: 'Not a Fit' }).waitFor()
  requester.assertClean()
}))

test('team merges a duplicate; its requester then follows the original', () => withApp(async ({ base }) => {
  const sales = await openPage(browser)
  await signInAs(sales, base, 'dept-sales')
  const dup = (await api(sales, base, 'POST', '/api/tickets', { text: 'Every week I paste invoice totals out of the ERP into Excel' })).idea.id
  const finance = await openPage(browser)
  await signInAs(finance, base, 'dept-finance')
  const original = (await api(finance, base, 'POST', '/api/tickets', { text: 'Every week I copy invoice totals from the ERP into a spreadsheet' })).idea.id

  const team = await openPage(browser, { viewport: { width: 1440, height: 900 } })
  await signInAs(team, base, 'u-maya', `#/board/${dup}`)
  const similar = team.locator('.drawer .mini-list li', { hasText: `#${original}` })
  await similar.getByRole('button', { name: 'Merge into this' }).click()
  await team.getByRole('dialog', { name: new RegExp(`Merge #${dup} into #${original}`) }).getByRole('button', { name: 'Merge' }).click()
  await team.waitForURL(new RegExp(`#/board/${original}$`))
  await team.locator('.drawer', { hasText: 'Also wanted by' }).waitFor()
  await column(team, 'new').locator(`[data-card="${original}"] .tag.accent`, { hasText: '+1' }).waitFor()
  team.assertClean()

  await sales.goto(`${base}/#/ideas`)
  const row = sales.locator('.idea-row', { hasText: `#${original}` })
  await row.locator('.tag', { hasText: 'Following' }).waitFor()
  await sales.goto(`${base}/#/ideas/${dup}`)
  await sales.getByRole('link', { name: `Open #${original}` }).click()
  await sales.getByText(/You follow it because/).waitFor()
  sales.assertClean()
}))

test('search and ask from the palette', () => withApp(async ({ base }) => {
  const page = await openPage(browser, { viewport: { width: 1440, height: 900 } })
  await signInAs(page, base, 'u-maya', '#/board')
  await page.keyboard.press('Control+k')
  await page.fill('#palette-q', '1034')
  await page.keyboard.press('Enter')
  await page.locator('.drawer .mono', { hasText: '#1034' }).waitFor()
  await page.keyboard.press('Escape')

  await page.keyboard.press('Control+k')
  await page.fill('#palette-q', 'What should we build next?')
  await page.keyboard.press('Enter')
  const answer = page.locator('.palette-answer')
  await answer.locator('.answer-text').waitFor()
  assert.match(await answer.textContent(), /Built-in rules/)
  assert.ok(await answer.locator('.mini-list li').count() > 0)
  await answer.locator('.mini-list .link-row').first().click()
  await page.locator('.drawer').waitFor()
  page.assertClean()
}))

test('list layout sorts, and filters narrow the board', () => withApp(async ({ base }) => {
  const page = await openPage(browser, { viewport: { width: 1440, height: 900 } })
  await signInAs(page, base, 'u-maya', '#/board')
  await page.getByRole('button', { name: 'List' }).click()
  const rows = page.locator('.ideas-table tbody tr')
  const total = await rows.count()
  assert.ok(total > 20)
  const hours = async () => (await page.locator('.ideas-table tbody td.num').allTextContents()).map(t => Number(t.replace(/\D/g, '')) || -1)
  const sorted = await hours()
  assert.deepEqual(sorted, [...sorted].sort((a, b) => b - a))
  await page.selectOption('#f-dept', 'Warehouse')
  assert.ok(await rows.count() < total)
  assert.equal(await rows.filter({ hasNotText: 'Warehouse' }).count(), 0)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  assert.equal(await rows.count(), total)
  await page.getByRole('button', { name: /owe a reply/ }).click()
  assert.ok(await rows.count() < total)
  await page.getByRole('button', { name: 'Board' }).click()
  page.assertClean()
}))

test('impact and settings: rename the team, add a holiday, see it audited', () => withApp(async ({ base }) => {
  const page = await openPage(browser, { viewport: { width: 1440, height: 900 } })
  await signInAs(page, base, 'u-maya', '#/impact')
  await page.getByRole('heading', { name: 'Impact' }).waitFor()
  assert.equal(await page.locator('.kpi').count(), 6)
  assert.equal(await page.locator('.trend-col').count(), 6)
  await page.locator('.briefing-text').waitFor()

  await page.getByRole('link', { name: 'Settings' }).click()
  await page.fill('#s-team', 'Automation guild')
  await page.locator('.savebar').waitFor()
  await page.fill('#s-holiday', '2026-12-25')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.getByText('Saved').first().waitFor()
  await page.locator('.savebar').waitFor({ state: 'detached' })
  await page.locator('.activity', { hasText: 'Changed team name, holidays' }).waitFor()

  await page.getByRole('link', { name: 'Impact' }).click()
  await page.getByText(/every idea the Automation guild shipped/).waitFor()
  assert.deepEqual(await a11yProblems(page), [])
  page.assertClean()
}))

test('settings refuses a change that would leave no admin, and keeps the draft', () => withApp(async ({ base }) => {
  const page = await openPage(browser)
  await signInAs(page, base, 'u-maya', '#/settings')
  await page.locator('.edit-list input[type=checkbox]').first().uncheck()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.getByText('Keep at least one active admin.').waitFor()
  await page.locator('.savebar').waitFor()
  page.assertClean()
}))

test('every page fits a phone screen, for requesters and the team', () => withApp(async ({ base }) => {
  const requester = await openPage(browser, { viewport: { width: 375, height: 812 }, isMobile: true })
  await signInAs(requester, base, 'dept-finance', '#/new')
  for (const hash of ['#/new', '#/ideas', '#/ideas/1001']) {
    await requester.goto(`${base}/${hash}`)
    await requester.locator('h1').first().waitFor()
    assert.ok(await noHorizontalScroll(requester), `requester ${hash} scrolls sideways`)
  }
  requester.assertClean()

  const team = await openPage(browser, { viewport: { width: 375, height: 812 }, isMobile: true })
  await signInAs(team, base, 'u-maya', '#/board')
  for (const hash of ['#/board', '#/board/1034', '#/impact', '#/settings']) {
    await team.goto(`${base}/${hash}`)
    await team.locator('h1').first().waitFor()
    assert.ok(await noHorizontalScroll(team), `team ${hash} scrolls sideways`)
  }
  await team.goto(`${base}/#/board`)
  await team.getByRole('tab', { name: /Shipped/ }).click()
  await team.locator('.column[data-stage="shipped"]').waitFor({ state: 'visible' })
  assert.equal(await team.locator('.column[data-stage="new"]').isVisible(), false)
  team.assertClean()
}))

test('dark and high-contrast themes apply and persist', () => withApp(async ({ base }) => {
  const page = await openPage(browser, { colorScheme: 'dark' })
  await signInAs(page, base, 'u-maya', '#/board')
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  assert.equal(await bg(), 'rgb(16, 18, 20)')
  await page.locator('.account-btn').click()
  await page.getByText('High contrast').click()
  assert.equal(await bg(), 'rgb(255, 255, 255)')
  await page.reload()
  await page.locator('#main').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'contrast')
  page.assertClean()
}))

test('single sign-on: sign in at the provider, choose a department, file an idea', async () => {
  const idpPort = await freePort()
  const idp = await startFakeIdp({ port: idpPort, clientId: 'lathe-e2e', clientSecret: 'e2e-secret', user: { sub: 'e2e-1', email: 'robin@acme.test', email_verified: true, name: 'Robin Park' } })
  const appPort = await freePort()
  // PUBLIC_URL must be known before the server starts, so pick its port first.
  const app = await startApp({
    PORT: String(appPort),
    AUTH_PROVIDER: 'oidc',
    OIDC_ISSUER: idp.issuer,
    OIDC_CLIENT_ID: 'lathe-e2e',
    OIDC_CLIENT_SECRET: 'e2e-secret',
    OIDC_PROVIDER_NAME: 'Acme SSO',
    PUBLIC_URL: `http://127.0.0.1:${appPort}`,
    SESSION_SECRET: 's'.repeat(40)
  }).catch(err => { idp.close(); throw err })
  try {
    const base = app.base
    const page = await openPage(browser)
    await page.goto(`${base}/#/new`)
    await page.getByRole('button', { name: 'Sign in with Acme SSO' }).click()
    await page.getByRole('heading', { name: 'Which department are you in?' }).waitFor()
    await page.selectOption('#dept-pick', 'operations')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('heading', { name: 'New idea' }).waitFor()
    assert.match(await page.locator('.msg.assistant .bubble').first().textContent(), /Hi Robin/)
    await page.locator('.account-btn', { hasText: 'Operations' }).waitFor()
    page.assertClean()
  } finally {
    await app.close()
    await idp.close()
  }
})

test('a sign-in error from the provider is explained, then cleared from the address', async () => {
  const appPort = await freePort()
  const app = await startApp({
    PORT: String(appPort),
    AUTH_PROVIDER: 'oidc',
    OIDC_ISSUER: 'http://127.0.0.1:9',
    OIDC_CLIENT_ID: 'x',
    OIDC_CLIENT_SECRET: 'y',
    PUBLIC_URL: `http://127.0.0.1:${appPort}`,
    SESSION_SECRET: 's'.repeat(40)
  })
  try {
    const page = await openPage(browser)
    await page.goto(`${app.base}/?signin_error=denied`)
    await page.getByText('Sign-in was cancelled').waitFor()
    assert.equal(new URL(page.url()).search, '')
    page.assertClean()
  } finally {
    await app.close()
  }
})
