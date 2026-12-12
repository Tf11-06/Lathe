// Picks the LLM provider and guards it. Whatever the provider returns is
// checked against the catalog ids and length limits; anything invalid or
// failed falls back to the deterministic assistant for that turn, with one
// warning log. Callers always get usable data, and are told which source
// produced it (`source`) so the UI can label it honestly.
import { TIME_OPTIONS, FREQUENCY_OPTIONS, OTHERS_OPTIONS, isValidId } from '../../../shared/catalog.js'
import { cleanBrief, cleanReply, cleanAnswer } from '../../lib/assist.js'
import { createMockLlm } from './mock.js'
import { createOpenAiLlm } from './openai.js'
import { createAnthropicLlm } from './anthropic.js'

const REQUIRED_VARS = {
  openai: [['baseUrl', 'OPENAI_BASE_URL'], ['apiKey', 'OPENAI_API_KEY'], ['model', 'OPENAI_MODEL']],
  anthropic: [['anthropicApiKey', 'ANTHROPIC_API_KEY']]
}

export const LLM_PROVIDERS = ['mock', 'openai', 'anthropic']

export const missingLlmVars = llmConfig => (REQUIRED_VARS[llmConfig.provider] || [])
  .filter(([key]) => !llmConfig[key])
  .map(([, name]) => name)

const cleanId = (list, value) => isValidId(list, value) ? value : null

const cleanSizing = data => ({
  timeEach: cleanId(TIME_OPTIONS, data?.timeEach),
  frequency: cleanId(FREQUENCY_OPTIONS, data?.frequency),
  others: cleanId(OTHERS_OPTIONS, data?.others)
})

const cleanTitle = title => {
  const t = typeof title === 'string' ? title.replace(/[\r\n]+/g, ' ').trim().slice(0, 80) : ''
  return t || null
}

export const createLlm = ({ llmConfig, logger }) => {
  const mock = createMockLlm()
  let primary = mock
  if (llmConfig.provider === 'openai') primary = createOpenAiLlm({ ...llmConfig, logger })
  else if (llmConfig.provider === 'anthropic') primary = createAnthropicLlm({ ...llmConfig, logger })

  const extractSizing = async text => {
    const result = await primary.extractSizing(text)
    const fallback = !result.ok && primary !== mock
    if (fallback) logger.warn('adapter.fallback', { adapter: 'llm', op: 'extractSizing' })
    const data = fallback ? (await mock.extractSizing(text)).data : result.data
    return cleanSizing(data)
  }

  const summarize = async text => {
    const result = await primary.summarize(text)
    const title = result.ok ? cleanTitle(result.data?.title) : null
    if (!title && primary !== mock) logger.warn('adapter.fallback', { adapter: 'llm', op: 'summarize' })
    return title || (await mock.summarize(text)).data.title
  }

  // Runs `op` on the provider, cleans it, and falls back to the mock when the
  // cleaned result is empty. Returns { ...data, source }.
  const guarded = async (op, clean, args) => {
    const result = await primary[op](...args)
    let data = result.ok ? clean(result.data) : null
    let source = primary.name
    if (!data) {
      if (primary !== mock) logger.warn('adapter.fallback', { adapter: 'llm', op })
      data = clean((await mock[op](...args)).data)
      source = mock.name
    }
    return { ...data, source }
  }

  let model = null
  if (llmConfig.provider === 'anthropic') model = llmConfig.anthropicModel
  else if (llmConfig.provider === 'openai') model = llmConfig.model

  return {
    name: primary.name,
    model,
    extractSizing,
    summarize,
    triageBrief: idea => guarded('triageBrief', cleanBrief, [idea]),
    draftReply: (idea, kind, ctx) => guarded('draftReply', cleanReply, [idea, kind, ctx]),
    answer: (question, backlog) => guarded('answer', data => cleanAnswer(data, new Set(backlog.ideas.map(i => i.id))), [question, backlog])
  }
}
