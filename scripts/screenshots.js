// npm run screenshots: regenerates docs/images from the real app, running on
// fresh demo data in a headless browser (local Edge or Chrome; see
// e2e/harness.js for E2E_CHANNEL / E2E_BROWSER_PATH).
import fs from 'fs'
import path from 'path'
import { startApp, launchBrowser, signInAs } from '../e2e/harness.js'

const OUT = path.resolve(import.meta.dirname, '..', 'docs', 'images')
fs.mkdirSync(OUT, { recursive: true })

const app = await startApp()
const browser = await launchBrowser()

const shoot = async (name, { width = 1440, height = 900, scale = 2, colorScheme = 'light', as = 'u-maya', hash = '#/board', prepare = async () => {}, clip } = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme, reducedMotion: 'reduce' })
  const page = await context.newPage()
  await signInAs(page, app.base, as, hash)
  await page.evaluate(() => document.fonts.ready)
  await prepare(page)
  await page.waitForTimeout(250)
  const file = path.join(OUT, `${name}.png`)
  await page.screenshot({ path: file, clip })
  await context.close()
  process.stdout.write(`  ${path.relative(process.cwd(), file)}\n`)
  return file
}

try {
  process.stdout.write('Writing screenshots\n')
  await shoot('board', {
    prepare: page => page.locator('.kcard').first().waitFor()
  })

  // A building idea with a payback estimate and a conversation: the drawer at its fullest.
  await shoot('drawer', {
    prepare: async page => {
      const id = await page.evaluate(async () => {
        const data = await (await fetch('/api/board')).json()
        const pick = data.cards.filter(c => c.stage === 'building' && c.payback).sort((a, b) => b.hours - a.hours)[0]
        return pick.id
      })
      await page.goto(`${page.url().split('#')[0]}#/board/${id}`)
      await page.locator('.drawer .brief').waitFor()
    }
  })

  await shoot('board-dark', { colorScheme: 'dark', prepare: page => page.locator('.kcard').first().waitFor() })

  await shoot('intake', {
    width: 1280,
    height: 860,
    as: 'dept-procurement',
    hash: '#/new',
    prepare: async page => {
      await page.fill('#chat-box', 'I rebuild the daily vendor backorder list in Excel from three emails')
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: '15–30 min' }).click()
      await page.getByRole('button', { name: 'Skip', exact: true }).click()
      await page.locator('.card.confirm').waitFor()
      await page.locator('.chat-log').evaluate(el => { el.scrollTop = el.scrollHeight })
    }
  })

  await shoot('impact', { hash: '#/impact', prepare: page => page.locator('.briefing-text').waitFor() })

  await shoot('ask', {
    prepare: async page => {
      await page.locator('.kcard').first().waitFor()
      await page.keyboard.press('Control+k')
      await page.fill('#palette-q', 'Which ideas pay back fastest?')
      await page.keyboard.press('Enter')
      await page.locator('.palette-answer .mini-list li').first().waitFor()
    }
  })

  await shoot('phone', {
    width: 390,
    height: 844,
    scale: 3,
    prepare: page => page.locator('.kcard').first().waitFor()
  })

  // GitHub's social preview: 1280 × 640, the board beside the name.
  // Everything inline: a page made with setContent can't load the app's files.
  const boardPng = fs.readFileSync(path.join(OUT, 'board.png')).toString('base64')
  const ROOT = path.resolve(import.meta.dirname, '..')
  const font = fs.readFileSync(path.join(ROOT, 'node_modules/@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2')).toString('base64')
  const mark = fs.readFileSync(path.join(ROOT, 'public/img/favicon.svg')).toString('base64')
  const context = await browser.newContext({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  await page.setContent(`<!doctype html><html><head><style>
    @font-face { font-family: 'Plex'; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 700; }
    * { box-sizing: border-box; margin: 0; }
    body { width: 1280px; height: 640px; background: #f6f5f1; font-family: 'Plex', sans-serif; color: #17191c; overflow: hidden; position: relative; }
    .text { position: absolute; left: 72px; top: 0; bottom: 0; width: 440px; display: flex; flex-direction: column; justify-content: center; gap: 22px; }
    .brand { display: flex; align-items: center; gap: 14px; font-size: 30px; font-weight: 600; letter-spacing: -0.01em; }
    .brand img { width: 52px; height: 52px; }
    h1 { font-size: 46px; line-height: 1.08; font-weight: 600; letter-spacing: -0.025em; }
    p { font-size: 21px; line-height: 1.45; color: #55585d; }
    .formula { font-family: ui-monospace, Consolas, monospace; font-size: 16px; color: #0b7a63; }
    .shot { position: absolute; left: 560px; top: 64px; width: 900px; border-radius: 14px; border: 1px solid #e1dfd8; box-shadow: 0 24px 60px rgb(20 22 25 / 16%); }
  </style></head><body>
    <div class="text">
      <div class="brand"><img src="data:image/svg+xml;base64,${mark}" alt="">Lathe</div>
      <h1>Automation intake that sizes itself.</h1>
      <p>Employees describe a task in one line. The automation team gets a pipeline ranked by hours returned.</p>
      <div class="formula">minutes × runs a year ÷ 60 × people = hours</div>
    </div>
    <img class="shot" src="data:image/png;base64,${boardPng}" alt="">
  </body></html>`)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(OUT, 'social-preview.png') })
  await context.close()
  process.stdout.write(`  ${path.relative(process.cwd(), path.join(OUT, 'social-preview.png'))}\n`)
} finally {
  await browser.close()
  await app.close()
}
