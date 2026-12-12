// App shell: boot, sign-in, navigation, inbox, account menu, toasts.
import { html, render, useState, useEffect, useRef, api, store, useStore, t, toast, go, parseRoute, homeFor, useResource, ago, cx, UI } from './lib.js'
import { Icon, Mark } from './icons.js'
import { THEMES, currentTheme, saveTheme } from './theme.js'
import { ChatView } from './views/chat.js'
import { IdeasView } from './views/ideas.js'
import { BoardView } from './views/board.js'
import { ImpactView } from './views/impact.js'
import { SettingsView } from './views/settings.js'
import { Palette } from './views/palette.js'

const loadSession = async () => {
  const res = await api.get('/api/auth/me')
  if (res.ok) store.set({ ready: true, user: res.data.user, workspace: res.data.workspace, ai: res.data.ai, aiModel: res.data.aiModel || null })
  else store.set({ ready: true, user: null, bootError: res.error.message })
}

// ---- sign-in --------------------------------------------------------------

const SignIn = () => {
  useStore()
  const people = useResource('/api/auth/people', { pick: d => d.people })
  const [department, setDepartment] = useState('')
  const [busy, setBusy] = useState(false)
  const list = people.data || []
  const departments = list.filter(p => p.kind === 'department')
  const team = list.filter(p => p.team)

  const signIn = async userId => {
    setBusy(true)
    const res = await api.post('/api/auth/login', { userId })
    setBusy(false)
    if (res.ok) {
      store.set({ user: res.data.user })
      go(homeFor(res.data.user))
    } else toast(res.error.message, 'error')
  }

  return html`
    <main class="signin" id="main">
      <div class="signin-card">
        <div class="signin-brand"><${Mark} size=${28} /><span>${UI.appName}</span></div>
        <h1>${t(UI.signIn.title)}</h1>
        <p class="lead">${UI.signIn.lead}</p>

        <section class="signin-block" aria-labelledby="si-req">
          <h2 id="si-req">${UI.signIn.requesterTitle}</h2>
          <p class="hint">${UI.signIn.requesterLead}</p>
          <form class="row" onSubmit=${e => { e.preventDefault(); if (department) signIn(department) }}>
            <label class="sr-only" for="si-dept">${UI.signIn.departmentLabel}</label>
            <select id="si-dept" class="input grow" value=${department} onChange=${e => setDepartment(e.target.value)}>
              <option value="">${UI.signIn.departmentPlaceholder}</option>
              ${departments.map(d => html`<option value=${d.id}>${d.department}</option>`)}
            </select>
            <button class="btn primary" disabled=${!department || busy}>${UI.signIn.continue}</button>
          </form>
        </section>

        <section class="signin-block" aria-labelledby="si-team">
          <h2 id="si-team">${t(UI.signIn.teamTitle)}</h2>
          <p class="hint">${UI.signIn.teamLead}</p>
          <ul class="person-list">
            ${team.map(p => html`
              <li>
                <button class="person" disabled=${busy} onClick=${() => signIn(p.id)}>
                  <span class="avatar">${p.initials}</span>
                  <span class="person-text"><strong>${p.name}</strong><span>${p.title}</span></span>
                  ${p.admin && html`<span class="tag">${UI.signIn.admin}</span>`}
                  <${Icon} name="chevron" />
                </button>
              </li>`)}
          </ul>
        </section>

        ${people.error && html`<p class="error-text" role="alert">${people.error.message}</p>`}
        <p class="fine">${UI.demoNote} ${UI.signIn.note}</p>
      </div>
    </main>`
}

// ---- inbox ----------------------------------------------------------------

