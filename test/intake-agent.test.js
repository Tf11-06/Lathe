import { createIntakeAgent } from '../server/lib/intake-agent.js'
import { createLlm } from '../server/adapters/llm/index.js'

const quietLogger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} }
const user = { id: 'dept-procurement', firstName: 'Procurement', greetName: 'Procurement team', name: 'Procurement team', department: 'Procurement' }

const setup = () => {
  let now = Date.parse('2026-09-28T14:00:00Z')
  const filed = []
  const agent = createIntakeAgent({
    llm: createLlm({ llmConfig: { provider: 'mock' }, logger: quietLogger }),
    logger: quietLogger,
    clock: () => now,
    fileIdea: async ({ user: u, draft, idempotencyKey, transcript }) => {
      const existing = filed.find(f => f.key === `${u.id}:${idempotencyKey}`)
      if (existing) return existing
      const ticket = { id: 1001 + filed.length, title: draft.title, replyDueAt: '2026-09-30T14:00:00.000Z', key: `${u.id}:${idempotencyKey}`, draft: JSON.parse(JSON.stringify(draft)), transcript: [...transcript] }
      filed.push(ticket)
      return ticket
    },
    findFiledIdea: (userId, key) => filed.find(f => f.key === `${userId}:${key}`) || null,
    listIdeasForUser: () => filed.map(f => ({ id: f.id, title: f.title, stageLabel: 'New' })),
    formatDue: () => 'Wed, Sep 30'
  })
  return { agent, filed, tick: ms => { now += ms } }
}

const lastText = res => res.messages[res.messages.length - 1].text

describe('intake agent: PRD sample conversation', () => {
  test('one line, three questions (frequency pre-filled), confirm, send', async () => {
    const { agent, filed } = setup()
    const start = await agent.start(user)
    expect(start.messages[0].text).toMatch(/Hi Procurement team/)
    expect(start.messages[0].quickReplies.length).toBe(3)

    let res = await agent.handle(start.sessionId, user, { text: 'automate: I re-key PO numbers from vendor emails into the ERP every day' })
    // "every day" was detected, so only 2 questions remain, time first.
    expect(res.state).toBe('asking')
    expect(res.pendingField).toBe('timeEach')
    expect(lastText(res)).toMatch(/Two quick optional questions/)
    expect(res.messages[0].quickReplies.map(q => q.label)).toContain('15–30 min')

    res = await agent.handle(start.sessionId, user, { text: '15–30 min' })
    expect(res.pendingField).toBe('others')

    res = await agent.handle(start.sessionId, user, { text: 'skip' })
    expect(res.state).toBe('confirm')
    const card = res.messages[0].card
    expect(card.type).toBe('confirm')
    expect(card.hours).toBe(94)
    expect(card.summary).toBe('Re-key PO numbers from vendor emails into the ERP, 15–30 min each, daily.')
    expect(lastText(res)).toMatch(/roughly 94 hours a year/)

    res = await agent.handle(start.sessionId, user, { text: 'yes' })
    expect(res.state).toBe('filed')
    expect(lastText(res)).toBe('Sent as idea #1001. The automation team replies by Wed, Sep 30, and I will message you here when it moves.')
    expect(filed).toHaveLength(1)
    expect(filed[0].transcript[0]).toEqual({ role: 'user', text: 'automate: I re-key PO numbers from vendor emails into the ERP every day' })
  })
})

