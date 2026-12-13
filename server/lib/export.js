// Export every idea as flat rows (CSV for spreadsheets, JSON for scripts or
// a helpdesk import). Internal notes are left out of the row; the JSON form
// carries the comment thread with an `internal` flag so an importer can map
// them to private notes.
import { STATUSES, TIME_OPTIONS, FREQUENCY_OPTIONS, OTHERS_OPTIONS, REPEATABILITY_OPTIONS, SYSTEM_OPTIONS, EFFORT_OPTIONS, findById } from '../../shared/catalog.js'
import { ticketHours } from './views.js'

const label = (list, id) => findById(list, id)?.label || ''

export const EXPORT_COLUMNS = [
  'id', 'title', 'stage', 'department', 'assignee', 'hours_per_year', 'time_each_run', 'frequency',
  'others_doing_it', 'headcount', 'repeatability', 'build_effort', 'measured_hours_per_year', 'duplicate_of', 'systems', 'created_at', 'first_reply_at', 'description'
]

export const toExportRow = (ticket, { directory }) => {
  const { hours, headcount } = ticketHours(ticket)
  return {
    id: ticket.id,
    title: ticket.title,
    stage: label(STATUSES, ticket.stage),
    department: directory.getOrUnknown(ticket.reporterId).department,
    assignee: ticket.assigneeId ? directory.getOrUnknown(ticket.assigneeId).name : '',
    hours_per_year: hours ?? '',
    time_each_run: label(TIME_OPTIONS, ticket.sizing.timeEach),
    frequency: label(FREQUENCY_OPTIONS, ticket.sizing.frequency),
    others_doing_it: label(OTHERS_OPTIONS, ticket.sizing.others),
    headcount,
    repeatability: label(REPEATABILITY_OPTIONS, ticket.triage.repeatability),
    build_effort: label(EFFORT_OPTIONS, ticket.triage.effort),
    measured_hours_per_year: ticket.measuredHours ?? '',
    duplicate_of: ticket.duplicateOf || '',
    systems: ticket.triage.systems.map(s => label(SYSTEM_OPTIONS, s)).join('; '),
    created_at: ticket.createdAt,
    first_reply_at: ticket.firstReplyAt || '',
    description: ticket.description
  }
}

export const toExportRecord = (ticket, ctx) => ({
  ...toExportRow(ticket, ctx),
  comments: ticket.comments.map(c => ({ author: ctx.directory.getOrUnknown(c.authorId).name, body: c.body, internal: c.internal, created_at: c.createdAt }))
})

// RFC 4180 quoting. A leading =, +, - or @ is prefixed with ' so a
// spreadsheet never runs a cell as a formula (CSV injection).
const csvCell = value => {
  let text = String(value ?? '')
  if (/^[=+\-@]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const toCsv = (tickets, ctx) => [
  EXPORT_COLUMNS.join(','),
  ...tickets.map(t => {
    const row = toExportRow(t, ctx)
    return EXPORT_COLUMNS.map(col => csvCell(row[col])).join(',')
  })
].join('\r\n')
