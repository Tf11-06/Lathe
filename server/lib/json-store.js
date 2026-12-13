import fs from 'fs'
import path from 'path'
import { defaultWorkspace, blankWorkspace } from './workspace.js'

export const SCHEMA_VERSION = 3

export const emptyState = () => ({
  schemaVersion: SCHEMA_VERSION,
  nextTicketId: 1001,
  nextCommentId: 1,
  nextEventId: 1,
  nextNotificationId: 1,
  nextAuditId: 1,
  tickets: [],
  notifications: [],
  idempotency: {},
  audit: [],
  people: [],
  workspace: defaultWorkspace()
})

export const isValidState = state => Boolean(state) &&
  state.schemaVersion === SCHEMA_VERSION &&
  Array.isArray(state.tickets) &&
  Array.isArray(state.notifications) &&
  Array.isArray(state.audit) &&
  Array.isArray(state.people) &&
  typeof state.idempotency === 'object' &&
  Boolean(state.workspace) && Array.isArray(state.workspace.departments) && Array.isArray(state.workspace.team) &&
  Number.isInteger(state.nextTicketId)

const readJson = file => {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  let parsed = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch (err) {
    parsed = null
  }
  return isValidState(migrate(parsed)) ? parsed : null
}

// Upgrades an older data file in place. Each step is additive, so a file
// written by an older version keeps every idea, reply and setting.
//   1 → 2: audit log, build effort in triage, assistant brief per idea.
//   2 → 3: single sign-on people, team emails, holidays, followers,
//          merged duplicates, measured hours.
function migrate (state) {
  if (state && state.schemaVersion === 1 && Array.isArray(state.tickets)) {
    // The first files had no workspace record at all.
    state.workspace = state.workspace || blankWorkspace()
    state.audit = []
    state.nextAuditId = 1
    state.tickets.forEach(t => {
      t.triage = { effort: null, ...t.triage }
      t.ai = t.ai || null
    })
    state.schemaVersion = 2
  }
  if (state && state.schemaVersion === 2 && Array.isArray(state.tickets) && state.workspace) {
    state.people = []
    state.workspace.holidays = state.workspace.holidays || []
    ;(state.workspace.team || []).forEach(m => { m.email = m.email || '' })
    state.tickets.forEach(t => {
      t.followers = t.followers || []
      t.duplicateOf = t.duplicateOf || null
      t.measuredHours = t.measuredHours ?? null
    })
    state.schemaVersion = 3
  }
  return state
}

// Windows antivirus and indexers briefly lock files, so rename can fail with
// EPERM/EBUSY. Retry a few times before giving up.
const RETRYABLE = new Set(['EPERM', 'EBUSY', 'EACCES'])
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

const withRetry = (fn, attempts = 4) => {
  for (let i = 1; i <= attempts; i++) {
    try {
      return fn()
    } catch (err) {
      if (!RETRYABLE.has(err.code) || i === attempts) throw err
      pause(25 * i)
    }
  }
}

// Write to a temp file, fsync, keep the previous good copy as .bak, then
// rename over the live file. A crash mid-write leaves either the old file or
// the .bak, never a half-written live file.
const writeDurably = (file, state) => {
  const tmp = `${file}.tmp`
  const fd = withRetry(() => fs.openSync(tmp, 'w'))
  try {
    fs.writeSync(fd, JSON.stringify(state, null, 2))
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  if (fs.existsSync(file)) withRetry(() => fs.copyFileSync(file, `${file}.bak`))
  withRetry(() => fs.renameSync(tmp, file))
}

const corruptError = file => {
  const err = new Error(`${file} is not valid data and there is no usable backup. Run "npm run reset" to start from demo data (this discards local changes).`)
  err.code = 'DATA_CORRUPT'
  return err
}

// Single-process JSON store. Every write goes through one promise chain so two
// requests can never read the same snapshot and overwrite each other, and ids
// are allocated inside that chain. Swap for a database adapter by keeping the
// same load/read/mutate surface.
//
// makeSeed() returns a fresh starting state. It is only used when there is no
// data file yet, or on an explicit reset. If a data file exists but it and its
// backup are both unreadable, load() refuses to start rather than reseeding
// over someone's data.
export const createJsonStore = ({ file, makeSeed = emptyState, logger }) => {
  let state = null
  let queue = Promise.resolve()

  const load = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const exists = fs.existsSync(file)
    const live = readJson(file)
    const backup = live ? null : readJson(`${file}.bak`)
    if (exists && !live && !backup) throw corruptError(file)
    // Move the corrupt file aside first so writeDurably never copies it over
    // the good backup.
    if (exists && !live) {
      const aside = `${file}.corrupt-${Date.now()}`
      fs.renameSync(file, aside)
      logger.warn('data file invalid, recovered from backup', { file, movedTo: aside })
    }
    state = live || backup || makeSeed()
    if (!live) writeDurably(file, state)
    return state
  }

  const read = () => state

  // fn gets the live state and may change it; its return value resolves the
  // promise. If fn throws, nothing is written and the state is rolled back.
  const mutate = fn => {
    const run = queue.then(() => {
      const before = JSON.stringify(state)
      try {
        const result = fn(state)
        // Mutators must be synchronous: an await inside would let the write
        // happen before the change is finished.
        if (result && typeof result.then === 'function') throw new Error('store.mutate() needs a synchronous function')
        writeDurably(file, state)
        return result
      } catch (err) {
        state = JSON.parse(before)
        throw err
      }
    })
    queue = run.catch(() => null)
    return run
  }

  const reset = () => mutate(current => {
    const seed = makeSeed()
    Object.keys(current).forEach(key => { delete current[key] })
    Object.assign(current, seed)
    return true
  })

  return { load, read, mutate, reset }
}
