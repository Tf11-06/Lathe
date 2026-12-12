// Wires config + adapters + store into an app. Shared by server/index.js,
// scripts/smoke.js and the API tests, so all three run the same wiring.
import fs from 'fs'
import path from 'path'
import { loadConfig, startupProblems, ROOT } from './config.js'
import { createLogger } from './lib/logger.js'
import { createJsonStore } from './lib/json-store.js'
import { buildSeedState } from './lib/seed.js'
import { createWorkspaceDirectory } from './adapters/directory/mock.js'
import { createMockAuth } from './adapters/auth/mock.js'
import { createLlm, missingLlmVars } from './adapters/llm/index.js'
import { createApp } from './app.js'

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

export const buildServer = ({ env = process.env, overrides = {}, clock = () => Date.now(), logSink } = {}) => {
  const config = { ...loadConfig(env), ...overrides }
  const logger = createLogger({ level: config.logLevel, base: { app: 'lathe' }, sink: logSink })
  const problems = startupProblems(config, missingLlmVars(config.llm))
  const store = createJsonStore({
    file: config.dataFile,
    makeSeed: () => buildSeedState({ now: clock(), tz: config.businessTz }),
    logger
  })
  const directory = createWorkspaceDirectory({ getWorkspace: () => store.read().workspace })
  const llm = createLlm({ llmConfig: config.llm, logger })
  const auth = createMockAuth({ secret: config.sessionSecret, directory, allowTestHeader: config.nodeEnv === 'test' })
  const app = problems.length ? null : createApp({ config, store, directory, llm, auth, logger, clock, version: pkg.version })
  if (!problems.length) store.load()
  return { app, config, store, logger, problems, version: pkg.version, llm, auth, directory }
}
