// Command palette (Ctrl/Cmd+K): jump to a page, find an idea by number or
// words, or (for the team) ask the assistant a question about the backlog.
import { html, useState, useEffect, useRef, api, store, useStore, t, go, num, cx, sourceLabel, UI } from '../lib.js'
import { Icon } from '../icons.js'

const PAGES = [
  { name: 'board', icon: 'board', team: true },
  { name: 'impact', icon: 'impact', team: true },
  { name: 'new', icon: 'plus', label: 'suggest' },
  { name: 'ideas', icon: 'ideas' },
  { name: 'settings', icon: 'settings', admin: true }
]

const looksLikeQuestion = q => q.trim().split(/\s+/).length >= 3 || q.trim().endsWith('?')

const Body = ({ close }) => {
  const { user } = useStore()
  const [q, setQ] = useState('')
  const [cards, setCards] = useState([])
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState(null)
  const [asking, setAsking] = useState(false)
  const input = useRef(null)

  useEffect(() => {
    input.current?.focus()
    // The team searches every idea; a requester searches their own.
    api.get(user.team ? '/api/board' : '/api/my/ideas').then(res => {
      if (res.ok) setCards(user.team ? res.data.cards : res.data.ideas.map(i => ({ ...i, searchText: `${i.id} ${i.title}`.toLowerCase(), reporter: null })))
    })
  }, [])

  const ask = async question => {
    setAsking(true)
    setAnswer(null)
    const res = await api.post('/api/assist/ask', { question })
    setAsking(false)
    setAnswer(res.ok ? res.data.answer : { question, text: res.error.message, ideas: [], source: null })
  }

  const needle = q.trim().toLowerCase()
  const pages = PAGES
    .filter(p => (!p.team || user.team) && (!p.admin || user.admin))
    .filter(p => !needle || UI.nav[p.label || p.name].toLowerCase().includes(needle))
    .map(p => ({ key: `p-${p.name}`, icon: p.icon, label: UI.nav[p.label || p.name], hint: UI.palette.page, run: () => { go(p.name); close() } }))
  const ideas = needle
    ? cards.filter(c => c.searchText.includes(needle.replace(/^#/, ''))).slice(0, 6)
      .map(c => ({ key: `i-${c.id}`, icon: 'ideas', label: c.title, hint: `#${c.id}${c.reporter ? ` · ${c.reporter.department}` : ''}${c.hours === null || c.hours === undefined ? '' : ` · ${num(c.hours)} ${UI.board.hoursUnit}`}`, run: () => { go(user.team ? 'board' : 'ideas', c.id); close() } }))
    : []
  const askItem = user.team && needle.length >= 3
    ? [{ key: 'ask', icon: 'spark', label: t(UI.palette.ask, { q: q.trim() }), hint: UI.palette.askHint, run: () => ask(q.trim()) }]
    : []
  const examples = user.team && !needle
    ? UI.palette.examples.map((text, i) => ({ key: `e-${i}`, icon: 'spark', label: text, hint: UI.palette.askHint, run: () => { setQ(text); ask(text) } }))
    : []
  // A sentence is most likely a question, so asking goes first.
  const items = looksLikeQuestion(q) ? [...askItem, ...ideas, ...pages, ...examples] : [...ideas, ...pages, ...askItem, ...examples]
  const active = Math.min(index, Math.max(0, items.length - 1))

  const onKey = e => {
    if (e.key === 'Escape') close()
    else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIndex((active + 1) % Math.max(1, items.length))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIndex((active - 1 + items.length) % Math.max(1, items.length))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      items[active]?.run()
    }
  }

  return html`
    <div class="scrim top" onMouseDown=${e => { if (e.target === e.currentTarget) close() }}>
      <div class="palette" role="dialog" aria-modal="true" aria-label=${UI.palette.title} onKeyDown=${onKey}>
        <div class="palette-input">
          <${Icon} name="search" />
          <label class="sr-only" for="palette-q">${UI.palette.title}</label>
          <input id="palette-q" ref=${input} class="input bare" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="palette-list"
            aria-activedescendant=${items[active] ? `pal-${items[active].key}` : null}
            placeholder=${user.team ? UI.palette.placeholderTeam : UI.palette.placeholder} value=${q}
            onInput=${e => { setQ(e.target.value); setIndex(0); setAnswer(null) }} />
          <kbd>Esc</kbd>
        </div>

        ${(asking || answer) && html`
          <div class="palette-answer" aria-live="polite">
            <p class="eyebrow"><${Icon} name="spark" size=${12} /> ${answer?.source ? sourceLabel(answer.source) : UI.assist.working}</p>
            ${asking && html`<p class="thinking">${t(UI.chat.thinking)}</p>`}
            ${answer && html`<p class="answer-text">${answer.text}</p>`}
            ${answer?.ideas.length > 0 && html`
              <ul class="mini-list">
                ${answer.ideas.map(i => html`
                  <li>
                    <button class="link-row" onClick=${() => { go('board', i.id); close() }}><span class="mono">#${i.id}</span> ${i.title}</button>
                    <span class="meta">${i.department}${i.hours === null ? '' : ` · ${num(i.hours)} ${UI.board.hoursUnit}`}</span>
                  </li>`)}
              </ul>`}
            ${answer && html`<p class="fine">${UI.palette.answerNote}</p>`}
          </div>`}

        <ul class="palette-list" id="palette-list" role="listbox">
          ${items.map((item, i) => html`
            <li key=${item.key} id=${`pal-${item.key}`} role="option" aria-selected=${i === active} class=${cx('palette-item', i === active && 'on')}
              onMouseEnter=${() => setIndex(i)} onMouseDown=${e => { e.preventDefault(); item.run() }}>
              <${Icon} name=${item.icon} /><span class="palette-label">${item.label}</span><span class="meta">${item.hint}</span>
            </li>`)}
          ${items.length === 0 && html`<li class="empty small">${UI.palette.none}</li>`}
        </ul>
      </div>
    </div>`
}

export const Palette = () => {
  const { paletteOpen } = useStore()
  return paletteOpen ? html`<${Body} close=${() => store.set({ paletteOpen: false })} />` : null
}