const Inbox = ({ user }) => {
  const [open, setOpen] = useState(false)
  const feed = useResource('/api/notifications', { everyMs: 15000 })
  const wrap = useRef(null)
  const unread = feed.data?.unread || 0

  useEffect(() => {
    const onDown = e => { if (open && wrap.current && !wrap.current.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const markRead = async () => {
    await api.post('/api/notifications/read')
    feed.reload()
  }

  const openItem = n => {
    setOpen(false)
    api.post('/api/notifications/read', { ids: [n.id] }).then(feed.reload)
    go(user.team && n.type !== 'status' && n.type !== 'reply' ? 'board' : 'ideas', n.ticketId)
  }

  return html`
    <div class="popover-wrap" ref=${wrap}>
      <button class="icon-btn" aria-label=${unread ? `${UI.bell.label}, ${unread} unread` : UI.bell.label} aria-expanded=${open} onClick=${() => setOpen(!open)}>
        <${Icon} name="bell" />
        ${unread > 0 && html`<span class="badge-count">${unread > 9 ? '9+' : unread}</span>`}
      </button>
      ${open && html`
        <div class="popover inbox" role="dialog" aria-label=${UI.bell.label}>
          <header class="popover-head">
            <strong>${UI.nav.inbox}</strong>
            ${unread > 0 && html`<button class="link" onClick=${markRead}>${UI.bell.markRead}</button>`}
          </header>
          ${(feed.data?.items || []).length === 0 && html`<p class="empty small">${UI.bell.empty}</p>`}
          <ul class="inbox-list">
            ${(feed.data?.items || []).map(n => html`
              <li>
                <button class=${cx('inbox-item', !n.read && 'unread')} onClick=${() => openItem(n)}>
                  <span class="inbox-text">${n.text}</span>
                  <span class="meta">${ago(n.createdAt)}</span>
                </button>
              </li>`)}
          </ul>
        </div>`}
    </div>`
}

// ---- account menu ---------------------------------------------------------

const AccountMenu = ({ user }) => {
  const [open, setOpen] = useState(false)
  const [theme, setTheme] = useState(currentTheme())
  const wrap = useRef(null)

  useEffect(() => {
    const onDown = e => { if (open && wrap.current && !wrap.current.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const signOut = async () => {
    await api.post('/api/auth/logout')
    store.set({ user: null })
    location.hash = ''
  }

  const pick = value => {
    setTheme(value)
    saveTheme(value)
  }

  return html`
    <div class="popover-wrap account" ref=${wrap}>
      <button class="account-btn" aria-label=${`${UI.account.menu}: ${user.name}`} aria-expanded=${open} onClick=${() => setOpen(!open)}>
        <span class="avatar">${user.initials}</span>
        <span class="account-text"><strong>${user.name}</strong><span>${user.team ? user.title : UI.account.byDepartment}</span></span>
      </button>
      ${open && html`
        <div class="popover menu up" role="dialog" aria-label=${UI.account.menu}>
          <fieldset class="theme-picker">
            <legend>${UI.account.theme}</legend>
            ${THEMES.map(value => html`
              <label class=${cx('seg', theme === value && 'on')}>
                <input type="radio" name="theme" class="sr-only" checked=${theme === value} onChange=${() => pick(value)} />
                ${UI.account[value]}
              </label>`)}
          </fieldset>
          <button class="menu-item" onClick=${signOut}>${UI.account.signOut}</button>
        </div>`}
    </div>`
}

// ---- shell ----------------------------------------------------------------

const NAV = [
  { name: 'board', icon: 'board', team: true },
  { name: 'impact', icon: 'impact', team: true },
  { name: 'new', icon: 'plus', label: 'suggest' },
  { name: 'ideas', icon: 'ideas' },
  { name: 'settings', icon: 'settings', admin: true }
]

const Shell = () => {
  const { user, workspace, route, ai, toasts } = useStore()
  const items = NAV.filter(n => (!n.team || user.team) && (!n.admin || user.admin))
  const current = items.some(n => n.name === route.name) ? route.name : homeFor(user)
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

  useEffect(() => {
    const onKey = e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        store.set({ paletteOpen: !store.get().paletteOpen })
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const views = { board: BoardView, impact: ImpactView, new: ChatView, ideas: IdeasView, settings: SettingsView }
  const View = views[current]

  return html`
    <a class="skip" href="#main" onClick=${e => { e.preventDefault(); document.getElementById('main')?.focus() }}>${UI.skip}</a>
    <div class="shell">
      <aside class="side">
        <div class="brand">
          <${Mark} />
          <span class="brand-text"><strong>${UI.appName}</strong><span>${workspace.companyName}</span></span>
        </div>
        <nav aria-label=${UI.nav.label}>
          <ul class="nav">
            ${items.map(n => html`
              <li>
                <a href=${`#/${n.name}`} class=${cx('nav-link', current === n.name && 'on')} aria-current=${current === n.name ? 'page' : null}>
                  <${Icon} name=${n.icon} /><span>${UI.nav[n.label || n.name]}</span>
                </a>
              </li>`)}
          </ul>
        </nav>
        <div class="side-foot">
          <div class="chips">
            <span class="chip quiet" title=${UI.demoNote}>${UI.demoChip}</span>
            <span class="chip quiet"><${Icon} name="spark" size=${12} />${t(UI.aiBadge, { provider: UI.assist.providers[ai] || ai })}</span>
          </div>
          <${AccountMenu} user=${user} />
        </div>
      </aside>
      <div class="main-col">
        <header class="topbar">
          <button class="search-btn" onClick=${() => store.set({ paletteOpen: true })}>
            <${Icon} name="search" />
            <span>${user.team ? UI.palette.openTeam : UI.palette.open}</span>
            <kbd>${isMac ? '⌘' : 'Ctrl'} K</kbd>
          </button>
          <${Inbox} user=${user} />
        </header>
        <main id="main" tabindex="-1" class=${`view view-${current}`}>
          <${View} key=${current} />
        </main>
      </div>
    </div>
    <${Palette} />
    <div class="toasts" role="status" aria-live="polite">
      ${toasts.map(x => html`<div key=${x.id} class=${cx('toast', x.kind)}>${x.text}</div>`)}
    </div>`
}

const App = () => {
  const { ready, user, workspace, bootError } = useStore()
  useEffect(() => {
    const onHash = () => store.set({ route: parseRoute() })
    window.addEventListener('hashchange', onHash)
    onHash()
    loadSession()
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => {
    if (workspace) document.title = `${UI.appName} · ${workspace.companyName}`
  }, [workspace?.companyName])
  useEffect(() => {
    if (user && !store.get().route.name) go(homeFor(user))
  }, [user?.id])

  let body = html`<div class="boot" role="status">${UI.loading}</div>`
  if (ready && bootError && !workspace) body = html`<div class="boot" role="alert">${bootError} <button class="btn" onClick=${loadSession}>${UI.retry}</button></div>`
  else if (ready && !user) body = html`<${SignIn} />`
  else if (ready) body = html`<${Shell} />`
  return body
}

render(html`<${App} />`, document.getElementById('app'))
