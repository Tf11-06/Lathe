// People who sign in with single sign-on. Runs inside store.mutate().
//
// Who someone becomes when they sign in:
//   1. A team member already bound to this SSO identity → that team member
//   2. An active team member whose email matches        → that team member,
//      bound to this identity from now on
//   3. An email listed in LATHE_ADMIN_EMAILS            → added to the team as an admin
//   4. Anyone else                                      → a requester (state.people)
//
// The email only counts when the provider verified it (see profileFrom).
// Binding means a second account that later claims the same address can't
// become that team member.
//
// state.people is replaced, never edited in place, so the directory's cache
// (keyed on the array's identity) sees every change.
import crypto from 'crypto'
import { invalid, notFound, appError } from './errors.js'
import { normalizeEmail } from './workspace.js'

const iso = date => new Date(date).toISOString()

export const personIdFor = (iss, sub) => `p-${crypto.createHash('sha256').update(`${iss}|${sub}`).digest('hex').slice(0, 16)}`

const slug = text => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'admin'

const departmentByName = (ws, name) => {
  const wanted = String(name || '').trim().toLowerCase()
  return wanted ? ws.departments.find(d => !d.archived && d.name.toLowerCase() === wanted) || null : null
}

// profile: { iss, sub, email, name, department } from the ID token.
// Returns { userId, kind: 'team' | 'admin-added' | 'person' }.
export const subjectKey = profile => `${profile.iss}|${profile.sub}`

const bindMember = (state, memberId, key) => {
  state.workspace = { ...state.workspace, team: state.workspace.team.map(m => m.id === memberId ? { ...m, ssoSubject: key } : m) }
}

export const signInPerson = (state, { profile, adminEmails = [], now }) => {
  const email = normalizeEmail(profile.email)
  const key = subjectKey(profile)
  const ws = state.workspace
  const bound = ws.team.find(m => m.ssoSubject === key)
  // An archived team member is matched no more; they can still sign in as
  // a requester.
  const byEmail = email ? ws.team.find(m => m.email === email && !m.archived) : null
  let result = null

  if (bound && !bound.archived) result = { userId: bound.id, kind: 'team' }
  if (!result && byEmail) {
    if (byEmail.ssoSubject && byEmail.ssoSubject !== key) throw appError('ACCOUNT_CONFLICT', 403)
    if (!byEmail.ssoSubject) bindMember(state, byEmail.id, key)
    result = { userId: byEmail.id, kind: 'team' }
  }
  if (!result && email && adminEmails.includes(email) && !ws.team.some(m => m.email === email)) {
    const taken = new Set([...ws.team.map(m => m.id), ...(ws.retiredIds || [])])
    let id = `u-${slug(profile.name)}`
    for (let n = 2; taken.has(id); n++) id = `u-${slug(profile.name)}-${n}`
    state.workspace = { ...ws, team: [...ws.team, { id, name: profile.name, title: 'Admin', email, admin: true, archived: false, ssoSubject: key }] }
    result = { userId: id, kind: 'admin-added' }
  }
  if (!result) {
    const id = personIdFor(profile.iss, profile.sub)
    const existing = state.people.find(p => p.id === id)
    if (existing?.archived) throw appError('ACCOUNT_DISABLED', 403)
    const claimed = departmentByName(ws, profile.department)
    const next = {
      id,
      iss: profile.iss,
      sub: profile.sub,
      email,
      name: profile.name,
      departmentId: existing?.departmentId || claimed?.id || null,
      createdAt: existing?.createdAt || iso(now),
      lastSeenAt: iso(now),
      archived: false
    }
    state.people = existing ? state.people.map(p => p.id === id ? next : p) : [...state.people, next]
    result = { userId: id, kind: 'person' }
  }
  return result
}

const requirePerson = (state, id) => {
  const person = state.people.find(p => p.id === id)
  if (!person) throw notFound()
  return person
}

const requireDepartment = (state, departmentId) => {
  const dept = state.workspace.departments.find(d => d.id === departmentId && !d.archived)
  if (!dept) throw invalid('Pick one of the departments.')
  return dept
}

export const setPersonDepartment = (state, id, departmentId) => {
  requirePerson(state, id)
  requireDepartment(state, departmentId)
  state.people = state.people.map(p => p.id === id ? { ...p, departmentId } : p)
  return state.people.find(p => p.id === id)
}

// Admin edits: move someone to another department, or turn sign-in off.
export const updatePerson = (state, id, patch) => {
  const person = requirePerson(state, id)
  const next = { ...person }
  if ('departmentId' in patch) next.departmentId = requireDepartment(state, patch.departmentId).id
  if ('archived' in patch) next.archived = Boolean(patch.archived)
  state.people = state.people.map(p => p.id === id ? next : p)
  return next
}

export const toPersonView = (person, ws) => ({
  id: person.id,
  name: person.name,
  email: person.email,
  departmentId: person.departmentId,
  department: ws.departments.find(d => d.id === person.departmentId)?.name || null,
  createdAt: person.createdAt,
  lastSeenAt: person.lastSeenAt,
  archived: person.archived
})
