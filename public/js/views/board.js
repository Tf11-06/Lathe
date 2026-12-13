// Pipeline: every idea across the seven stages, ranked by hours returned.
// Two layouts of the same data: a kanban board and a sortable list.
import { html, useState, useEffect, useMemo, useRef, api, useStore, useResource, t, toast, go, num, ago, cx, slaText, UI } from '../lib.js'
import { Icon } from '../icons.js'
import { STATUSES, EFFORT_OPTIONS, findById } from '/shared/catalog.js'
import { formatPayback } from '/shared/hours.js'
import { Drawer, ReasonDialog } from './drawer.js'

const LAYOUT_KEY = 'lathe.layout'
const readLayout = () => {
  let value = 'board'
  try {
    value = localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'board'
  } catch (err) {
    value = 'board'
  }
  return value
}

const byHours = (a, b) => (b.hours ?? -1) - (a.hours ?? -1) || a.id - b.id

const cardLabel = c => [
  `#${c.id}`, c.title, c.reporter.department,
  c.hours === null ? UI.board.unsized : `${num(c.hours)} ${UI.board.hoursLong}`,
  slaText(c.sla), findById(STATUSES, c.stage).label
].filter(Boolean).join(', ')

const Sla = ({ sla }) => {
  const text = slaText(sla)
  return text ? html`<span class=${`sla sla-${sla.state}`}>${text}</span>` : null
}

const Card = ({ card, now, selected, onOpen, onMove, onNav }) => {
  const onKey = e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onOpen(card.id)
    } else if (e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault()
      onMove(card, e.key === 'ArrowRight' ? 1 : -1)
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      onNav(e.currentTarget, e.key)
    }
  }
  return html`
    <article class=${cx('kcard', selected && 'selected')} tabindex="0" draggable="true" data-card=${card.id}
      aria-label=${cardLabel(card)}
      onClick=${() => onOpen(card.id)} onKeyDown=${onKey}
      onDragStart=${e => { e.dataTransfer.setData('text/plain', String(card.id)); e.dataTransfer.effectAllowed = 'move'; e.currentTarget.classList.add('dragging') }}
      onDragEnd=${e => e.currentTarget.classList.remove('dragging')}>
      <h3>${card.title}</h3>
      <p class="meta"><span class="mono">#${card.id}</span> · ${card.reporter.department} · ${ago(card.createdAt, now)}</p>
      <div class="kcard-foot">
        <span class="hours">${card.hours === null
          ? html`<span class="muted">${UI.board.unsized}</span>`
          : html`<span class="figure-sm">${num(card.hours)}</span><span class="unit">${UI.board.hoursUnit}</span>`}</span>
        ${card.effort && html`<span class="tag" title=${formatPayback(card.payback) || findById(EFFORT_OPTIONS, card.effort).label}>${findById(EFFORT_OPTIONS, card.effort).short}</span>`}
        ${card.followerCount > 0 && html`<span class="tag accent" title=${t(UI.board.followers, { n: card.followerCount })}>+${card.followerCount}<span class="sr-only"> ${t(UI.board.followers, { n: card.followerCount })}</span></span>`}
        <${Sla} sla=${card.sla} />
        <span class="grow"></span>
        ${card.submitterReplied && html`<span class="reply-flag" title=${UI.board.submitterReplied}><${Icon} name="reply" size=${14} /><span class="sr-only">${UI.board.submitterReplied}</span></span>`}
        ${card.assignee && html`<span class="avatar sm" title=${card.assignee.name}>${card.assignee.initials}</span>`}
      </div>
    </article>`
}

