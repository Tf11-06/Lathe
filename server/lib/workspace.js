// Workspace settings: the company, its departments, the automation team and
// the reply-time target. They live in the data file so an admin can change
// them in Settings without a deploy. DEFAULT_WORKSPACE is the fictional demo
// company; BLANK_WORKSPACE is where a real install starts.
//
// Nothing that an idea points at is ever hard-deleted: a department with
// ideas, or a team member who wrote a reply or owns an idea, is archived
// instead, so history keeps its names.
import { invalid } from './errors.js'

export const WORKSPACE_LIMITS = { name: 60, departments: 40, team: 25, replyTargetMin: 1, replyTargetMax: 10, holidays: 60, email: 254 }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export const DEFAULT_WORKSPACE = {
  companyName: 'Ardent Supply Co.',
  teamName: 'Automation team',
  assistantName: 'Lathe',
  replyTargetDays: 2,
  holidays: [],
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
    { id: 'u-maya', name: 'Maya Okafor', title: 'Automation Lead', email: 'maya@ardent.example', admin: true },
    { id: 'u-jonah', name: 'Jonah Reyes', title: 'Automation Engineer', email: 'jonah@ardent.example', admin: false },
    { id: 'u-priya', name: 'Priya Venkat', title: 'Automation Analyst', email: 'priya@ardent.example', admin: false }
  ].map(m => ({ ...m, archived: false }))
}

export const defaultWorkspace = () => structuredClone(DEFAULT_WORKSPACE)

// A real install starts here: generic departments an admin renames in
// Settings, and no team. The first admin is added on first sign-in from
// LATHE_ADMIN_EMAILS (see server/lib/people.js).
export const BLANK_WORKSPACE = {
  companyName: 'Your company',
  teamName: 'Automation team',
  assistantName: 'Lathe',
  replyTargetDays: 2,
  holidays: [],
  departments: ['Finance', 'Operations', 'Sales', 'Customer Support', 'IT', 'People']
    .map(name => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, archived: false })),
  team: []
}

export const blankWorkspace = () => structuredClone(BLANK_WORKSPACE)

export const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase().slice(0, WORKSPACE_LIMITS.email) : ''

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
  ;(state.people || []).forEach(p => { if (p.departmentId) departments.add(p.departmentId) })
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
// retired: ids that were used once and dropped; never reused, so an old
// session or notification can't resolve to someone new.
const mergeList = (current, incoming, { label, prefix = '', referenced, normalize, retired = [] }) => {
  if (!Array.isArray(incoming)) throw invalid(`${label} must be a list.`)
  const taken = new Set([...current.map(item => item.id), ...retired])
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

  if ('holidays' in patch) {
    if (!Array.isArray(patch.holidays)) throw invalid('Holidays must be a list of dates.')
    const days = [...new Set(patch.holidays.map(d => String(d).trim()))]
    const bad = days.find(d => !DATE_RE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`)))
    if (bad !== undefined) throw invalid(`"${bad}" is not a date (YYYY-MM-DD).`)
    if (days.length > WORKSPACE_LIMITS.holidays) throw invalid(`Up to ${WORKSPACE_LIMITS.holidays} holidays.`)
    next.holidays = days.sort()
  }

  if ('departments' in patch) {
    next.departments = mergeList(current.departments, patch.departments, {
      label: 'Departments',
      referenced: id => refs.departments.has(id),
      retired: current.retiredIds || [],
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
      retired: current.retiredIds || [],
      normalize: (item, known) => {
        const email = 'email' in item ? normalizeEmail(item.email) : (known?.email || '')
        if (email && !EMAIL_RE.test(email)) throw invalid(`"${item.email}" is not an email address.`)
        return {
          title: typeof item.title === 'string' ? item.title.replace(/\s+/g, ' ').trim().slice(0, WORKSPACE_LIMITS.name) : (known?.title || ''),
          email,
          // The SSO identity this member signed in with stays bound until
          // an admin changes their email.
          ssoSubject: known && known.email === email ? known.ssoSubject || '' : '',
          admin: Boolean(item.admin)
        }
      }
    })
    const emails = next.team.map(m => m.email).filter(Boolean)
    if (new Set(emails).size !== emails.length) throw invalid('Two team members have the same email.')
    if (next.team.length > WORKSPACE_LIMITS.team) throw invalid(`Up to ${WORKSPACE_LIMITS.team} team members.`)
    if (!next.team.some(m => m.admin && !m.archived)) throw invalid('Keep at least one active admin.')
    // An archived member can't own open work.
    const gone = new Set(next.team.filter(m => m.archived).map(m => m.id))
    state.tickets.forEach(t => {
      if (gone.has(t.assigneeId)) t.assigneeId = null
    })
  }

  // Remember every id that disappeared in this save.
  const nowIds = new Set([...next.departments, ...next.team].map(item => item.id))
  const dropped = [...current.departments, ...current.team].map(item => item.id).filter(id => !nowIds.has(id))
  if (dropped.length) next.retiredIds = [...new Set([...(current.retiredIds || []), ...dropped])]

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
  holidays: [...(ws.holidays || [])],
  departments: ws.departments.map(d => ({ id: d.id, name: d.name, archived: d.archived })),
  team: ws.team.map(m => ({ id: m.id, name: m.name, title: m.title, email: m.email || '', admin: m.admin, archived: m.archived }))
})
