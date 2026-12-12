// Triage drawer: one idea, everything the team needs to size it, answer it
// and move it. Saves run one at a time, each carrying the idea's version, so
// two quick edits never race and a stale edit gets a clean refresh.
import { html, useState, useEffect, useRef, api, useStore, t, toast, go, num, dateTime, ago, cx, sourceLabel, slaText, UI } from '../lib.js'
import { Icon } from '../icons.js'
import { STATUSES, TIME_OPTIONS, FREQUENCY_OPTIONS, OTHERS_OPTIONS, REPEATABILITY_OPTIONS, SYSTEM_OPTIONS, EFFORT_OPTIONS, findById } from '/shared/catalog.js'
import { formatPayback } from '/shared/hours.js'

export const ReasonDialog = ({ title, onCancel, onConfirm }) => {
  const [reason, setReason] = useState('')
  const box = useRef(null)
  useEffect(() => { box.current?.focus() }, [])
  return html`
    <div class="scrim" onMouseDown=${e => { if (e.target === e.currentTarget) onCancel() }}>
      <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="reason-h"
        onKeyDown=${e => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }}
        onSubmit=${e => { e.preventDefault(); if (reason.trim().length >= 3) onConfirm(reason.trim()) }}>
        <h2 id="reason-h">${UI.drawer.notAFitTitle}</h2>
        <p class="muted">${title}</p>
        <label class="sr-only" for="reason-box">${UI.drawer.notAFitTitle}</label>
        <textarea id="reason-box" ref=${box} class="input" rows="4" maxlength="500" value=${reason} onInput=${e => setReason(e.target.value)}></textarea>
        <p class="hint">${UI.drawer.notAFitHint}</p>
        <div class="row end">
          <button type="button" class="btn ghost" onClick=${onCancel}>${UI.chat.cancel}</button>
          <button class="btn primary" disabled=${reason.trim().length < 3}>${UI.drawer.notAFitConfirm}</button>
        </div>
      </form>
    </div>`
}

const Select = ({ id, label, value, options, onChange, empty = UI.drawer.notSet }) => html`
  <div class="field">
    <label for=${id}>${label}</label>
    <select id=${id} class="input" value=${value || ''} onChange=${e => onChange(e.target.value || null)}>
      ${empty !== null && html`<option value="">${empty}</option>`}
      ${options.map(o => html`<option value=${o.id}>${o.label || o.name}</option>`)}
    </select>
  </div>`

// The assistant's read of the idea. Suggestions only: nothing changes until
// someone presses Apply.
const Brief = ({ idea, busy, onRefresh, onApply, onDraft }) => {
  const b = idea.brief
  if (!b) {
    return html`
      <section class="brief empty-brief">
        <header><span class="brief-title"><${Icon} name="spark" />${UI.assist.briefTitle}</span></header>
        <p class="muted">${UI.assist.briefEmpty}</p>
        <button class="btn" disabled=${busy} onClick=${onRefresh}>${busy ? UI.assist.working : UI.assist.briefCreate}</button>
      </section>`
  }
  const suggestions = [
    b.effort && b.effort !== idea.triage.effort && { field: 'effort', label: UI.drawer.effort, value: findById(EFFORT_OPTIONS, b.effort).label },
    b.repeatability && b.repeatability !== idea.triage.repeatability && { field: 'repeatability', label: UI.drawer.repeatability, value: findById(REPEATABILITY_OPTIONS, b.repeatability).label },
    b.systems.length > 0 && b.systems.some(s => !idea.triage.systems.includes(s)) && { field: 'systems', label: UI.drawer.systems, value: b.systems.map(s => findById(SYSTEM_OPTIONS, s).label).join(', ') }
  ].filter(Boolean)
  return html`
    <section class="brief" aria-labelledby="brief-h">
      <header>
        <span class="brief-title" id="brief-h"><${Icon} name="spark" />${UI.assist.briefTitle}</span>
        <span class="meta">${sourceLabel(b.source)} · ${ago(b.generatedAt)}</span>
        <button class="icon-btn sm" aria-label=${UI.assist.briefRefresh} title=${UI.assist.briefRefresh} disabled=${busy} onClick=${onRefresh}><${Icon} name="refresh" size=${14} /></button>
      </header>
      <p class="brief-summary">${b.summary}</p>
      <p>${b.approach}</p>
      ${suggestions.length > 0 && html`
        <div class="suggest">
          <dl>
            ${suggestions.map(s => html`<div><dt>${s.label}</dt><dd>${s.value}</dd></div>`)}
          </dl>
          <button class="btn sm" onClick=${() => onApply(suggestions.map(s => s.field))}>${UI.assist.apply}</button>
        </div>`}
      ${b.questions.length > 0 && html`
        <div class="brief-list">
          <h4>${UI.assist.questions}</h4>
          <ul>${b.questions.map(q => html`<li>${q}</li>`)}</ul>
          <button class="link" onClick=${() => onDraft('clarify')}>${UI.assist.askThese}</button>
        </div>`}
      ${b.risks.length > 0 && html`
        <div class="brief-list">
          <h4>${UI.assist.risks}</h4>
          <ul>${b.risks.map(r => html`<li>${r}</li>`)}</ul>
        </div>`}
    </section>`
}

