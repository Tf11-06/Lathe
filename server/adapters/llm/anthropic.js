// Claude provider, through the official Anthropic SDK. OFF by default: it
// only loads when LLM_PROVIDER=anthropic. Every operation is one Messages
// call with a JSON-schema output format, so answers arrive as valid JSON.
//
// Never throws past this file and never logs the key or the employee's text.
// A refusal, a truncated answer or any API error returns null, and
// adapters/llm/index.js falls back to the deterministic assistant for that
// turn.
import Anthropic from '@anthropic-ai/sdk'
import { createPromptedLlm } from './prompted.js'

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5'

const failureReason = err => {
  let reason = err?.message || 'unknown'
  if (err instanceof Anthropic.AuthenticationError) reason = 'authentication'
  else if (err instanceof Anthropic.RateLimitError) reason = 'rate_limited'
  else if (err instanceof Anthropic.APIConnectionError) reason = 'connection'
  else if (err instanceof Anthropic.APIError) reason = `status_${err.status}`
  return reason
}

export const createAnthropicLlm = ({ anthropicApiKey, anthropicModel, timeoutMs, logger, client = null }) => {
  // The SDK retries 408/409/429/5xx itself; one retry keeps a chat turn snappy.
  const sdk = client || new Anthropic({ apiKey: anthropicApiKey, timeout: timeoutMs, maxRetries: 1 })
  const model = anthropicModel || DEFAULT_ANTHROPIC_MODEL

  const askJson = async (system, user, schema) => {
    let parsed = null
    try {
      const response = await sdk.messages.create({
        model,
        max_tokens: 2000,
        system,
        messages: [{ role: 'user', content: user }],
        // These are short extraction and drafting calls; low effort keeps
        // them fast. Thinking stays adaptive (the model default).
        output_config: { effort: 'low', format: { type: 'json_schema', schema } }
      })
      const text = response.content.filter(block => block.type === 'text').map(block => block.text).join('')
      if (response.stop_reason === 'end_turn' && text) parsed = JSON.parse(text)
      else logger.warn('llm.bad_response', { provider: 'anthropic', stopReason: response.stop_reason })
    } catch (err) {
      logger.warn('llm.call_failed', { provider: 'anthropic', reason: failureReason(err) })
      parsed = null
    }
    return parsed
  }

  return createPromptedLlm({ name: 'anthropic', askJson })
}
