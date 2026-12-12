// npm run smoke: end-to-end check through the real HTTP API, on a throwaway
// data file and a random port, so it never touches your demo data.
// It runs the sample conversation, then plays the automation team: moves the
// card, replies, and checks the submitter got pinged and can't see internal
// notes or the board.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { buildServer } from '../server/bootstrap.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lathe-smoke-'))
const { app, problems } = buildServer({
  env: { LOG_LEVEL: 'error' },
  overrides: { dataFile: path.join(dir, 'lathe.json') },
  logSink: () => {}
})
if (problems.length) {
  process.stderr.write(`${problems.join('\n')}\n`)
  process.exit(1)
}

const listener = await new Promise(resolve => { const l = app.listen(0, '127.0.0.1', () => resolve(l)) })
const base = `http://127.0.0.1:${listener.address().port}`
let failures = 0

const check = (label, ok, detail = '') => {
  if (!ok) failures += 1
  process.stdout.write(`${ok ? '  PASS' : '  FAIL'}  ${label}${detail ? `  (${detail})` : ''}\n`)
}

// Minimal cookie-aware client, signing in the same way the browser does.
const client = async userId => {
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'lathe' }, body: JSON.stringify({ userId }) })
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0]
  const call = async (method, url, body) => {
    const res = await fetch(`${base}${url}`, { method, headers: { cookie, 'content-type': 'application/json', 'x-requested-with': 'lathe' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, data: await res.json().catch(() => null) }
  }
  return { get: url => call('GET', url), post: (url, body = {}) => call('POST', url, body), patch: (url, body = {}) => call('PATCH', url, body) }
}

const say = (who, text) => process.stdout.write(`    ${who.padEnd(9)} ${text}\n`)

try {
  process.stdout.write('\nPRD sample conversation\n')
  const procurement = await client('dept-procurement')
  const start = await procurement.post('/api/intake/start')
  const sid = start.data.sessionId
  say('Lathe:', start.data.messages[0].text)
  const turns = [{ text: 'automate: I re-key PO numbers from vendor emails into the ERP every day' }, { text: '15–30 min' }, { text: 'skip' }]
  let last = null
  for (const turn of turns) {
    say('Procurement:', turn.text)
    last = await procurement.post(`/api/intake/${sid}/message`, turn)
    last.data.messages.forEach(m => say('Lathe:', m.text))
  }
  const card = last.data.messages[0].card
  check('confirm card shows ~94 hrs/yr', card?.hours === 94, `got ${card?.hours}`)
  say('Procurement:', 'yes')
  const sent = await procurement.post(`/api/intake/${sid}/message`, { action: 'send', idempotencyKey: 'smoke-1' })
  sent.data.messages.forEach(m => say('Lathe:', m.text))
  const ideaId = sent.data.messages[0].card?.ideaId
  check('idea filed with a number', Number.isInteger(ideaId), `#${ideaId}`)
  const again = await procurement.post(`/api/intake/${sid}/message`, { action: 'send', idempotencyKey: 'smoke-1' })
  check('sending twice does not file twice', /already in/.test(again.data.messages[0].text))

  process.stdout.write('\nAccess control\n')
  check('submitter gets 403 on the board', (await procurement.get('/api/board')).status === 403)

  process.stdout.write('\nTeam triage\n')
  const maya = await client('u-maya')
  const board = await maya.get('/api/board')
  const onBoard = board.data.cards.find(c => c.id === ideaId)
  check('idea is on the board in New', onBoard?.stage === 'new')
  const moved = await maya.patch(`/api/ideas/${ideaId}`, { stage: 'reviewing', expectedVersion: onBoard.version })
  check('The team moves it to Reviewing', moved.data?.idea?.stage === 'reviewing')
  await maya.post(`/api/ideas/${ideaId}/comments`, { body: 'Internal: try an Outlook rule first.', internal: true })
  await maya.post(`/api/ideas/${ideaId}/comments`, { body: 'Thanks, which vendors send the most?' })
  const pings = await procurement.get('/api/notifications')
  check('Procurement got the status ping', pings.data.items.some(n => /moved to Reviewing/.test(n.text)))
  check('Procurement got the reply ping', pings.data.items.some(n => /Automation team replied/.test(n.text)))
  const mine = await procurement.get(`/api/my/ideas/${ideaId}`)
  check('Procurement sees the public reply', mine.data.idea.comments.some(c => /which vendors/.test(c.body)))
  check('Procurement does NOT see the internal note', !JSON.stringify(mine.data).includes('Outlook rule'))
  const exported = await maya.get('/api/export/ideas.json')
  check('Export includes the idea', exported.data.ideas.some(i => i.title === onBoard.title))
  const impact = await maya.get('/api/impact')
  check('Impact reports shipped hours', impact.data.impact.shippedHours > 0)

  process.stdout.write('\nAssistant\n')
  const briefed = await maya.post(`/api/ideas/${ideaId}/brief`)
  check('Triage brief names the systems', briefed.data?.idea?.brief?.systems?.includes('erp'), briefed.data?.idea?.brief?.summary)
  const draft = await maya.post(`/api/ideas/${ideaId}/draft-reply`, { kind: 'clarify' })
  check('Reply draft comes back as text only', typeof draft.data?.draft?.text === 'string' && draft.data.draft.text.length > 20)
  const asked = await maya.post('/api/assist/ask', { question: 'What should we build next?' })
  check('Ask ranks open ideas by hours', asked.data?.answer?.ideas?.length > 0, asked.data?.answer?.text)
  check('Requester cannot ask about the backlog', (await procurement.post('/api/assist/ask', { question: 'What is open?' })).status === 403)

  process.stdout.write('\nHardening\n')
  const page = await fetch(`${base}/`)
  check('CSP has no unsafe-eval', !/unsafe-eval/.test(page.headers.get('content-security-policy') || ''))
  const audit = await maya.get('/api/workspace/audit')
  check('Export is in the audit log', audit.data?.entries?.some(e => e.action === 'export.json'))
} catch (err) {
  failures += 1
  process.stdout.write(`  FAIL  smoke crashed: ${err.message}\n`)
} finally {
  listener.close()
  fs.rmSync(dir, { recursive: true, force: true })
}

process.stdout.write(failures ? `\n${failures} check(s) failed.\n` : '\nAll smoke checks passed.\n')
process.exit(failures ? 1 : 0)
