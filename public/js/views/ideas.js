// My ideas: what this account has sent, and the thread for each one.
// Requesters only ever get replies and progress here, never internal notes.
import { html, useState, api, useStore, useResource, t, toast, go, num, ago, dateTime, shortDate, cx, UI } from '../lib.js'
import { Icon } from '../icons.js'
import { STATUSES } from '/shared/catalog.js'

const OPEN_STAGES = STATUSES.filter(s => s.open)

// A five-step track for open ideas; closed ones show their final state.
const Progress = ({ stage, stageLabel }) => {
  const index = OPEN_STAGES.findIndex(s => s.id === stage)
  const done = stage === 'shipped'
  return stage === 'not-a-fit'
    ? html`<span class="stage stage-not-a-fit">${stageLabel}</span>`
    : html`
      <ol class="track" aria-label=${`${UI.ideas.timeline}: ${stageLabel}`}>
        ${[...OPEN_STAGES, STATUSES.find(s => s.id === 'shipped')].map((s, i) => html`
          <li class=${cx((done || i < index) && 'done', !done && i === index && 'now', done && s.id === 'shipped' && 'now')}><span>${s.label}</span></li>`)}
      </ol>`
}

const Detail = ({ id }) => {
  const { user } = useStore()
  const res = useResource(`/api/my/ideas/${id}`, { everyMs: 20000, pick: d => d.idea })
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmWithdraw, setConfirmWithdraw] = useState(false)
  const idea = res.data

  const withdraw = async () => {
    setConfirmWithdraw(false)
    const out = await api.post(`/api/my/ideas/${id}/withdraw`)
    if (out.ok) {
      res.setData(out.data.idea)
      toast(UI.ideas.withdrawn, 'ok')
    } else toast(out.error.message, 'error')
  }

  const eventText = e => {
    let text = t(UI.ideas.eventMoved, { stage: e.toLabel })
    if (e.type === 'filed') text = UI.ideas.eventFiled
    else if (e.type === 'merged') text = t(UI.ideas.eventMerged, { id: e.to })
    else if (e.type === 'withdrawn') text = UI.ideas.eventWithdrawn
    return text
  }

  const send = async e => {
    e.preventDefault()
    if (!reply.trim() || busy) return
    setBusy(true)
    const out = await api.post(`/api/my/ideas/${id}/comments`, { body: reply })
    setBusy(false)
    if (out.ok) {
      setReply('')
      res.setData(out.data.idea)
    } else toast(out.error.message, 'error')
  }

  if (res.error && !idea) {
    return html`<div class="page narrow"><p class="empty">${res.error.message}</p><p class="center"><a class="btn" href="#/ideas">${UI.ideas.back}</a></p></div>`
  }
  if (!idea) return html`<div class="page narrow"><div class="skeleton block"></div></div>`

  const thread = [
    ...idea.comments.map(c => ({ kind: 'comment', at: c.createdAt, c })),
    ...idea.timeline.map(e => ({ kind: 'event', at: e.at, e }))
  ].sort((a, b) => a.at.localeCompare(b.at))

  return html`
    <div class="page narrow">
      <a class="back" href="#/ideas"><${Icon} name="back" />${UI.ideas.back}</a>
      <header class="page-head">
        <p class="eyebrow mono">#${idea.id} · ${t(UI.ideas.submitted, { date: shortDate(idea.createdAt) })}</p>
        <h1>${idea.title}</h1>
        ${idea.following && html`<p class="tag-line"><span class="tag accent">${UI.ideas.following}</span></p>`}
        <${Progress} stage=${idea.stage} stageLabel=${idea.stageLabel} />
      </header>
      ${idea.following && html`<p class="notice quiet">${t(UI.ideas.followingLeadPlain, { department: idea.department })}</p>`}
      ${idea.duplicateOf && html`
        <div class="notice row between wrap">
          <span>${t(UI.ideas.mergedLead, { id: idea.duplicateOf.id, title: idea.duplicateOf.title })}</span>
          <a class="btn sm" href=${`#/ideas/${idea.duplicateOf.id}`}>${t(UI.ideas.openMerged, { id: idea.duplicateOf.id })}</a>
        </div>`}
      <section class="panel">
        <p class="desc">${idea.description}</p>
        <dl class="facts">
          <div><dt>${UI.drawer.hours}</dt><dd>${idea.hours === null ? UI.board.unsized : `~${num(idea.hours)}`}</dd></div>
          <div><dt>${UI.drawer.timeEach}</dt><dd>${idea.sizing.timeEach || '–'}</dd></div>
          <div><dt>${UI.drawer.frequency}</dt><dd>${idea.sizing.frequency || '–'}</dd></div>
          <div><dt>${UI.drawer.others}</dt><dd>${idea.sizing.others || '–'}</dd></div>
          ${idea.measuredHours !== null && html`<div><dt>${UI.ideas.measured}</dt><dd>${num(idea.measuredHours)} ${UI.board.hoursUnit}</dd></div>`}
        </dl>
      </section>
      <section aria-labelledby="thread-h">
        <h2 id="thread-h" class="section-title">${UI.ideas.replies}</h2>
        <ol class="thread">
          ${thread.map(x => x.kind === 'event'
            ? html`<li class="thread-event"><span class="dot"></span>${eventText(x.e)}<span class="meta">${dateTime(x.at)}</span></li>`
            : html`
              <li class=${cx('thread-comment', x.c.mine && 'mine')}>
                <div class="thread-head"><strong>${x.c.mine ? user.name : x.c.author.name}</strong>${x.c.author.team && html`<span class="tag">${x.c.author.team}</span>`}<span class="meta">${dateTime(x.at)}</span></div>
                <p>${x.c.body}</p>
              </li>`)}
        </ol>
        ${!idea.replied && idea.replyDueAt && html`<p class="notice quiet"><${Icon} name="clock" /> ${t(UI.ideas.noReplies, { due: shortDate(idea.replyDueAt) })}</p>`}
        <form class="reply" onSubmit=${send}>
          <label for="reply-box">${t(UI.ideas.replyLabel)}</label>
          <textarea id="reply-box" class="input" rows="3" maxlength="2000" placeholder=${UI.ideas.replyPlaceholder} value=${reply} onInput=${e => setReply(e.target.value)}></textarea>
          <div class="row end"><button class="btn primary" disabled=${busy || !reply.trim()}>${UI.ideas.replySend}</button></div>
        </form>
      </section>
      ${idea.canWithdraw && html`
        <section class="danger-zone">
          ${confirmWithdraw
            ? html`<div class="row wrap"><span>${t(UI.ideas.withdrawConfirm)}</span><button class="btn danger" onClick=${withdraw}>${UI.ideas.withdrawYes}</button><button class="btn ghost" onClick=${() => setConfirmWithdraw(false)}>${UI.chat.cancel}</button></div>`
            : html`<button class="btn ghost" onClick=${() => setConfirmWithdraw(true)}>${UI.ideas.withdraw}</button>`}
        </section>`}
    </div>`
}

