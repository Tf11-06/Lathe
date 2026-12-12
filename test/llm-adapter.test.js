// The OpenAI provider is exercised with a fake fetch only. It is never
// pointed at a real endpoint.
import { createLlm, missingLlmVars } from '../server/adapters/llm/index.js'

const logs = []
const logger = { info: () => {}, error: () => {}, debug: () => {}, warn: (msg, fields) => logs.push({ msg, fields }) }
const llmConfig = { provider: 'openai', baseUrl: 'https://fake.invalid/v1', apiKey: 'sk-test-not-real', model: 'fake-model', authHeader: 'api-key', timeoutMs: 50 }

const realFetch = globalThis.fetch
let calls = []

const fakeFetch = responder => {
  calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return responder(calls.length, init)
  }
}

const reply = (status, content) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => ({ choices: [{ message: { content } }] })
})

afterEach(() => {
  globalThis.fetch = realFetch
  logs.length = 0
})

describe('LLM adapter', () => {
  test('mock provider needs no config', async () => {
    const llm = createLlm({ llmConfig: { provider: 'mock' }, logger })
    expect(llm.name).toBe('mock')
    expect(await llm.extractSizing('I spend 20 min every day on this')).toEqual({ timeEach: '15-30', frequency: 'daily', others: null })
  })

  test('reports missing variables for the openai provider', () => {
    expect(missingLlmVars({ provider: 'openai', baseUrl: '', apiKey: '', model: '' })).toEqual(['OPENAI_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_MODEL'])
    expect(missingLlmVars({ provider: 'mock' })).toEqual([])
  })

  test('uses valid provider output and sends the Azure api-key header', async () => {
    fakeFetch(() => reply(200, JSON.stringify({ timeEach: '30-60', frequency: 'weekly', others: 'couple' })))
    const llm = createLlm({ llmConfig, logger })
    expect(await llm.extractSizing('anything')).toEqual({ timeEach: '30-60', frequency: 'weekly', others: 'couple' })
    expect(calls[0].url).toBe('https://fake.invalid/v1/chat/completions')
    expect(calls[0].init.headers['api-key']).toBe('sk-test-not-real')
  })

  test('discards ids that are not in the catalog', async () => {
    fakeFetch(() => reply(200, JSON.stringify({ timeEach: 'forever', frequency: 'daily', others: 'everyone!' })))
    const llm = createLlm({ llmConfig, logger })
    expect(await llm.extractSizing('x')).toEqual({ timeEach: null, frequency: 'daily', others: null })
  })

  test('retries once on 429, then falls back to the mock', async () => {
    fakeFetch(() => reply(429, ''))
    const llm = createLlm({ llmConfig, logger })
    const sizing = await llm.extractSizing('I spend 20 min every day on this')
    expect(calls).toHaveLength(2)
    expect(sizing).toEqual({ timeEach: '15-30', frequency: 'daily', others: null })
    expect(logs.some(l => l.msg === 'adapter.fallback')).toBe(true)
  })

  test('a timeout falls back to the mock and never logs the key', async () => {
    fakeFetch((n, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }))
    const llm = createLlm({ llmConfig, logger })
    const title = await llm.summarize('automate: I re-key PO numbers from vendor emails into the ERP every day')
    expect(title).toBe('Re-key PO numbers from vendor emails into the ERP')
    expect(JSON.stringify(logs)).not.toContain('sk-test-not-real')
    expect(logs.some(l => l.fields?.reason === 'timeout')).toBe(true)
  })

  test('non-JSON content falls back', async () => {
    fakeFetch(() => reply(200, 'sure! here you go'))
    const llm = createLlm({ llmConfig, logger })
    expect(await llm.summarize('Every Friday I build the vendor scorecard by hand')).toBe('Build the vendor scorecard')
  })

  test('titles are trimmed to 80 characters and one line', async () => {
    fakeFetch(() => reply(200, JSON.stringify({ title: `Line one\n${'x'.repeat(200)}` })))
    const llm = createLlm({ llmConfig, logger })
    const title = await llm.summarize('whatever')
    expect(title.length).toBeLessThanOrEqual(80)
    expect(title).not.toMatch(/\n/)
  })
})
