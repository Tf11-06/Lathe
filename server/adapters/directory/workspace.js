// The directory: everyone who can sign in, built from the workspace settings
// and the people who have signed in with single sign-on.
//
//   department accounts   demo sign-in only: one shared account per department
//   team members          from Settings; with SSO, matched by email
//   people                with SSO: everyone else, each with a department
//
// The function names and return shapes are the adapter surface. A directory
// backed by an HR system or SCIM keeps them.
import { defaultWorkspace } from '../../lib/workspace.js'

// "Customer Support" → CS, "IT" → IT, "Marketing" → MA, "Maya Okafor" → MO
const makeInitials = source => {
  const words = String(source || '?').split(/\s+/).filter(Boolean)
  return (words.length > 1 ? words.map(w => w[0]).join('') : words[0] || '?').slice(0, 2).toUpperCase()
}

export const departmentAccountId = departmentId => `dept-${departmentId}`

const firstNameOf = name => String(name || '').split(' ')[0] || 'there'

const buildPeople = (ws, signedIn, { departmentAccounts }) => {
  const deptName = new Map(ws.departments.map(d => [d.id, d.name]))
  const deptActive = new Set(ws.departments.filter(d => !d.archived).map(d => d.id))
  return [
    ...(departmentAccounts ? ws.departments : []).map(d => ({
      id: departmentAccountId(d.id),
      kind: 'department',
      name: `${d.name} team`,
      firstName: d.name,
      greetName: `${d.name} team`,
      department: d.name,
      departmentId: d.id,
      title: '',
      email: '',
      roles: ['submitter'],
      archived: Boolean(d.archived),
      initials: makeInitials(d.name)
    })),
    ...ws.team.map(m => ({
      id: m.id,
      kind: 'person',
      name: m.name,
      firstName: firstNameOf(m.name),
      greetName: firstNameOf(m.name),
      department: ws.teamName,
      departmentId: null,
      title: m.title,
      email: m.email || '',
      roles: ['submitter', 'team', ...(m.admin ? ['admin'] : [])],
      archived: Boolean(m.archived),
      initials: makeInitials(m.name)
    })),
    ...signedIn.map(p => ({
      id: p.id,
      kind: 'person',
      name: p.name,
      firstName: firstNameOf(p.name),
      greetName: firstNameOf(p.name),
      department: deptName.get(p.departmentId) || '',
      departmentId: p.departmentId || null,
      departmentActive: deptActive.has(p.departmentId),
      title: '',
      email: p.email || '',
      roles: ['submitter'],
      archived: Boolean(p.archived),
      initials: makeInitials(p.name)
    }))
  ]
}

// getPeople returns state.people. Code that changes people replaces that
// array (never edits it in place), so the cache below can key on identity.
export const createWorkspaceDirectory = ({ getWorkspace = defaultWorkspace, getPeople = () => [], departmentAccounts = true } = {}) => {
  let cachedWs = null
  let cachedPeople = null
  let byId = new Map()
  const all = () => {
    const ws = getWorkspace()
    const people = getPeople() || []
    if (ws !== cachedWs || people !== cachedPeople) {
      cachedWs = ws
      cachedPeople = people
      byId = new Map(buildPeople(ws, people, { departmentAccounts }).map(p => [p.id, p]))
    }
    return byId
  }
  const unknown = id => ({ id, kind: 'person', name: 'Former member', firstName: 'there', greetName: 'there', department: 'Unknown', departmentId: null, title: '', email: '', roles: [], archived: true, initials: '?' })
  return {
    name: 'workspace',
    // Who the demo sign-in picker offers.
    list: () => [...all().values()].filter(p => !p.archived && (p.kind === 'department' || p.roles.includes('team'))),
    // Archived accounts still resolve, so history keeps its names, but they
    // can't sign in (auth checks `archived`).
    get: id => all().get(id) || null,
    getOrUnknown: id => all().get(id) || unknown(id),
    team: () => [...all().values()].filter(p => p.roles.includes('team') && !p.archived),
    teamByEmail: email => [...all().values()].find(p => p.roles.includes('team') && p.email && p.email === email) || null,
    departments: () => getWorkspace().departments.filter(d => !d.archived).map(d => d.name),
    departmentOptions: () => getWorkspace().departments.filter(d => !d.archived).map(d => ({ id: d.id, name: d.name }))
  }
}

export const isTeam = user => Boolean(user?.roles?.includes('team'))

export const isAdmin = user => Boolean(user?.roles?.includes('admin'))

// A signed-in SSO person who has not chosen a department yet.
// Also true when their department has since been archived, so new ideas
// never land in a department that no longer exists.
export const needsDepartment = user => Boolean(user) && user.kind === 'person' && !isTeam(user) && user.id.startsWith('p-') && (!user.departmentId || user.departmentActive === false)
