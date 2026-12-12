// Pure config builder. server/index.js loads .env (Node's built-in loader)
// before calling this; tests call it with a hand-made env so a developer's
// .env never leaks into them. A secrets manager plugs in here.
import path from 'path'

export const ROOT = path.resolve(import.meta.dirname, '..')

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1'])
const DEFAULT_SECRET = 'dev-only-not-secret'

export const loadConfig = (env = {}) => ({
  root: ROOT,
  nodeEnv: env.NODE_ENV || 'development',
  host: env.HOST || '127.0.0.1',
  port: Number.isInteger(Number(env.PORT)) && env.PORT !== undefined && env.PORT !== '' ? Number(env.PORT) : 3210,
  logLevel: env.LOG_LEVEL || 'info',
  dataFile: path.resolve(ROOT, env.DATA_FILE || 'data/lathe.json'),
  sessionSecret: env.SESSION_SECRET || DEFAULT_SECRET,
  businessTz: env.BUSINESS_TZ || 'America/New_York',
  llm: {
    provider: env.LLM_PROVIDER || 'mock',
    baseUrl: env.OPENAI_BASE_URL || '',
    apiKey: env.OPENAI_API_KEY || '',
    model: env.OPENAI_MODEL || '',
    authHeader: env.OPENAI_AUTH_HEADER === 'api-key' ? 'api-key' : 'bearer',
    anthropicApiKey: env.ANTHROPIC_API_KEY || '',
    anthropicModel: env.ANTHROPIC_MODEL || 'claude-opus-5-5',
    timeoutMs: Number(env.LLM_TIMEOUT_MS || env.OPENAI_TIMEOUT_MS) || 20000
  },
  // Set when a TLS-terminating reverse proxy sits in front (1, or a subnet).
  trustProxy: env.TRUST_PROXY || '',
  // Requests per minute, per signed-in account (or per address when signed out).
  rateLimit: { perMinute: Number(env.RATE_LIMIT_PER_MINUTE) || 240, loginPerMinute: Number(env.RATE_LIMIT_LOGIN_PER_MINUTE) || 30 },
  // Origins allowed to frame the app. Teams hosts are listed by default so a
  // Teams tab is a config change, not a code change.
  allowedHosts: (env.ALLOWED_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean),
  frameAncestors: env.FRAME_ANCESTORS || "'self' https://teams.microsoft.com https://*.teams.microsoft.com https://*.cloud.microsoft"
})

export const isLoopback = host => LOOPBACK.has(host)

// Returns a list of reasons the server must not start. Empty means fine.
export const startupProblems = (config, missingVars = []) => {
  const problems = []
  if (config.nodeEnv === 'production') problems.push('Mock sign-in is not allowed with NODE_ENV=production. Configure an SSO adapter first (docs/DEPLOYING.md).')
  if (!isLoopback(config.host) && config.sessionSecret === DEFAULT_SECRET) problems.push(`HOST=${config.host} exposes the demo beyond this machine. Set SESSION_SECRET in .env first.`)
  if (!['mock', 'openai', 'anthropic'].includes(config.llm.provider)) problems.push(`LLM_PROVIDER=${config.llm.provider} is not supported. Use mock, anthropic or openai.`)
  if (missingVars.length) problems.push(`LLM_PROVIDER=${config.llm.provider} needs: ${missingVars.join(', ')}. Add them to .env or set LLM_PROVIDER=mock.`)
  return problems
}
