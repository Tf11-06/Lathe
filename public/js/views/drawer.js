// Triage drawer: one idea, everything the team needs to size it, answer it
// and move it. Saves run one at a time, each carrying the idea's version, so
// two quick edits never race and a stale edit gets a clean refresh.
import { html, useState, useEffect, useRef, api, useStore, t, toast, go, num, dateTime, ago, cx, sourceLabel, slaText, UI } from '../lib.js'
import { Icon } from '../icons.js'
import { STATUSES, TIME_OPTIONS, FREQUENCY_OPTIONS, OTHERS_OPTIONS, REPEATABILITY_OPTIONS, SYSTEM_OPTIONS, EFFORT_OPTIONS, findById } from '/shared/catalog.js'
import { formatPayback } from '/shared/hours.js'

const MergeDialog = ({ id, into, onCancel, onConfirm }) => {
  const confirm = useRef(null)
  useEffect(() => { confirm.current?.focus() }, [])
  return html`
    <div class="scrim" onMouseDown=${e => { if (e.target === e.currentTarget) onCancel() }}>
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="merge-h" onKeyDown=${e => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }}>
        <h2 id="merge-h">${t(UI.drawer.mergeTitle, { id, into: into.id })}</h2>
        <p class="muted">#${into.id} ${into.title}</p>
        <p>${t(UI.drawer.mergeLead, { id, into: into.id })}</p>
        <div class="row end">
          <button type="button" class="btn ghost" onClick=${onCancel}>${UI.chat.cancel}</button>
          <button type="button" class="btn primary" ref=${confirm} onClick=${onConfirm}>${UI.drawer.mergeConfirm}</button>
        </div>
      </div>
    </div>`
}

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
  const [mergeInto, setMergeInto] = useState(null)
  const [mergeId, setMergeId] = useState('')
  const queue = useRef(Promise.resolve())
  const current = useRef(null)
  const alive = useRef(true)
  const panel = useRef(null)
  const composer = useRef(null)

  const accept = next => {
    if (!alive.current) return
    current.current = next
    setIdea(next)
    // Don't overwrite a title someone is typing.
    if (document.activeElement?.id !== 'drawer-title') setTitle(next.title)
  }

  // Every write goes through one queue, so responses land in the order the
  // writes were made and an older response never hides a newer change.
  const enqueue = fn => {
    queue.current = queue.current.then(fn, fn)
    return queue.current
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
  const save = patch => enqueue(async () => {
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

  const setStage = stage => {
    if (stage === 'not-a-fit') setAskReason(true)
    else if (stage) save({ stage })
  }

  const post = async e => {
    e.preventDefault()
    if (!body.trim() || posting) return
    setPosting(true)
    const sent = { body, internal }
    await enqueue(async () => {
      const res = await api.post(`/api/ideas/${id}/comments`, sent)
      if (res.ok) {
        setBody(current => current === sent.body ? '' : current)
        accept(res.data.idea)
        onChanged()
      } else toast(res.error.message, 'error')
    })
    setPosting(false)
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
    await enqueue(async () => {
      const res = await api.post(`/api/ideas/${id}/brief`)
      if (res.ok) accept(res.data.idea)
      else toast(res.error.message, 'error')
    })
    setBriefing(false)
  }

  const applyBrief = fields => {
    const b = idea.brief
    const patch = {}
    if (fields.includes('effort')) patch.effort = b.effort
    if (fields.includes('repeatability')) patch.repeatability = b.repeatability
    if (fields.includes('systems')) patch.systems = [...new Set([...idea.triage.systems, ...b.systems])]
    save(patch)
  }

  const merge = async () => {
    const into = mergeInto
    setMergeInto(null)
    const res = await api.post(`/api/ideas/${id}/merge`, { intoId: into.id, expectedVersion: current.current?.version })
    if (res.ok) {
      toast(t(UI.drawer.merged, { id, into: into.id }), 'ok')
      onChanged()
      go('board', into.id)
    } else toast(res.error.message, 'error')
  }

  const mergeByNumber = async e => {
    e.preventDefault()
    const target = Number(mergeId)
    if (!Number.isInteger(target) || target === id) return
    const res = await api.get(`/api/ideas/${target}`)
    if (res.ok) setMergeInto({ id: res.data.idea.id, title: res.data.idea.title })
    else toast(res.error.message, 'error')
  }

  const toggleSystem = sid => save({ systems: idea.triage.systems.includes(sid) ? idea.triage.systems.filter(s => s !== sid) : [...idea.triage.systems, sid] })

  const onKey = e => {
    if (e.key === 'Escape' && !askReason && !mergeInto) onClose()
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
  const isOpen = Boolean(findById(STATUSES, idea.stage)?.open)
  const canMerge = isOpen && !idea.duplicateOfIdea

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

        ${idea.duplicateOfIdea && html`
          <div class="notice row between wrap">
            <span>${t(UI.drawer.duplicateOf, { id: idea.duplicateOfIdea.id, title: idea.duplicateOfIdea.title })}</span>
            <button class="btn sm" onClick=${() => go('board', idea.duplicateOfIdea.id)}>${t(UI.drawer.openIdea, { id: idea.duplicateOfIdea.id })}</button>
          </div>`}

        <section class="hours-block" aria-label=${UI.drawer.hours}>
          <div>
            <span class="figure">${idea.hours === null ? '–' : num(idea.hours)}</span>
            <span class="unit">${UI.chat.hoursLong}</span>
          </div>
          <p class="formula mono">${idea.formula || UI.drawer.unsizedHint}</p>
          ${pay && html`<p class="payback"><${Icon} name="clock" size=${14} />${pay} <span class="muted">· ${t(UI.drawer.paybackDetail, { hours: idea.payback.buildHours, x: idea.payback.leverage })}</span></p>`}
          ${idea.stage === 'shipped' && html`
            <div class="field measured">
              <label for="d-measured">${UI.drawer.measuredHours}</label>
              <input id="d-measured" class="input short" type="number" min="0" step="1" inputmode="numeric" value=${idea.measuredHours ?? ''}
                onChange=${e => save({ measuredHours: e.target.value === '' ? null : Number(e.target.value) })} />
              <p class="hint">${idea.measuredHours !== null && idea.hours !== null ? t(UI.drawer.measuredVs, { measured: num(idea.measuredHours), estimated: num(idea.hours) }) : UI.drawer.measuredHint}</p>
            </div>`}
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

        ${(idea.followers.length > 0 || idea.mergedFrom.length > 0) && html`
          <section aria-labelledby="follow-h">
            <h3 id="follow-h" class="section-title">${UI.drawer.followers}</h3>
            <ul class="mini-list">
              ${idea.mergedFrom.map(m => html`
                <li>
                  <button class="link-row" onClick=${() => go('board', m.id)}><span class="mono">#${m.id}</span> ${m.title}</button>
                  <span class="meta">${m.department}</span>
                </li>`)}
              ${idea.followers.filter(f => !idea.mergedFrom.some(m => m.department === f.department)).map(f => html`<li><span>${f.name}</span><span class="meta">${f.department}</span></li>`)}
            </ul>
          </section>`}

        ${idea.similar.length > 0 && html`
          <section aria-labelledby="sim-h">
            <h3 id="sim-h" class="section-title">${UI.assist.similar}</h3>
            <ul class="mini-list">
              ${idea.similar.map(s => html`
                <li>
                  <button class="link-row" onClick=${() => go('board', s.id)}><span class="mono">#${s.id}</span> ${s.title}</button>
                  <span class="meta">${s.department} · ${s.stageLabel}${s.hours === null ? '' : ` · ${num(s.hours)} ${UI.board.hoursUnit}`}</span>
                  ${canMerge && s.stage !== 'not-a-fit' && html`<button class="btn sm" onClick=${() => setMergeInto({ id: s.id, title: s.title })}>${UI.drawer.merge}</button>`}
                </li>`)}
            </ul>
          </section>`}

        ${canMerge && html`
          <form class="row merge-by-id" onSubmit=${mergeByNumber}>
            <label for="d-merge" class="muted small">${UI.drawer.mergeById}</label>
            <input id="d-merge" class="input short" inputmode="numeric" aria-label=${UI.drawer.mergeByIdLabel} value=${mergeId} onInput=${e => setMergeId(e.target.value.replace(/\D/g, ''))} />
            <button class="btn sm" disabled=${!mergeId || Number(mergeId) === id}>${UI.drawer.mergeGo}</button>
          </form>`}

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

      ${mergeInto && html`<${MergeDialog} id=${idea.id} into=${mergeInto} onCancel=${() => setMergeInto(null)} onConfirm=${merge} />`}
      ${askReason && html`<${ReasonDialog} title=${idea.title} onCancel=${() => setAskReason(false)} onConfirm=${reason => { setAskReason(false); save({ stage: 'not-a-fit', reason }) }} />`}
    </aside>`
}
