// Inline SVG icons (16px grid, 1.5 stroke). Decorative by default: the
// control that holds one carries the accessible name.
import { html } from './lib.js'

const PATHS = {
  board: 'M2.5 3.5h3v9h-3zM6.5 3.5h3v6h-3zM10.5 3.5h3v8h-3z',
  list: 'M2.5 4h11M2.5 8h11M2.5 12h11',
  impact: 'M2.5 13.5h11M4 11V8M7 11V5M10 11V7M13 11V3',
  plus: 'M8 3v10M3 8h10',
  ideas: 'M3 4h10M3 8h10M3 12h6',
  settings: 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1',
  bell: 'M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3zM6.5 14h3',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3 3',
  close: 'M4 4l8 8M12 4l-8 8',
  send: 'M2.5 8h10M9 4l4 4-4 4',
  spark: 'M8 2l1.3 3.7L13 7l-3.7 1.3L8 12l-1.3-3.7L3 7l3.7-1.3zM12.5 11.5l.5 1.5 1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5z',
  check: 'M3 8.5l3.2 3L13 4.5',
  reply: 'M3 4.5h10v6.5H7l-3 2.5V11H3z',
  chevron: 'M6 4l4 4-4 4',
  back: 'M10 4L6 8l4 4',
  download: 'M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10',
  clock: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 4.5V8l2.5 1.5',
  user: 'M8 8a2.7 2.7 0 1 0 0-5.4A2.7 2.7 0 0 0 8 8zM3 13.5c.6-2.3 2.6-3.5 5-3.5s4.4 1.2 5 3.5',
  refresh: 'M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3',
  link: 'M6.5 9.5l3-3M5 8L3.8 9.2a2.1 2.1 0 0 0 3 3L8 11M8 5l1.2-1.2a2.1 2.1 0 0 1 3 3L11 8',
  lock: 'M4 7.5h8v6H4zM5.5 7.5V5.5a2.5 2.5 0 0 1 5 0v2',
  trash: 'M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.5 9h6l.5-9',
  menu: 'M2.5 4.5h11M2.5 8h11M2.5 11.5h11'
}

export const Icon = ({ name, size = 16 }) => html`
  <svg class="icon" width=${size} height=${size} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path d=${PATHS[name] || ''} />
  </svg>`

// The mark: a workpiece in the chuck with the tool touching it.
export const Mark = ({ size = 22 }) => html`
  <svg class="mark" width=${size} height=${size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <rect width="32" height="32" rx="8" class="mark-bg" />
    <circle cx="16" cy="16" r="8" fill="none" class="mark-ring" stroke-width="2.5" />
    <circle cx="16" cy="16" r="2.5" class="mark-dot" />
    <path d="M22.5 9.5 27 5" class="mark-tool" stroke-width="2.5" stroke-linecap="round" />
  </svg>`
