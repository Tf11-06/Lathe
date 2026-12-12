import fs from 'fs'
import os from 'os'
import path from 'path'
import { createJsonStore, emptyState } from '../server/lib/json-store.js'

const quietLogger = { info: () => {}, warn: () => {}, error: () => {} }

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bw-store-'))

const makeStore = (dir, makeSeed) => createJsonStore({
  file: path.join(dir, 'state.json'),
  makeSeed,
  logger: quietLogger
})

describe('json-store', () => {
  test('uses the seed when no data file exists, and writes it', () => {
    const dir = tempDir()
    const store = makeStore(dir, () => ({ ...emptyState(), nextTicketId: 2000 }))
    expect(store.load().nextTicketId).toBe(2000)
    expect(fs.existsSync(path.join(dir, 'state.json'))).toBe(true)
  })

  test('concurrent mutations never allocate the same id', async () => {
    const store = makeStore(tempDir())
    store.load()
    const ids = await Promise.all(Array.from({ length: 25 }, () => store.mutate(state => {
      const id = state.nextTicketId
      state.nextTicketId += 1
      state.tickets.push({ id })
      return id
    })))
    expect(new Set(ids).size).toBe(25)
    expect(store.read().tickets).toHaveLength(25)
  })

  test('a throwing mutation rolls back and does not block the queue', async () => {
    const store = makeStore(tempDir())
    store.load()
    await expect(store.mutate(state => {
      state.tickets.push({ id: 'half' })
      throw new Error('boom')
    })).rejects.toThrow('boom')
    expect(store.read().tickets).toHaveLength(0)
    await store.mutate(state => { state.tickets.push({ id: 1 }) })
    expect(store.read().tickets).toHaveLength(1)
  })

  test('recovers from a corrupt data file using the backup', async () => {
    const dir = tempDir()
    const store = makeStore(dir)
    store.load()
    await store.mutate(state => { state.tickets.push({ id: 1 }) })
    await store.mutate(state => { state.tickets.push({ id: 2 }) })
    fs.writeFileSync(path.join(dir, 'state.json'), '{ not json')
    const again = makeStore(dir)
    expect(again.load().tickets.map(t => t.id)).toEqual([1])
  })

  test('refuses to start when live data and backup are both corrupt', () => {
    const dir = tempDir()
    fs.writeFileSync(path.join(dir, 'state.json'), '{ nope')
    expect(() => makeStore(dir).load()).toThrow(/npm run reset/)
  })

  test('reset restores the seed', async () => {
    const store = makeStore(tempDir())
    store.load()
    await store.mutate(state => { state.tickets.push({ id: 1 }) })
    await store.reset()
    expect(store.read().tickets).toHaveLength(0)
  })
})

describe('json-store recovery details', () => {
  test('recovering from backup keeps the good backup and sets the corrupt file aside', async () => {
    const dir = tempDir()
    const store = makeStore(dir)
    store.load()
    await store.mutate(state => { state.tickets.push({ id: 1 }) })
    await store.mutate(state => { state.tickets.push({ id: 2 }) })
    fs.writeFileSync(path.join(dir, 'state.json'), '{ not json')
    makeStore(dir).load()
    const bak = JSON.parse(fs.readFileSync(path.join(dir, 'state.json.bak'), 'utf8'))
    expect(bak.tickets.map(t => t.id)).toEqual([1])
    expect(fs.readdirSync(dir).some(name => name.includes('.corrupt-'))).toBe(true)
  })

  test('rejects async mutators', async () => {
    const store = makeStore(tempDir())
    store.load()
    await expect(store.mutate(async () => 1)).rejects.toThrow(/synchronous/)
  })
})