const Column = ({ status, cards, now, selectedId, onOpen, onMove, onDropCard, onNav }) => {
  const [over, setOver] = useState(false)
  const sized = cards.filter(c => c.hours !== null)
  const total = sized.reduce((acc, c) => acc + c.hours, 0)
  return html`
    <section class=${cx('column', over && 'over')} data-stage=${status.id} aria-labelledby=${`col-${status.id}`}
      onDragOver=${e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(true) }}
      onDragLeave=${e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false) }}
      onDrop=${e => { e.preventDefault(); setOver(false); onDropCard(Number(e.dataTransfer.getData('text/plain')), status.id) }}>
      <header class="column-head">
        <h2 id=${`col-${status.id}`}><span class=${`stage-dot stage-${status.id}`}></span>${status.label}<span class="count">${cards.length}</span></h2>
        <span class="column-total">${sized.length ? `${num(total)} ${UI.board.hoursUnit}` : ''}</span>
      </header>
      <div class="column-body">
        ${cards.map(c => html`<${Card} key=${c.id} card=${c} now=${now} selected=${c.id === selectedId} onOpen=${onOpen} onMove=${onMove} onNav=${onNav} />`)}
        ${cards.length === 0 && html`<p class="column-empty">${UI.board.emptyColumn}</p>`}
      </div>
    </section>`
}

const SORTS = {
  hours: byHours,
  payback: (a, b) => (b.payback?.leverage ?? -1) - (a.payback?.leverage ?? -1) || byHours(a, b),
  age: (a, b) => a.createdAt.localeCompare(b.createdAt),
  stage: (a, b) => STATUSES.findIndex(s => s.id === a.stage) - STATUSES.findIndex(s => s.id === b.stage) || byHours(a, b)
}

const ListLayout = ({ cards, now, sort, setSort, selectedId, onOpen }) => {
  const Th = ({ id, label, numeric }) => html`
    <th class=${cx(numeric && 'num')} aria-sort=${sort === id ? 'descending' : null}>
      <button class=${cx('th-btn', sort === id && 'on')} onClick=${() => setSort(id)}>${label}</button>
    </th>`
  return html`
    <div class="table-wrap">
      <table class="table ideas-table">
        <thead>
          <tr>
            <th>${UI.list.idea}</th>
            <${Th} id="stage" label=${UI.drawer.stage} />
            <${Th} id="hours" label=${UI.list.hours} numeric />
            <${Th} id="payback" label=${UI.list.payback} />
            <th>${UI.list.reply}</th>
            <th>${UI.drawer.assignee}</th>
            <${Th} id="age" label=${UI.list.age} />
          </tr>
        </thead>
        <tbody>
          ${cards.map(c => html`
            <tr key=${c.id} class=${cx(c.id === selectedId && 'selected')}>
              <td><button class="row-link" onClick=${() => onOpen(c.id)}><span class="row-title">${c.title}</span><span class="meta"><span class="mono">#${c.id}</span> · ${c.reporter.department}</span></button></td>
              <td><span class=${`stage stage-${c.stage}`}>${findById(STATUSES, c.stage).label}</span></td>
              <td class="num">${c.hours === null ? html`<span class="muted">${UI.board.unsized}</span>` : html`<span class="figure-sm">${num(c.hours)}</span>`}</td>
              <td>${c.payback ? formatPayback(c.payback).replace('Pays back in ', '') : html`<span class="muted">–</span>`}</td>
              <td><${Sla} sla=${c.sla} />${c.sla.state === 'replied' && html`<span class="muted">${UI.list.replied}</span>`}</td>
              <td>${c.assignee ? c.assignee.name : html`<span class="muted">${UI.board.unassigned}</span>`}</td>
              <td class="muted">${ago(c.createdAt, now)}</td>
            </tr>`)}
        </tbody>
      </table>
    </div>`
}

