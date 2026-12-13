// Wires config + adapters + store into an app. Shared by server/index.js,
// scripts/smoke.js and the API tests, so all three run the same wiring.
import fs from 'fs'
import path from 'path'
import { loadConfig, startupProblems, ROOT } from './config.js'
import { createLogger } from './lib/logger.js'
import { createJsonStore, emptyState } from './lib/json-store.js'
import { blankWorkspace } from './lib/workspace.js'
import { buildSeedState } from './lib/seed.js'
import { createWorkspaceDirectory } from './adapters/directory/workspace.js'
import { createSessionAuth } from './adapters/auth/session.js'
import { createOidcClient } from './adapters/auth/oidc.js'
import { createLlm, missingLlmVars } from './adapters/llm/index.js'
import { createApp } from './app.js'

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

export const buildServer = ({ env = process.env, overrides = {}, clock = () => Date.now(), logSink } = {}) => {
  const config = { ...loadConfig(env), ...overrides }
  const logger = createLogger({ level: config.logLevel, base: { app: 'lathe' }, sink: logSink })
  const problems = startupProblems(config, missingLlmVars(config.llm))
  const store = createJsonStore({
    file: config.dataFile,
    // Demo data, or the blank workspace a real install starts from.
    makeSeed: () => config.demoData ? buildSeedState({ now: clock(), tz: config.businessTz }) : { ...emptyState(), workspace: blankWorkspace() },
    logger
  })
  const directory = createWorkspaceDirectory({ getWorkspace: () => store.read().workspace, getPeople: () => store.read().people })
  const llm = createLlm({ llmConfig: config.llm, logger })
  const auth = createSessionAuth({
    secret: config.sessionSecret,
    directory,
    provider: config.auth.provider,
    secure: config.publicUrl.startsWith('https://'),
    allowTestHeader: config.nodeEnv === 'test'
  })
  const oidc = config.auth.provider === 'oidc' && !problems.length
    ? createOidcClient({ ...config.auth.oidc, logger, clock, fetchImpl: overrides.fetchImpl })
    : null
  const app = problems.length ? null : createApp({ config, store, directory, llm, auth, oidc, logger, clock, version: pkg.version })
  if (!problems.length) store.load()
  return { app, config, store, logger, problems, version: pkg.version, llm, auth, oidc, directory }
}
