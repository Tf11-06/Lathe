// OpenAI-compatible chat-completions provider (OpenAI, Azure OpenAI, or any
// compatible gateway). OFF by default: it only loads when LLM_PROVIDER=openai.
// Prompts and schemas are shared with the other providers (prompted.js).
import { createPromptedLlm } from './prompted.js'

const RETRY_STATUS = new Set([429, 500, 502, 503, 504])

export const createOpenAiLlm = ({ baseUrl, apiKey, model, authHeader, timeoutMs, logger }) => {
  const headers = authHeader === 'api-key'
    ? { 'content-type': 'application/json', 'api-key': apiKey }
    : { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` }

  const callOnce = async (system, user) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
        })
      })
      const body = res.ok ? await res.json() : null
      const content = body?.choices?.[0]?.message?.content || ''
      return { status: res.status, content }
    } finally {
      clearTimeout(timer)
    }
  }

  // Returns parsed JSON or null. One retry on 429/5xx. Never throws, never logs
  // the key or the user's text.
  const askJson = async (system, user) => {
    let parsed = null
    try {
      let result = await callOnce(system, user)
      if (RETRY_STATUS.has(result.status)) result = await callOnce(system, user)
      parsed = result.content ? JSON.parse(result.content) : null
      if (!parsed) logger.warn('llm.bad_response', { provider: 'openai', status: result.status })
    } catch (err) {
      logger.warn('llm.call_failed', { provider: 'openai', reason: err.name === 'AbortError' ? 'timeout' : err.message })
      parsed = null
    }
    return parsed
  }

  return createPromptedLlm({ name: 'openai', askJson })
}
