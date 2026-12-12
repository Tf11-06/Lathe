// Workspace settings: the company, its departments, the automation team and
// the reply-time target. They live in the data file so an admin can change
// them in Settings without a deploy. The defaults are the fictional demo
// company that ships with Lathe.
//
// Nothing that an idea points at is ever hard-deleted: a department with
// ideas, or a team member who wrote a reply or owns an idea, is archived
// instead, so history keeps its names.
import { invalid } from './errors.js'

export const WORKSPACE_LIMITS = { name: 60, departments: 40, team: 25, replyTargetMin: 1, replyTargetMax: 10 }

export const DEFAULT_WORKSPACE = {
  companyName: 'Ardent Supply Co.',
  teamName: 'Automation team',
  assistantName: 'Lathe',
  replyTargetDays: 2,
  departments: [
    { id: 'finance', name: 'Finance' },
    { id: 'support', name: 'Customer Support' },
    { id: 'operations', name: 'Operations' },
    { id: 'sales', name: 'Sales' },
    { id: 'procurement', name: 'Procurement' },
    { id: 'marketing', name: 'Marketing' },
    { id: 'people', name: 'People' },
    { id: 'it', name: 'IT' },
    { id: 'warehouse', name: 'Warehouse' },
    { id: 'leadership', name: 'Leadership' }
  ].map(d => ({ ...d, archived: false })),
  team: [
    { id: 'u-maya', name: 'Maya Okafor', title: 'Automation Lead', admin: true },
    { id: 'u-jonah', name: 'Jonah Reyes', title: 'Automation Engineer', admin: false },
    { id: 'u-priya', name: 'Priya Venkat', title: 'Automation Analyst', admin: false }
  ].map(m => ({ ...m, archived: false }))
}

export const defaultWorkspace = () => structuredClone(DEFAULT_WORKSPACE)

const slug = text => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'item'

const cleanName = (value, label) => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  if (!text) throw invalid(`${label} cannot be empty.`)
  if (text.length > WORKSPACE_LIMITS.name) throw invalid(`${label} must be ${WORKSPACE_LIMITS.name} characters or fewer.`)
  return text
}

const uniqueId = (base, taken) => {
  let id = base
  let n = 2
  while (taken.has(id)) {
    id = `${base}-${n}`
    n += 1
  }
  taken.add(id)
  return id
}

// Ids the data still points at, so those entries archive instead of vanish.
export const referencedIds = state => {
  const departments = new Set()
  const people = new Set()
  state.tickets.forEach(t => {
    if (t.reporterId.startsWith('dept-')) departments.add(t.reporterId.slice(5))
    else people.add(t.reporterId)
    if (t.assigneeId) people.add(t.assigneeId)
    t.comments.forEach(c => people.add(c.authorId))
    t.events.forEach(e => people.add(e.byId))
  })
  return { departments, people }
}

// Merges an edited list onto the current one. Items keep their id; new items
// get one from their name; items left out are archived when referenced and
// dropped when not.
const mergeList = (current, incoming, { label, prefix = '', referenced, normalize }) => {
  if (!Array.isArray(incoming)) throw invalid(`${label} must be a list.`)
  const taken = new Set(current.map(item => item.id))
  const byId = new Map(current.map(item => [item.id, item]))
  const seenNames = new Set()
  const merged = incoming.map(raw => {
    const item = raw && typeof raw === 'object' ? raw : {}
    const known = typeof item.id === 'string' && byId.has(item.id) ? byId.get(item.id) : null
    const name = cleanName(item.name, label.replace(/s$/, ' name'))
    const key = name.toLowerCase()
    if (seenNames.has(key)) throw invalid(`"${name}" is listed twice.`)
    seenNames.add(key)
    const id = known ? known.id : uniqueId(`${prefix}${slug(name)}`, taken)
    return { ...normalize(item, known), id, name, archived: Boolean(item.archived) }
  })
  const keptIds = new Set(merged.map(item => item.id))
  const leftOut = current.filter(item => !keptIds.has(item.id) && referenced(item.id))
  return [...merged, ...leftOut.map(item => ({ ...item, archived: true }))]
}

// Returns a NEW workspace object (the directory caches by reference).
export const applyWorkspacePatch = (state, patch) => {
  const current = state.workspace
  const refs = referencedIds(state)
  const next = { ...current }

  ;['companyName', 'teamName', 'assistantName'].forEach(field => {
    if (field in patch) next[field] = cleanName(patch[field], { companyName: 'Company name', teamName: 'Team name', assistantName: 'Assistant name' }[field])
  })

  if ('replyTargetDays' in patch) {
    const n = Number(patch.replyTargetDays)
    if (!Number.isInteger(n) || n < WORKSPACE_LIMITS.replyTargetMin || n > WORKSPACE_LIMITS.replyTargetMax) {
      throw invalid(`Reply target must be ${WORKSPACE_LIMITS.replyTargetMin} to ${WORKSPACE_LIMITS.replyTargetMax} business days.`)
    }
    next.replyTargetDays = n
  }

  if ('departments' in patch) {
    next.departments = mergeList(current.departments, patch.departments, {
      label: 'Departments',
      referenced: id => refs.departments.has(id),
      normalize: () => ({})
    })
    if (next.departments.length > WORKSPACE_LIMITS.departments) throw invalid(`Up to ${WORKSPACE_LIMITS.departments} departments.`)
    if (!next.departments.some(d => !d.archived)) throw invalid('Keep at least one active department.')
  }

  if ('team' in patch) {
    next.team = mergeList(current.team, patch.team, {
      label: 'Team members',
      prefix: 'u-',
      referenced: id => refs.people.has(id),
      normalize: (item, known) => ({
        title: typeof item.title === 'string' ? item.title.replace(/\s+/g, ' ').trim().slice(0, WORKSPACE_LIMITS.name) : (known?.title || ''),
        admin: Boolean(item.admin)
      })
    })
    if (next.team.length > WORKSPACE_LIMITS.team) throw invalid(`Up to ${WORKSPACE_LIMITS.team} team members.`)
    if (!next.team.some(m => m.admin && !m.archived)) throw invalid('Keep at least one active admin.')
    // An archived member can't own open work.
    const gone = new Set(next.team.filter(m => m.archived).map(m => m.id))
    state.tickets.forEach(t => {
      if (gone.has(t.assigneeId)) t.assigneeId = null
    })
  }

  state.workspace = next
  return next
}

// What every visitor may see (sign-in screen, branding, chat copy).
export const publicWorkspace = ws => ({
  companyName: ws.companyName,
  teamName: ws.teamName,
  assistantName: ws.assistantName,
  replyTargetDays: ws.replyTargetDays
})

// The full record, for admins in Settings.
export const adminWorkspace = ws => ({
  ...publicWorkspace(ws),
  departments: ws.departments.map(d => ({ id: d.id, name: d.name, archived: d.archived })),
  team: ws.team.map(m => ({ id: m.id, name: m.name, title: m.title, admin: m.admin, archived: m.archived }))
})
