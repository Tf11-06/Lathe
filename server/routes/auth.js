import express from 'express'
import { invalid } from '../lib/errors.js'
import { publicWorkspace } from '../lib/workspace.js'

const publicPerson = p => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  firstName: p.firstName,
  initials: p.initials,
  department: p.department,
  title: p.title,
  team: p.roles.includes('team'),
  admin: p.roles.includes('admin')
})

export const authRoutes = ({ directory, auth, llm, store }) => {
  const router = express.Router()

  // The demo sign-in picker: active departments and team members.
  router.get('/people', (req, res) => {
    res.json({ people: directory.list().map(publicPerson) })
  })

  router.post('/login', (req, res) => {
    const body = req.body ?? {}
    const found = typeof body.userId === 'string' ? directory.get(body.userId) : null
    const person = found && !found.archived ? found : null
    if (!person) throw invalid('Pick someone from the list.')
    res.set('set-cookie', auth.loginCookie(person.id))
    res.json({ user: publicPerson(person) })
  })

  router.post('/logout', (req, res) => {
    res.set('set-cookie', auth.logoutCookie())
    res.json({ ok: true })
  })

  router.get('/me', (req, res) => {
    res.json({ user: req.user ? publicPerson(req.user) : null, workspace: publicWorkspace(store.read().workspace), ai: llm.name, aiModel: llm.model || null, auth: auth.name })
  })

  return router
}