export const Drawer = ({ id, team, onClose, onChanged }) => {
  const { workspace } = useStore()
  const [idea, setIdea] = useState(null)
  const [error, setError] = useState(null)
  const [tab, setTab] = useState('replies')
  const [body, setBody] = useState('')
  const [internal, setInternal] = useState(false)
  const [posting, setPosting] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [briefing, setBriefing] = useState(false)
  const [askReason, setAskReason] = useState(false)
  const [title, setTitle] = useState('')
  const queue = useRef(Promise.resolve())
  const current = useRef(null)
  const alive = useRef(true)
  const panel = useRef(null)
  const composer = useRef(null)

  const accept = next => {
    if (!alive.current) return
    current.current = next
    setIdea(next)
    setTitle(next.title)
  }

  const load = async () => {
    const res = await api.get(`/api/ideas/${id}`)
    if (!alive.current) return
    if (res.ok) accept(res.data.idea)
    else setError(res.error)
  }

  useEffect(() => {
    alive.current = true
    load()
    panel.current?.focus()
    return () => { alive.current = false }
  }, [id])

  // One save at a time, always against the newest version we hold.
  const save = patch => {
    queue.current = queue.current.then(async () => {
      if (!current.current) return
      const res = await api.patch(`/api/ideas/${id}`, { ...patch, expectedVersion: current.current.version })
      if (res.ok) {
        accept(res.data.idea)
        onChanged()
      } else {
        toast(res.status === 409 ? t(UI.board.conflict, { id }) : (res.error.message || UI.drawer.saveFailed), 'error')
        await load()
      }
    })
    return queue.current
  }

  const setStage = stage => {
    if (stage === 'not-a-fit') setAskReason(true)
    else if (stage) save({ stage })
  }

  const post = async e => {
    e.preventDefault()
    if (!body.trim() || posting) return
    setPosting(true)
    const res = await api.post(`/api/ideas/${id}/comments`, { body, internal })
    setPosting(false)
    if (res.ok) {
      setBody('')
      accept(res.data.idea)
      onChanged()
    } else toast(res.error.message, 'error')
  }

  const draft = async kind => {
    setDrafting(true)
    setTab('replies')
    setInternal(false)
    const res = await api.post(`/api/ideas/${id}/draft-reply`, { kind })
    setDrafting(false)
    if (res.ok) {
      setBody(res.data.draft.text)
      composer.current?.focus()
    } else toast(res.error.message, 'error')
  }

  const refreshBrief = async () => {
    setBriefing(true)
    const res = await api.post(`/api/ideas/${id}/brief`)
    setBriefing(false)
    if (res.ok) accept(res.data.idea)
    else toast(res.error.message, 'error')
  }

  const applyBrief = fields => {
    const b = idea.brief
    const patch = {}
    if (fields.includes('effort')) patch.effort = b.effort
    if (fields.includes('repeatability')) patch.repeatability = b.repeatability
    if (fields.includes('systems')) patch.systems = [...new Set([...idea.triage.systems, ...b.systems])]
    save(patch)
  }

  const toggleSystem = sid => save({ systems: idea.triage.systems.includes(sid) ? idea.triage.systems.filter(s => s !== sid) : [...idea.triage.systems, sid] })

  const onKey = e => {
    if (e.key === 'Escape' && !askReason) onClose()
  }

  if (error) {
    return html`
      <aside class="drawer" role="dialog" aria-label=${`#${id}`} tabindex="-1" ref=${panel} onKeyDown=${onKey}>
        <header class="drawer-head"><span class="mono">#${id}</span><span class="grow"></span><button class="icon-btn" aria-label=${UI.drawer.close} onClick=${onClose}><${Icon} name="close" /></button></header>
        <p class="empty">${error.message}</p>
      </aside>`
  }
  if (!idea) {
    return html`<aside class="drawer" role="dialog" aria-label=${`#${id}`} tabindex="-1" ref=${panel} onKeyDown=${onKey}><div class="skeleton block"></div></aside>`
  }

  const sla = slaText(idea.sla)
  const pay = formatPayback(idea.payback)

  return html`
    <aside class="drawer" role="dialog" aria-labelledby="drawer-title" tabindex="-1" ref=${panel} onKeyDown=${onKey}>
      <header class="drawer-head">
        <span class="mono">#${idea.id}</span>
        <span class="meta">${idea.reporter.department} · ${ago(idea.createdAt)}</span>
        ${sla && html`<span class=${`sla sla-${idea.sla.state}`}>${sla}</span>`}
        <span class="grow"></span>
        <button class="icon-btn" aria-label=${UI.drawer.close} onClick=${onClose}><${Icon} name="close" /></button>
      </header>

      <div class="drawer-body">
        <label class="sr-only" for="drawer-title">${UI.drawer.title}</label>
        <textarea id="drawer-title" class="title-input" rows="1" maxlength="80" value=${title}
          onInput=${e => setTitle(e.target.value)}
          onKeyDown=${e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur() } }}
          onBlur=${() => { if (title.trim() && title.trim() !== idea.title) save({ title: title.trim() }); else setTitle(idea.title) }}></textarea>

        <div class="grid two">
          <${Select} id="d-stage" label=${UI.drawer.stage} value=${idea.stage} options=${STATUSES} onChange=${setStage} empty=${null} />
          <${Select} id="d-asg" label=${UI.drawer.assignee} value=${idea.assignee?.id} options=${team} onChange=${v => save({ assigneeId: v })} empty=${UI.board.unassigned} />
        </div>

        <section class="hours-block" aria-label=${UI.drawer.hours}>
          <div>
            <span class="figure">${idea.hours === null ? '–' : num(idea.hours)}</span>
            <span class="unit">${UI.chat.hoursLong}</span>
          </div>
          <p class="formula mono">${idea.formula || UI.drawer.unsizedHint}</p>
          ${pay && html`<p class="payback"><${Icon} name="clock" size=${14} />${pay} <span class="muted">· ${t(UI.drawer.paybackDetail, { hours: idea.payback.buildHours, x: idea.payback.leverage })}</span></p>`}
        </section>

        <${Brief} idea=${idea} busy=${briefing} onRefresh=${refreshBrief} onApply=${applyBrief} onDraft=${draft} />

        <section aria-labelledby="sizing-h">
          <h3 id="sizing-h" class="section-title">${UI.drawer.sizing}</h3>
          <div class="grid two">
            <${Select} id="d-time" label=${UI.drawer.timeEach} value=${idea.sizing.timeEach} options=${TIME_OPTIONS} onChange=${v => save({ timeEach: v })} />
            <${Select} id="d-freq" label=${UI.drawer.frequency} value=${idea.sizing.frequency} options=${FREQUENCY_OPTIONS} onChange=${v => save({ frequency: v })} />
            <${Select} id="d-others" label=${UI.drawer.others} value=${idea.sizing.others} options=${OTHERS_OPTIONS} onChange=${v => save({ others: v })} />
            <div class="field">
              <label for="d-head">${UI.drawer.headcount}</label>
              <input id="d-head" class="input" type="number" min="1" max="500" inputmode="numeric" placeholder=${String(idea.headcount)} value=${idea.triage.headcount ?? ''}
                onChange=${e => save({ headcount: e.target.value === '' ? null : Number(e.target.value) })} />
            </div>
          </div>
          ${idea.sizing.frequency === 'irregular' && html`<p class="hint">${UI.drawer.irregularNote}</p>`}
        </section>

        <section aria-labelledby="triage-h">
          <h3 id="triage-h" class="section-title">${UI.drawer.triage}</h3>
          <div class="grid two">
            <${Select} id="d-effort" label=${UI.drawer.effort} value=${idea.triage.effort} options=${EFFORT_OPTIONS} onChange=${v => save({ effort: v })} />
            <${Select} id="d-rep" label=${UI.drawer.repeatability} value=${idea.triage.repeatability} options=${REPEATABILITY_OPTIONS} onChange=${v => save({ repeatability: v })} />
          </div>
          <fieldset class="field">
            <legend>${UI.drawer.systems}</legend>
            <div class="chips">
              ${SYSTEM_OPTIONS.map(s => html`
                <button type="button" class=${cx('chip toggle', idea.triage.systems.includes(s.id) && 'on')} aria-pressed=${idea.triage.systems.includes(s.id)} onClick=${() => toggleSystem(s.id)}>${s.label}</button>`)}
            </div>
          </fieldset>
        </section>

        <section aria-labelledby="desc-h">
          <h3 id="desc-h" class="section-title">${UI.drawer.description}</h3>
          <p class="desc">${idea.description}</p>
          <p class="meta">${UI.drawer.reporter} ${idea.reporter.name}${idea.source === 'api' ? ` · ${UI.drawer.viaApi}` : ''}</p>
        </section>

        ${idea.similar.length > 0 && html`
          <section aria-labelledby="sim-h">
            <h3 id="sim-h" class="section-title">${UI.assist.similar}</h3>
            <ul class="mini-list">
              ${idea.similar.map(s => html`
                <li>
                  <button class="link-row" onClick=${() => go('board', s.id)}><span class="mono">#${s.id}</span> ${s.title}</button>
                  <span class="meta">${s.department} · ${s.stageLabel}${s.hours === null ? '' : ` · ${num(s.hours)} ${UI.board.hoursUnit}`}</span>
                </li>`)}
            </ul>
          </section>`}

        <section>
          <div class="tabs" role="tablist">
            ${Object.entries(UI.drawer.tabs).map(([key, label]) => html`
              <button role="tab" aria-selected=${tab === key} class=${cx('tab', tab === key && 'on')} onClick=${() => setTab(key)}>
                ${label}${key === 'replies' && idea.comments.length ? html` <span class="count">${idea.comments.length}</span>` : ''}
              </button>`)}
          </div>

          ${tab === 'replies' && html`
            <div role="tabpanel">
              ${idea.comments.length === 0 && html`<p class="empty small">${UI.drawer.noComments}</p>`}
              <ol class="thread">
                ${idea.comments.map(c => html`
                  <li class=${cx('thread-comment', c.internal && 'internal', !c.author.team && 'mine')}>
                    <div class="thread-head">
                      <strong>${c.author.name}</strong>
                      ${c.internal && html`<span class="tag warn"><${Icon} name="lock" size=${12} />${UI.drawer.internal}</span>`}
                      <span class="meta">${dateTime(c.createdAt)}</span>
                    </div>
                    <p>${c.body}</p>
                  </li>`)}
              </ol>
              <form class=${cx('reply', internal && 'internal')} onSubmit=${post}>
                <div class="row between">
                  <div class="segmented" role="group" aria-label=${UI.drawer.visibility}>
                    <button type="button" class=${cx('seg', !internal && 'on')} aria-pressed=${!internal} onClick=${() => setInternal(false)}>${UI.drawer.public}</button>
                    <button type="button" class=${cx('seg', internal && 'on')} aria-pressed=${internal} onClick=${() => setInternal(true)}><${Icon} name="lock" size=${12} />${UI.drawer.internal}</button>
                  </div>
                  ${!internal && html`
                    <label class="draft-pick">
                      <${Icon} name="spark" size=${14} />
                      <span class="sr-only">${UI.assist.draft}</span>
                      <select class="input sm" value="" disabled=${drafting} onChange=${e => { if (e.target.value) draft(e.target.value); e.target.value = '' }}>
                        <option value="">${drafting ? UI.assist.working : UI.assist.draft}</option>
                        ${Object.entries(UI.assist.kinds).map(([k, label]) => html`<option value=${k}>${label}</option>`)}
                      </select>
                    </label>`}
                </div>
                <label class="sr-only" for="d-body">${internal ? UI.drawer.internal : UI.drawer.public}</label>
                <textarea id="d-body" ref=${composer} class="input" rows="4" maxlength="2000" value=${body} onInput=${e => setBody(e.target.value)}
                  onKeyDown=${e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) post(e) }}></textarea>
                <div class="row between">
                  <span class="hint">${internal ? t(UI.drawer.internalHint) : UI.drawer.publicHint}</span>
                  <button class="btn primary" disabled=${posting || !body.trim()}>${UI.drawer.send}</button>
                </div>
              </form>
            </div>`}

          ${tab === 'transcript' && html`
            <ol class="transcript" role="tabpanel">
              ${idea.transcript.length === 0 && html`<li class="empty small">${UI.drawer.noTranscript}</li>`}
              ${idea.transcript.map(m => html`<li class=${m.role}><span class="meta">${m.role === 'user' ? idea.reporter.name : workspace.assistantName}</span><p>${m.text}</p></li>`)}
            </ol>`}

          ${tab === 'activity' && html`
            <ol class="activity" role="tabpanel">
              ${[...idea.activity].reverse().map(a => html`<li><span class="dot"></span><span>${a.text}</span><span class="meta">${dateTime(a.at)}</span></li>`)}
            </ol>`}
        </section>
      </div>

      ${askReason && html`<${ReasonDialog} title=${idea.title} onCancel=${() => setAskReason(false)} onConfirm=${reason => { setAskReason(false); save({ stage: 'not-a-fit', reason }) }} />`}
    </aside>`
}
