// npm run seed   → create data/lathe.json from demo data if it doesn't exist
// npm run reset  → throw away local changes and start from demo data again
import fs from 'fs'
import path from 'path'
import { loadConfig, ROOT } from '../server/config.js'
import { buildSeedState } from '../server/lib/seed.js'

const ENV_FILE = path.join(ROOT, '.env')
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const config = loadConfig(process.env)
const force = process.argv.includes('--force')
const exists = fs.existsSync(config.dataFile)

if (exists && !force) {
  process.stdout.write(`${path.relative(ROOT, config.dataFile)} already exists. Use "npm run reset" to replace it with demo data.\n`)
} else {
  const state = buildSeedState({ now: Date.now(), tz: config.businessTz })
  fs.mkdirSync(path.dirname(config.dataFile), { recursive: true })
  fs.writeFileSync(config.dataFile, JSON.stringify(state, null, 2))
  ;['.bak', '.tmp'].forEach(ext => fs.rmSync(`${config.dataFile}${ext}`, { force: true }))
  process.stdout.write(`Wrote ${state.tickets.length} demo ideas to ${path.relative(ROOT, config.dataFile)}. If the server is running, restart it (npm run dev restarts on code changes only).\n`)
}