export const BoardView = () => {
  const { route, user } = useStore()
  const board = useResource('/api/board', { everyMs: 15000 })
  const [filters, setFilters] = useState({ q: '', department: '', assignee: '', owe: false })
  const [layout, setLayoutState] = useState(readLayout())
  const [sort, setSort] = useState('hours')
  const [mobileStage, setMobileStage] = useState('new')
  const [reasonFor, setReasonFor] = useState(null)
  const [announce, setAnnounce] = useState('')
  const moving = useRef(new Set())
  const data = board.data
  const selectedId = route.name === 'board' ? route.id : null

  const setLayout = value => {
    setLayoutState(value)
    try {
      localStorage.setItem(LAYOUT_KEY, value)
    } catch (err) {
      // Private mode: the choice lasts for this page only.
    }
  }

  const visible = useMemo(() => {
    const q = filters.q.trim().toLowerCase()
    return (data?.cards || []).filter(c =>
      (!q || c.searchText.includes(q)) &&
      (!filters.department || c.reporter.department === filters.department) &&
      (!filters.assignee || (filters.assignee === 'none' ? !c.assignee : c.assignee?.id === filters.assignee)) &&
      (!filters.owe || c.sla.oweReply))
  }, [data, filters])

  const filtered = Boolean(filters.q || filters.department || filters.assignee || filters.owe)
  const now = data ? new Date(data.now).getTime() : Date.now()

  const move = async (card, to, reason) => {
    if (card.stage === to || moving.current.has(card.id)) return
    if (to === 'not-a-fit' && !reason) {
      setReasonFor(card)
      return
    }
    moving.current.add(card.id)
    const label = findById(STATUSES, to).label
    // Optimistic: the card jumps now and snaps back if the server refuses.
    board.setData({ ...data, cards: data.cards.map(c => c.id === card.id ? { ...c, stage: to } : c) })
    const res = await api.patch(`/api/ideas/${card.id}`, { stage: to, reason, expectedVersion: card.version })
    moving.current.delete(card.id)
    if (res.ok) {
      setAnnounce(t(UI.board.moved, { id: card.id, stage: label }))
      requestAnimationFrame(() => document.querySelector(`[data-card="${card.id}"]`)?.focus())
    } else toast(res.status === 409 ? t(UI.board.conflict, { id: card.id }) : (res.error.message || t(UI.board.moveFailed, { id: card.id })), 'error')
    board.reload()
  }

  const moveBy = (card, step) => {
    const next = STATUSES[STATUSES.findIndex(s => s.id === card.stage) + step]
    if (next) move(card, next.id)
  }

  const onDropCard = (id, stage) => {
    const card = data.cards.find(c => c.id === id)
    if (card) move(card, stage)
  }

  // Arrow keys walk the board: up/down within a column, left/right across.
  const onNav = (el, key) => {
    let target = null
    if (key === 'ArrowDown') target = el.nextElementSibling
    else if (key === 'ArrowUp') target = el.previousElementSibling
    else {
      let col = el.closest('.column')
      const dir = key === 'ArrowRight' ? 'nextElementSibling' : 'previousElementSibling'
      while (col && !target) {
        col = col[dir]
        target = col?.querySelector('.kcard') || null
      }
    }
    if (target?.classList.contains('kcard')) target.focus()
  }

  const open = id => go('board', id)
  const close = () => {
    const id = selectedId
    go('board')
    requestAnimationFrame(() => document.querySelector(`[data-card="${id}"]`)?.focus())
  }

  useEffect(() => {
    if (selectedId && data) {
      const card = data.cards.find(c => c.id === selectedId)
      if (card) setMobileStage(card.stage)
    }
  }, [selectedId, Boolean(data)])

  if (board.error && !data) {
    return html`<div class="page"><p class="error-text" role="alert">${board.error.code === 'FORBIDDEN_ROLE' ? t(UI.board.forbidden) : UI.board.error} <button class="link" onClick=${board.reload}>${UI.retry}</button></p></div>`
  }

  const m = data?.metrics
  const set = patch => setFilters({ ...filters, ...patch })

  return html`
    <div class=${cx('page wide board-page', selectedId && 'with-drawer')}>
      <header class="page-head with-action">
        <div>
          <h1>${UI.board.title}</h1>
          ${m && html`
            <p class="metrics" aria-label=${UI.board.metricsLabel}>
              <span><strong>${num(m.open)}</strong> ${UI.metrics.open}</span>
              <span><strong>${num(m.openHours)}</strong> ${UI.metrics.backlog}${m.openUnsized ? html` <span class="muted">(${t(UI.board.unsizedMore, { count: m.openUnsized })})</span>` : ''}</span>
              <span><strong>${num(m.shippedHours)}</strong> ${UI.metrics.shipped}</span>
              <button class=${cx('metric-btn', filters.owe && 'on', m.oweReply > 0 && 'warn')} aria-pressed=${filters.owe} onClick=${() => set({ owe: !filters.owe })}><strong>${num(m.oweReply)}</strong> ${UI.metrics.owe}</button>
              ${m.slaAttainment.pct !== null && html`<span><strong>${m.slaAttainment.pct}%</strong> ${UI.metrics.sla}</span>`}
            </p>`}
        </div>
        <div class="row">
          <div class="segmented" role="group" aria-label=${UI.list.layout}>
            <button class=${cx('seg', layout === 'board' && 'on')} aria-pressed=${layout === 'board'} onClick=${() => setLayout('board')}><${Icon} name="board" />${UI.list.board}</button>
            <button class=${cx('seg', layout === 'list' && 'on')} aria-pressed=${layout === 'list'} onClick=${() => setLayout('list')}><${Icon} name="list" />${UI.list.list}</button>
          </div>
          <a class="btn" href="/api/export/ideas.csv" download><${Icon} name="download" />${UI.board.export}</a>
        </div>
      </header>

      <div class="filters">
        <label class="search">
          <${Icon} name="search" />
          <span class="sr-only">${UI.board.search}</span>
          <input class="input" type="search" placeholder=${UI.board.search} value=${filters.q} onInput=${e => set({ q: e.target.value })} />
        </label>
        <label class="sr-only" for="f-dept">${UI.board.department}</label>
        <select id="f-dept" class="input" value=${filters.department} onChange=${e => set({ department: e.target.value })}>
          <option value="">${UI.board.department}: ${UI.board.any}</option>
          ${(data?.departments || []).map(d => html`<option value=${d}>${d}</option>`)}
        </select>
        <label class="sr-only" for="f-asg">${UI.board.assignee}</label>
        <select id="f-asg" class="input" value=${filters.assignee} onChange=${e => set({ assignee: e.target.value })}>
          <option value="">${UI.board.assignee}: ${UI.board.any}</option>
          <option value=${user.id}>${UI.list.mine}</option>
          <option value="none">${UI.board.unassigned}</option>
          ${(data?.team || []).filter(p => p.id !== user.id).map(p => html`<option value=${p.id}>${p.name}</option>`)}
        </select>
        ${filtered && html`<button class="link" onClick=${() => setFilters({ q: '', department: '', assignee: '', owe: false })}>${UI.board.clear}</button>`}
        ${filtered && data && html`<span class="muted small">${t(UI.list.showing, { n: visible.length, total: data.cards.length })}</span>`}
      </div>

      ${!data && html`<div class="skeleton board"></div>`}
      ${data && filtered && visible.length === 0 && html`<p class="empty">${UI.board.emptyFiltered}</p>`}

      ${data && layout === 'board' && html`
        <div class="stage-tabs" role="tablist" aria-label=${UI.board.stagePicker}>
          ${STATUSES.map(s => html`
            <button role="tab" aria-selected=${mobileStage === s.id} class=${cx('seg', mobileStage === s.id && 'on')} onClick=${() => setMobileStage(s.id)}>
              ${s.label} <span class="count">${visible.filter(c => c.stage === s.id).length}</span>
            </button>`)}
        </div>
        <div class="board" data-mobile-stage=${mobileStage}>
          ${STATUSES.map(s => html`
            <${Column} key=${s.id} status=${s} now=${now} selectedId=${selectedId}
              cards=${visible.filter(c => c.stage === s.id).sort(byHours)}
              onOpen=${open} onMove=${moveBy} onDropCard=${onDropCard} onNav=${onNav} />`)}
        </div>
        <p class="fine kbd-hint">${UI.board.keyboardHint}</p>`}

      ${data && layout === 'list' && visible.length > 0 && html`
        <${ListLayout} cards=${[...visible].sort(SORTS[sort])} now=${now} sort=${sort} setSort=${setSort} selectedId=${selectedId} onOpen=${open} />`}

      <div class="sr-only" aria-live="assertive">${announce}</div>
      ${selectedId && html`<${Drawer} key=${selectedId} id=${selectedId} team=${data?.team || []} onClose=${close} onChanged=${board.reload} />`}
      ${reasonFor && html`<${ReasonDialog} title=${reasonFor.title}
        onCancel=${() => setReasonFor(null)}
        onConfirm=${reason => { const card = reasonFor; setReasonFor(null); move(card, 'not-a-fit', reason) }} />`}
    </div>`
}
