// Deterministic assistant. No network, same answers every time.
import { extractSizing, makeTitle } from '../../lib/sizing-parser.js'
import { heuristicBrief, heuristicReply, heuristicAnswer } from '../../lib/assist.js'

export const createMockLlm = () => ({
  name: 'mock',
  extractSizing: async text => ({ ok: true, data: extractSizing(text) }),
  summarize: async text => ({ ok: true, data: { title: makeTitle(text) } }),
  triageBrief: async idea => ({ ok: true, data: heuristicBrief(idea) }),
  draftReply: async (idea, kind, ctx) => ({ ok: true, data: heuristicReply(idea, kind, ctx) }),
  answer: async (question, backlog) => ({ ok: true, data: heuristicAnswer(question, backlog) })
})
