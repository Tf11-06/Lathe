import express from 'express'
import { appError } from '../lib/errors.js'

const MAX_INPUT = 2000

export const intakeRoutes = ({ intake }) => {
  const router = express.Router()

  // Starts a conversation. seedText lets a chat integration open the flow
  // with a message the person forwarded ("Send to Lathe").
  router.post('/start', async (req, res) => {
    const body = req.body ?? {}
    const seedText = typeof body.seedText === 'string' ? body.seedText.slice(0, MAX_INPUT) : ''
    res.json(await intake.start(req.user, seedText))
  })

  // One turn: { text } | { choice: { field, value } } | { action, field?, idempotencyKey? }
  router.post('/:sessionId/message', async (req, res) => {
    const body = req.body ?? {}
    const input = {}
    if (typeof body.text === 'string') input.text = body.text.slice(0, MAX_INPUT)
    if (body.choice && typeof body.choice === 'object') input.choice = { field: String(body.choice.field || ''), value: body.choice.value ?? null }
    if (typeof body.action === 'string') {
      input.action = body.action
      input.field = typeof body.field === 'string' ? body.field : undefined
      input.idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.slice(0, 80) : ''
    }
    const result = await intake.handle(req.params.sessionId, req.user, input)
    if (!result) throw appError('SESSION_LOST', 410)
    res.json(result)
  })

  return router
}
