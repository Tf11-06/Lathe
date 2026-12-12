// Single source of truth for every option list. Departments, the team and
// the reply target are per-workspace settings (server/lib/workspace.js).

export const TIME_OPTIONS = [
  { id: 'under-15', label: 'Under 15 min', minutes: 10 },
  { id: '15-30', label: '15–30 min', minutes: 22.5 },
  { id: '30-60', label: '30–60 min', minutes: 45 },
  { id: '1-2h', label: '1–2 hrs', minutes: 90 },
  { id: '2h-plus', label: '2+ hrs', minutes: 150 }
]

// Runs per year assume 250 workdays.
export const FREQUENCY_OPTIONS = [
  { id: 'multiple-daily', label: 'Multiple times a day', runsPerYear: 750 },
  { id: 'daily', label: 'Daily', runsPerYear: 250 },
  { id: 'few-weekly', label: 'A few times a week', runsPerYear: 150 },
  { id: 'weekly', label: 'Weekly', runsPerYear: 50 },
  { id: 'monthly', label: 'Monthly', runsPerYear: 12 },
  { id: 'quarterly', label: 'Quarterly', runsPerYear: 4 },
  { id: 'irregular', label: 'Irregular', runsPerYear: 12 }
]

// Headcount defaults. "Whole team" = 5 is a starting assumption; triage can
// override it per idea.
export const OTHERS_OPTIONS = [
  { id: 'just-me', label: 'Just me', headcount: 1 },
  { id: 'couple', label: 'A couple of us', headcount: 2 },
  { id: 'whole-team', label: 'Whole team', headcount: 5 },
  { id: 'not-sure', label: 'Not sure', headcount: 1 }
]

export const REPEATABILITY_OPTIONS = [
  { id: 'same', label: 'Same every time' },
  { id: 'exceptions', label: 'Mostly the same, with exceptions' },
  { id: 'judgment', label: 'Requires judgment each time' }
]

// Generic system categories rather than vendor names, so the list fits any
// company without configuration.
export const SYSTEM_OPTIONS = [
  { id: 'spreadsheets', label: 'Spreadsheets' },
  { id: 'email', label: 'Email' },
  { id: 'erp', label: 'ERP' },
  { id: 'crm', label: 'CRM' },
  { id: 'helpdesk', label: 'Helpdesk' },
  { id: 'hris', label: 'HR system' },
  { id: 'documents', label: 'Shared drive / docs' },
  { id: 'chat', label: 'Team chat' },
  { id: 'other', label: 'Other' }
]

// Board columns in order. open=false columns count as closed for metrics and
// the reply clock.
export const STATUSES = [
  { id: 'new', label: 'New', open: true },
  { id: 'reviewing', label: 'Reviewing', open: true },
  { id: 'scoped', label: 'Scoped', open: true },
  { id: 'building', label: 'Building', open: true },
  { id: 'testing', label: 'Testing', open: true },
  { id: 'shipped', label: 'Shipped', open: false },
  { id: 'not-a-fit', label: 'Not a Fit', open: false }
]

export const findById = (list, id) => list.find(item => item.id === id) || null

export const isValidId = (list, id) => list.some(item => item.id === id)


// Build effort, set in triage. `days` is a working-day midpoint used for the
// payback estimate; it is a rough size, not a commitment.
export const EFFORT_OPTIONS = [
  { id: 'xs', label: 'Under a day', short: 'XS', days: 0.5 },
  { id: 's', label: '1–3 days', short: 'S', days: 2 },
  { id: 'm', label: 'About a week', short: 'M', days: 5 },
  { id: 'l', label: '2–4 weeks', short: 'L', days: 15 },
  { id: 'xl', label: 'Over a month', short: 'XL', days: 30 }
]
