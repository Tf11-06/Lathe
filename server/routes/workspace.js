// Workspace settings. Anyone (even signed out, for the sign-in screen) gets
// the public brand fields; only admins read the full record, change it, or
// read the audit log.
import express from 'express'
import { applyWorkspacePatch, publicWorkspace, adminWorkspace } from '../lib/workspace.js'
import { audit } from '../lib/ideas.js'
import { toAuditView } from '../lib/views.js'
import { appError } from '../lib/errors.js'
import { isAdmin } from '../adapters/directory/workspace.js'
import { updatePerson, toPersonView } from '../lib/people.js'

const EDITABLE = ['companyName', 'teamName', 'assistantName', 'replyTargetDays', 'holidays', 'departments', 'team']
const FIELD_LABELS = { companyName: 'company name', teamName: 'team name', assistantName: 'assistant name', replyTargetDays: 'reply target', holidays: 'holidays', departments: 'departments', team: 'team members' }

export const workspaceRoutes = ({ store, requireUser, clock, llm, auth, directory, config, version }) => {
  const router = express.Router()

  const requireAdmin = (req, res, next) => {
    if (isAdmin(req.user)) next()
    else throw appError('FORBIDDEN_ROLE', 403)
  }

  router.get('/', (req, res) => {
    res.json({ workspace: publicWorkspace(store.read().workspace) })
  })

  router.get('/admin', requireUser, requireAdmin, (req, res) => {
    res.json({
      workspace: adminWorkspace(store.read().workspace),
      system: {
        version,
        adapters: [
          { id: 'ai', name: llm.name, detail: llm.model || 'Deterministic, no network', live: llm.name !== 'mock' },
          { id: 'auth', name: auth.name, detail: auth.name === 'oidc' ? `Single sign-on: ${config.auth.oidc.issuer}` : 'Demo account picker', live: auth.name === 'oidc' },
          { id: 'directory', name: directory.name, detail: 'Departments and team from these settings', live: true },
          { id: 'store', name: 'json-file', detail: 'Single file, single process', live: true },
          { id: 'notify', name: 'in-app', detail: 'Inbox, polled', live: true }
        ],
        businessTz: config.businessTz,
        authProvider: auth.name,
        demoData: config.demoData
      }
    })
  })

  // People who have signed in with SSO: admins can move them to another
  // department or turn their sign-in off.
  router.get('/people', requireUser, requireAdmin, (req, res) => {
    const state = store.read()
    res.json({ people: state.people.map(p => toPersonView(p, state.workspace)).sort((a, b) => a.name.localeCompare(b.name)) })
  })

  router.patch('/people/:id', requireUser, requireAdmin, async (req, res) => {
    const body = req.body ?? {}
    const patch = Object.fromEntries(['departmentId', 'archived'].filter(k => k in body).map(k => [k, body[k]]))
    const person = await store.mutate(state => {
      const updated = updatePerson(state, req.params.id, patch)
      audit(state, { actor: req.user, action: 'people.update', detail: `${updated.email || updated.name}: ${Object.keys(patch).join(', ')}`, now: clock() })
      return updated
    })
    res.json({ person: toPersonView(person, store.read().workspace) })
  })

  router.get('/audit', requireUser, requireAdmin, (req, res) => {
    res.json({ entries: store.read().audit.slice(-100).reverse().map(toAuditView) })
  })

  router.patch('/', requireUser, requireAdmin, async (req, res) => {
    const body = req.body ?? {}
    const patch = Object.fromEntries(EDITABLE.filter(k => k in body).map(k => [k, body[k]]))
    const ws = await store.mutate(state => {
      const before = JSON.stringify(adminWorkspace(state.workspace))
      const beforeWs = state.workspace
      const next = applyWorkspacePatch(state, patch)
      const changed = Object.keys(patch).filter(k => JSON.stringify(adminWorkspace(beforeWs)[k]) !== JSON.stringify(adminWorkspace(next)[k]))
      if (before !== JSON.stringify(adminWorkspace(next))) audit(state, { actor: req.user, action: 'settings.update', detail: `Changed ${changed.map(k => FIELD_LABELS[k]).join(', ')}`, now: clock() })
      return next
    })
    res.json({ workspace: adminWorkspace(ws) })
  })

  return router
}
