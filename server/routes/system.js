import express from 'express'

export const systemRoutes = ({ store, llm, auth, directory, intake, version }) => {
  const router = express.Router()

  // Signed out: just "up" and the version. Signed in: counts and adapters.
  router.get('/health', (req, res) => {
    const state = store.read()
    const details = req.user?.roles?.includes('team')
      ? {
          schemaVersion: state.schemaVersion,
          tickets: state.tickets.length,
          intakeSessions: intake.sessionCount(),
          adapters: { llm: llm.name, auth: auth.name, directory: directory.name, store: 'json-file', notifier: 'in-app' }
        }
      : {}
    res.json({ ok: true, version, ...details })
  })

  // Readiness for a load balancer: the store is loaded and answering.
  router.get('/ready', (req, res) => {
    const ready = Boolean(store.read())
    res.status(ready ? 200 : 503).json({ ready })
  })

  return router
}
