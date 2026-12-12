// Workspace directory. Requesters sign in as their DEPARTMENT (one account
// per department), the automation team signs in as themselves. Both lists
// come from the workspace settings, so an admin edits them in Settings.
//
// In production this is where an SSO adapter (Entra ID, Okta, Google) maps a
// signed-in person to a department and role; the function names and return
// shapes stay the same.
import { defaultWorkspace } from '../../lib/workspace.js'

// "Customer Support" → CS, "IT" → IT, "Marketing" → MA, "Maya Okafor" → MO
const makeInitials = source => {
  const words = source.split(/\s+/).filter(Boolean)
  return (words.length > 1 ? words.map(w => w[0]).join('') : source).slice(0, 2).toUpperCase()
}

export const departmentAccountId = departmentId => `dept-${departmentId}`

const buildPeople = ws => [
  ...ws.departments.map(d => ({
    id: departmentAccountId(d.id),
    kind: 'department',
    name: `${d.name} team`,
    firstName: d.name,
    greetName: `${d.name} team`,
    department: d.name,
    title: '',
    roles: ['submitter'],
    archived: Boolean(d.archived),
    initials: makeInitials(d.name)
  })),
  ...ws.team.map(m => ({
    id: m.id,
    kind: 'person',
    name: m.name,
    firstName: m.name.split(' ')[0],
    greetName: m.name.split(' ')[0],
    department: ws.teamName,
    title: m.title,
    roles: ['submitter', 'team', ...(m.admin ? ['admin'] : [])],
    archived: Boolean(m.archived),
    initials: makeInitials(m.name)
  }))
]

export const createWorkspaceDirectory = ({ getWorkspace = defaultWorkspace } = {}) => {
  // Rebuilt only when the workspace object is replaced (settings save, reset).
  let cachedFor = null
  let byId = new Map()
  const people = () => {
    const ws = getWorkspace()
    if (ws !== cachedFor) {
      cachedFor = ws
      byId = new Map(buildPeople(ws).map(p => [p.id, p]))
    }
    return byId
  }
  const unknown = id => ({ id, kind: 'person', name: 'Former member', firstName: 'there', greetName: 'there', department: 'Unknown', title: '', roles: [], archived: true, initials: '?' })
  return {
    name: 'workspace',
    list: () => [...people().values()].filter(p => !p.archived),
    // Archived accounts still resolve, so history keeps its names, but they
    // can't sign in (auth checks `archived`).
    get: id => people().get(id) || null,
    getOrUnknown: id => people().get(id) || unknown(id),
    team: () => [...people().values()].filter(p => p.roles.includes('team') && !p.archived),
    departments: () => getWorkspace().departments.filter(d => !d.archived).map(d => d.name)
  }
}

export const isTeam = user => Boolean(user?.roles?.includes('team'))

export const isAdmin = user => Boolean(user?.roles?.includes('admin'))
