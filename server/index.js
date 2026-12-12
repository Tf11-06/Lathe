// Entry point: npm start / npm run dev.
// .env is loaded first, before any module reads config.
import fs from 'fs'
import path from 'path'

const ROOT = path.resolve(import.meta.dirname, '..')
const ENV_FILE = path.join(ROOT, '.env')
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const { buildServer } = await import('./bootstrap.js')
const { isLoopback } = await import('./config.js')

const fail = lines => {
  process.stderr.write(`\nLathe did not start:\n${lines.map(l => `  - ${l}`).join('\n')}\n\n`)
  process.exit(1)
}

let server = null
try {
  server = buildServer()
} catch (err) {
  fail([err.code === 'DATA_CORRUPT' ? err.message : `Startup error: ${err.message}`])
}

const { app, config, logger, problems, store, version, llm } = server
if (problems.length) fail(problems)

const listener = app.listen(config.port, config.host, () => {
  const url = `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`
  const banner = [
    '',
    `  Lathe v${version}  (demo workspace: ${store.read().workspace.companyName})`,
    `  Open ${url}`,
    `  AI: ${llm.name}   Store: ${path.relative(config.root, config.dataFile)} (${store.read().tickets.length} ideas)   Auth: mock sign-in`,
    '  The demo company, its people and ideas are fictional. No external service is called unless you configure an adapter.',
    ''
  ]
  if (!isLoopback(config.host)) banner.push(`  WARNING: HOST=${config.host} exposes mock sign-in beyond this machine. Anyone who can reach it can sign in as anyone.`, '')
  process.stdout.write(`${banner.join('\n')}\n`)
  logger.info('server.started', { port: config.port, host: config.host, llm: llm.name })
})

// Finish in-flight requests and the last store write before exiting, so a
// deploy or Ctrl+C never cuts a write in half.
let stopping = false
const shutdown = signal => {
  if (stopping) return
  stopping = true
  logger.info('server.stopping', { signal })
  listener.close(() => store.mutate(() => null).catch(() => null).then(() => process.exit(0)))
  setTimeout(() => process.exit(1), 8000).unref()
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

listener.on('error', err => {
  if (err.code === 'EADDRINUSE') fail([`Port ${config.port} is busy. Set PORT in .env, or stop the other process.`])
  else fail([`Server error: ${err.message}`])
})
