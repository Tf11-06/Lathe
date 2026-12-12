// Structured JSON lines to stdout, one child logger per request carrying a
// request id. Swap the body of write() to ship logs elsewhere.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 }

export const createLogger = ({ level = 'info', base = {}, sink = line => process.stdout.write(`${line}\n`) } = {}) => {
  const threshold = LEVELS[level] || LEVELS.info

  const write = (lvl, msg, fields = {}) => {
    if (LEVELS[lvl] >= threshold) sink(JSON.stringify({ t: new Date().toISOString(), lvl, msg, ...base, ...fields }))
  }

  return {
    debug: (msg, fields) => write('debug', msg, fields),
    info: (msg, fields) => write('info', msg, fields),
    warn: (msg, fields) => write('warn', msg, fields),
    error: (msg, fields) => write('error', msg, fields),
    child: extra => createLogger({ level, base: { ...base, ...extra }, sink })
  }
}
