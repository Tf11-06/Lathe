// New idea: the intake conversation. The server owns the flow (a state
// machine); this view renders its messages, chips and cards, and sends turns.
import { html, useState, useEffect, useRef, api, useStore, t, go, num, shortDate, cx, UI } from '../lib.js'
import { Icon } from '../icons.js'

const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)

const ConfirmCard = ({ card, active, onAction, onChange }) => html`
  <div class="card confirm">
    <p class="eyebrow">${card.lead}</p>
    <h3>${card.title}</h3>
    <p class="confirm-desc">${card.description}</p>
    <div class="confirm-hours">
      ${card.hours === null
        ? html`<span class="muted">${t(UI.chat.unsized)}</span>`
        : html`<span class="figure">${num(card.hours)}</span><span class="unit">${UI.chat.hoursLong}</span>`}
    </div>
    <dl class="answers">
      ${card.answers.map(a => html`
        <div class="answer">
          <dt>${a.question}</dt>
          <dd>
            <span class=${cx(!a.valueLabel && 'muted')}>${a.valueLabel || UI.chat.skipped}</span>
            ${active && html`<button class="link" onClick=${() => onChange(a.field)}>${UI.chat.change}</button>`}
          </dd>
        </div>`)}
    </dl>
    ${card.similar?.length > 0 && html`
      <div class="notice">
        <strong>${UI.chat.similarLead}</strong>
        <ul>
          ${card.similar.map(s => html`<li><a href=${`#/ideas/${s.id}`}>#${s.id} ${s.title}</a> <span class="muted">· ${s.stageLabel}</span></li>`)}
        </ul>
      </div>`}
    ${active && html`
      <div class="row wrap">
        ${card.actions.map(a => html`
          <button class=${cx('btn', a.primary && 'primary', a.ghost && 'ghost')} onClick=${() => onAction(a.id)}>${a.label}</button>`)}
      </div>`}
  </div>`

const FiledCard = ({ card }) => html`
  <div class="card filed">
    <span class="filed-icon"><${Icon} name="check" /></span>
    <div class="grow">
      <strong>${t(UI.chat.filedTitle, { id: card.ideaId })}</strong>
      <span class="muted">${t(UI.chat.filedDue, { due: shortDate(card.dueAt) })}</span>
    </div>
    <a class="btn" href=${`#/ideas/${card.ideaId}`}>${UI.chat.viewIdea}</a>
  </div>`

const StatusCard = ({ card }) => html`
  <div class="card">
    <p class="eyebrow">${card.lead}</p>
    <ul class="mini-list">
      ${card.ideas.map(i => html`
        <li><a href=${`#/ideas/${i.id}`}><span class="mono">#${i.id}</span> ${i.title}</a><span class=${`stage stage-${i.stage}`}>${i.stageLabel}</span></li>`)}
    </ul>
  </div>`

export const ChatView = () => {
  const { workspace } = useStore()
  const [session, setSession] = useState(null)
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sendKey = useRef(newKey())
  const lastInput = useRef(null)
  const log = useRef(null)
  const box = useRef(null)

  const append = (data, mine) => {
    setSession({ id: data.sessionId, state: data.state })
    setMessages(prev => [...prev, ...(mine ? [{ id: newKey(), role: 'user', text: mine }] : []), ...data.messages])
  }

  const start = async () => {
    setBusy(true)
    const res = await api.post('/api/intake/start')
    setBusy(false)
    if (res.ok) {
      setMessages([])
      append(res.data)
    } else setError(res.error.message)
  }

  useEffect(() => { start() }, [])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages.length, busy])

  // input: { text } | { choice } | { action, field }. `label` is what the
  // person sees themselves say.
  const send = async (input, label) => {
    if (busy || !session) return
    lastInput.current = { input, label }
    setError('')
    setBusy(true)
    const body = input.action === 'send' ? { ...input, idempotencyKey: sendKey.current } : input
    const res = await api.post(`/api/intake/${session.id}/message`, body)
    setBusy(false)
    if (res.ok) {
      append(res.data, label)
      if (res.data.state === 'filed') sendKey.current = newKey()
      box.current?.focus()
    } else if (res.status === 410) {
      // The server restarted or the session expired: start again and put the
      // person's words back so nothing is lost.
      setError(UI.chat.lost)
      if (input.text) setText(input.text)
      start()
    } else setError(res.error.message || t(UI.chat.error))
  }

  const submit = e => {
    e.preventDefault()
    const value = text.trim()
    if (!value) return
    setText('')
    send({ text: value }, value)
  }

  const lastId = messages.length ? messages[messages.length - 1].id : null
  const describing = !session || session.state === 'describe'
  const placeholder = describing ? UI.chat.placeholder : (session.state === 'filed' || session.state === 'cancelled' ? UI.chat.placeholderNext : UI.chat.placeholderAfter)

  return html`
    <div class="page narrow chat">
      <header class="page-head">
        <h1>${UI.chat.title}</h1>
        <p class="lead">${t(UI.chat.lead)}</p>
      </header>
      <div class="chat-log" ref=${log} role="log" aria-live="polite" aria-label=${t(UI.chat.logLabel)}>
        ${messages.map(m => {
          const active = m.id === lastId && !busy
          return html`
            <div key=${m.id} class=${`msg ${m.role}`}>
              ${m.role === 'assistant' && html`<span class="msg-who">${workspace.assistantName}</span>`}
              ${m.card?.type === 'confirm'
                ? html`<${ConfirmCard} card=${m.card} active=${active} onAction=${id => send({ action: id }, UI.chat.actions[id])} onChange=${field => send({ action: 'change', field }, UI.chat.change)} />`
                : html`<p class="bubble">${m.card?.type === 'filed' || m.card?.type === 'status' ? m.text.split('\n')[0] : m.text}</p>`}
              ${m.card?.type === 'filed' && html`<${FiledCard} card=${m.card} />`}
              ${m.card?.type === 'status' && html`<${StatusCard} card=${m.card} />`}
              ${active && m.quickReplies?.length > 0 && html`
                <div class=${cx('chips', m.quickReplies[0].starter && 'starters')} role="group" aria-label=${UI.chat.optionsLabel}>
                  ${m.quickReplies[0].starter && html`<span class="muted small">${UI.chat.starterLead}</span>`}
                  ${m.quickReplies.map(q => html`
                    <button class=${cx('chip', q.ghost && 'ghost', q.starter && 'starter')} onClick=${() => send(q.value, q.label)}>${q.label}</button>`)}
                </div>`}
            </div>`
        })}
        ${busy && html`<p class="thinking">${t(UI.chat.thinking)}</p>`}
      </div>
      ${error && html`
        <p class="error-text" role="alert">${error}
          ${lastInput.current && html` <button class="link" onClick=${() => send(lastInput.current.input, null)}>${UI.chat.retry}</button>`}
        </p>`}
      <form class="composer" onSubmit=${submit}>
        <label class="sr-only" for="chat-box">${describing ? UI.chat.label : t(UI.chat.labelAfter)}</label>
        <textarea id="chat-box" ref=${box} class="input" rows="2" maxlength="2000" placeholder=${placeholder} value=${text}
          onInput=${e => setText(e.target.value)}
          onKeyDown=${e => { if (e.key === 'Enter' && !e.shiftKey) submit(e) }}></textarea>
        <button class="btn primary" disabled=${busy || !text.trim()} aria-label=${UI.chat.send}><${Icon} name="send" /><span class="btn-label">${UI.chat.send}</span></button>
      </form>
      <p class="fine center">${t(UI.chat.privacy)}</p>
      ${session?.state === 'filed' && html`<p class="center"><button class="link" onClick=${() => go('ideas')}>${UI.nav.ideas}</button></p>`}
    </div>`
}