const List = () => {
  const { user } = useStore()
  const res = useResource('/api/my/ideas', { everyMs: 20000, pick: d => d.ideas })
  const ideas = res.data

  return html`
    <div class="page narrow">
      <header class="page-head with-action">
        <div>
          <h1>${UI.ideas.title}</h1>
          <p class="lead">${t(UI.ideas.lead, { who: user.team ? user.firstName : user.name })}</p>
        </div>
        <a class="btn primary" href="#/new"><${Icon} name="plus" />${UI.nav.suggest}</a>
      </header>
      ${res.error && !ideas && html`<p class="error-text" role="alert">${UI.ideas.error} <button class="link" onClick=${res.reload}>${UI.retry}</button></p>`}
      ${!ideas && !res.error && html`<div class="skeleton rows"></div>`}
      ${ideas && ideas.length === 0 && html`
        <div class="empty-state">
          <p>${UI.ideas.empty}</p>
          <a class="btn primary" href="#/new">${UI.ideas.emptyAction}</a>
        </div>`}
      ${ideas && ideas.length > 0 && html`
        <ul class="idea-list">
          ${ideas.map(i => html`
            <li>
              <button class="idea-row" onClick=${() => go('ideas', i.id)}>
                <span class="idea-main">
                  <span class="idea-title">${i.title}</span>
                  <span class="meta">${i.following && html`<span class="tag accent">${UI.ideas.following}</span> `}<span class="mono">#${i.id}</span> · ${ago(i.createdAt)}${i.replyCount ? ` · ${i.replyCount} ${i.replyCount === 1 ? UI.ideas.reply : UI.ideas.replyPlural}` : ''}</span>
                </span>
                <span class="idea-hours">${i.hours === null ? html`<span class="muted">${UI.board.unsized}</span>` : html`<span class="figure-sm">${num(i.hours)}</span> <span class="unit">${UI.board.hoursUnit}</span>`}</span>
                <span class=${`stage stage-${i.stage}`}>${i.stageLabel}</span>
              </button>
            </li>`)}
        </ul>`}
    </div>`
}

export const IdeasView = () => {
  const { route } = useStore()
  return route.name === 'ideas' && route.id ? html`<${Detail} key=${route.id} id=${route.id} />` : html`<${List} />`
}
