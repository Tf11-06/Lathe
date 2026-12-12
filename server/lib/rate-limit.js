// Small fixed-window rate limiter, in memory. One process, one map: enough to
// stop a runaway script or a login-guessing loop. Behind several instances,
// put the limit in the proxy or swap this for a shared store.
export const createRateLimiter = ({ windowMs = 60000, clock = () => Date.now() } = {}) => {
  const hits = new Map()
  let lastSweep = clock()

  const sweep = now => {
    if (now - lastSweep > windowMs) {
      hits.forEach((entry, key) => { if (now - entry.start >= windowMs) hits.delete(key) })
      lastSweep = now
    }
  }

  // Returns { ok, retryAfterS }.
  const take = (key, max) => {
    const now = clock()
    sweep(now)
    let entry = hits.get(key)
    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 }
      hits.set(key, entry)
    }
    entry.count += 1
    return { ok: entry.count <= max, retryAfterS: Math.max(1, Math.ceil((entry.start + windowMs - now) / 1000)) }
  }

  return { take, reset: () => hits.clear() }
}