describe('intake agent: behaviors', () => {
  const describeIdea = async (agent, text = 'I copy the open orders report into a spreadsheet') => {
    const s = await agent.start(user)
    const res = await agent.handle(s.sessionId, user, { text })
    return { sessionId: s.sessionId, res }
  }

  test('asks all three when nothing is pre-filled, and chips work', async () => {
    const { agent } = setup()
    const { sessionId, res } = await describeIdea(agent)
    expect(res.pendingField).toBe('timeEach')
    expect(lastText(res)).toMatch(/Three quick optional questions/)
    let r = await agent.handle(sessionId, user, { choice: { field: 'timeEach', value: '30-60' } })
    expect(r.pendingField).toBe('frequency')
    r = await agent.handle(sessionId, user, { choice: { field: 'frequency', value: 'weekly' } })
    r = await agent.handle(sessionId, user, { choice: { field: 'others', value: 'whole-team' } })
    expect(r.state).toBe('confirm')
    // 45 min × 50 ÷ 60 × 5 = 187.5 → 188
    expect(r.messages[0].card.hours).toBe(188)
  })

  test('skipping everything still files, as unsized', async () => {
    const { agent, filed } = setup()
    const { sessionId } = await describeIdea(agent)
    await agent.handle(sessionId, user, { choice: { field: 'timeEach', value: null } })
    await agent.handle(sessionId, user, { text: 'pass' })
    const r = await agent.handle(sessionId, user, { text: 'skip' })
    expect(r.state).toBe('confirm')
    expect(r.messages[0].card.hours).toBeNull()
    expect(lastText(r)).toMatch(/not sized yet/)
    await agent.handle(sessionId, user, { action: 'send' })
    expect(filed).toHaveLength(1)
  })

  test('unclear answer re-asks once, then moves on', async () => {
    const { agent } = setup()
    const { sessionId } = await describeIdea(agent)
    let r = await agent.handle(sessionId, user, { text: 'it depends on the vendor' })
    expect(r.pendingField).toBe('timeEach')
    expect(lastText(r)).toMatch(/didn't catch that/)
    r = await agent.handle(sessionId, user, { text: 'hard to say really' })
    expect(r.pendingField).toBe('frequency')
  })

  test('"change" from confirm re-asks one question and returns to confirm', async () => {
    const { agent } = setup()
    const { sessionId } = await describeIdea(agent, 'I spend 20 min every day copying the open orders report into a spreadsheet')
    let r = await agent.handle(sessionId, user, { text: 'just me' })
    expect(r.state).toBe('confirm')
    r = await agent.handle(sessionId, user, { action: 'change', field: 'timeEach' })
    expect(r.pendingField).toBe('timeEach')
    r = await agent.handle(sessionId, user, { choice: { field: 'timeEach', value: '1-2h' } })
    expect(r.state).toBe('confirm')
    expect(r.messages[0].card.hours).toBe(375)
  })

  test('edit keeps answers and updates the description', async () => {
    const { agent } = setup()
    const { sessionId } = await describeIdea(agent, 'I spend 20 min every day copying the open orders report into a spreadsheet')
    await agent.handle(sessionId, user, { text: 'just me' })
    let r = await agent.handle(sessionId, user, { action: 'edit' })
    expect(r.state).toBe('editing')
    r = await agent.handle(sessionId, user, { text: 'I copy the open orders report and the backorder list into a spreadsheet' })
    expect(r.state).toBe('confirm')
    expect(r.messages[0].card.description).toMatch(/backorder list/)
    expect(r.messages[0].card.hours).toBe(94)
  })

  test('cancel sends nothing', async () => {
    const { agent, filed } = setup()
    const { sessionId } = await describeIdea(agent)
    const r = await agent.handle(sessionId, user, { text: 'cancel' })
    expect(r.state).toBe('cancelled')
    expect(filed).toHaveLength(0)
  })

  test('status question mid-idea lists ideas and re-shows the question', async () => {
    const { agent } = setup()
    const { sessionId } = await describeIdea(agent)
    const r = await agent.handle(sessionId, user, { text: "what's the status of my ideas?" })
    expect(r.messages[0].text).toMatch(/haven't sent any ideas/)
    expect(r.messages[1].quickReplies.length).toBeGreaterThan(0)
    expect(r.pendingField).toBe('timeEach')
  })

  test('double send files once', async () => {
    const { agent, filed } = setup()
    const { sessionId } = await describeIdea(agent, 'I spend 20 min every day copying the open orders report into a spreadsheet')
    await agent.handle(sessionId, user, { text: 'skip' })
    const [a, b] = await Promise.all([
      agent.handle(sessionId, user, { action: 'send', idempotencyKey: 'k1' }),
      agent.handle(sessionId, user, { action: 'send', idempotencyKey: 'k1' })
    ])
    expect(filed).toHaveLength(1)
    expect([a.state, b.state]).toEqual(['filed', 'filed'])
  })

  test('send after a lost session returns the already-filed idea when the key matches', async () => {
    const { agent } = setup()
    const { sessionId } = await describeIdea(agent, 'I spend 20 min every day copying the open orders report into a spreadsheet')
    await agent.handle(sessionId, user, { text: 'skip' })
    await agent.handle(sessionId, user, { action: 'send', idempotencyKey: 'k2' })
    const r = await agent.handle('gone-session', user, { action: 'send', idempotencyKey: 'k2' })
    expect(lastText(r)).toMatch(/#1001/)
    expect(await agent.handle('gone-session', user, { text: 'hi' })).toBeNull()
  })

  test("another person's session is treated as lost", async () => {
    const { agent } = setup()
    const { sessionId } = await describeIdea(agent)
    expect(await agent.handle(sessionId, { id: 'dept-finance', firstName: 'Accounting', greetName: 'Accounting team' }, { text: '20 min' })).toBeNull()
  })

  test('too-short descriptions ask for more', async () => {
    const { agent } = setup()
    const s = await agent.start(user)
    const r = await agent.handle(s.sessionId, user, { text: 'excel' })
    expect(r.state).toBe('describe')
    expect(lastText(r)).toMatch(/say a bit more/)
  })

  test('seed text (Teams message action) starts the flow immediately', async () => {
    const { agent } = setup()
    const s = await agent.start(user, 'I re-key PO numbers from vendor emails into the ERP every day')
    expect(s.state).toBe('asking')
    expect(s.messages).toHaveLength(2)
  })

  test('a new line after filing starts a new idea', async () => {
    const { agent, filed } = setup()
    const { sessionId } = await describeIdea(agent, 'I spend 20 min every day copying the open orders report into a spreadsheet')
    await agent.handle(sessionId, user, { text: 'skip' })
    await agent.handle(sessionId, user, { text: 'send it' })
    const r = await agent.handle(sessionId, user, { text: 'Every Friday I build the vendor scorecard by hand' })
    expect(r.state).toBe('asking')
    await agent.handle(sessionId, user, { text: 'skip' })
    await agent.handle(sessionId, user, { text: 'skip' })
    await agent.handle(sessionId, user, { text: 'yes' })
    expect(filed).toHaveLength(2)
  })
})

describe('intake agent: review regressions', () => {
  test('an idea that mentions "status" is an idea, not a status question', async () => {
    const { agent } = setup()
    const s = await agent.start(user)
    const r = await agent.handle(s.sessionId, user, { text: 'Update the order status in the ERP every morning by hand' })
    expect(r.state).toBe('asking')
  })

  test('short status questions still work', async () => {
    const { agent } = setup()
    const s = await agent.start(user)
    for (const q of ['status', 'any updates?', "what's the status of my ideas?", 'my ideas']) {
      const r = await agent.handle(s.sessionId, user, { text: q })
      expect(r.messages[0].text).toMatch(/haven't sent any ideas/)
    }
  })

  test('start over after "change" asks every question for the next idea', async () => {
    const { agent } = setup()
    const s = await agent.start(user)
    await agent.handle(s.sessionId, user, { text: 'I spend 20 min every day copying the open orders report into a spreadsheet' })
    await agent.handle(s.sessionId, user, { text: 'just me' })
    await agent.handle(s.sessionId, user, { action: 'change', field: 'timeEach' })
    await agent.handle(s.sessionId, user, { text: 'start over' })
    await agent.handle(s.sessionId, user, { text: 'I copy vendor tracking numbers into PO notes' })
    const r = await agent.handle(s.sessionId, user, { text: '5 min' })
    expect(r.state).toBe('asking')
    expect(r.pendingField).toBe('frequency')
  })

  test('help while editing puts the edit prompt back', async () => {
    const { agent } = setup()
    const s = await agent.start(user)
    await agent.handle(s.sessionId, user, { text: 'I spend 20 min every day copying the open orders report into a spreadsheet' })
    await agent.handle(s.sessionId, user, { text: 'just me' })
    await agent.handle(s.sessionId, user, { action: 'edit' })
    const r = await agent.handle(s.sessionId, user, { text: 'help' })
    expect(r.state).toBe('editing')
    expect(r.messages[1].card.type).toBe('edit')
  })

  test('transcripts are capped', async () => {
    const { agent, filed } = setup()
    const s = await agent.start(user)
    await agent.handle(s.sessionId, user, { text: 'I spend 20 min every day copying the open orders report into a spreadsheet' })
    for (let i = 0; i < 50; i++) await agent.handle(s.sessionId, user, { text: 'help' })
    await agent.handle(s.sessionId, user, { text: 'skip' })
    await agent.handle(s.sessionId, user, { text: 'yes' })
    expect(filed[0].transcript.length).toBeLessThanOrEqual(60)
  })

  test('each person keeps at most 5 open conversations', async () => {
    const { agent } = setup()
    for (let i = 0; i < 8; i++) await agent.start(user)
    expect(agent.sessionCount()).toBe(5)
  })
})
