// Settings (admins): the workspace's names, reply target, departments and
// team; what each adapter is running on; the audit log; demo reset.
// Edits collect in a draft and go up in one save.
import { html, useState, useEffect, api, store, useStore, useResource, t, toast, dateTime, cx, UI } from '../lib.js'
import { Icon } from '../icons.js'

const sameDraft = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const Section = ({ id, title, lead, children }) => html`
  <section class="panel settings-section" aria-labelledby=${id}>
    <header class="panel-head"><h2 id=${id}>${title}</h2></header>
    ${lead && html`<p class="hint">${lead}</p>`}
    ${children}
  </section>`

export const SettingsView = () => {
  const { user } = useStore()
  const admin = useResource(user.admin ? '/api/workspace/admin' : null)
  const auditLog = useResource(user.admin ? '/api/workspace/audit' : null, { pick: d => d.entries })
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const saved = admin.data?.workspace || null

  useEffect(() => {
    if (saved && !draft) setDraft(structuredClone(saved))
  }, [saved])

  if (!user.admin) return html`<div class="page narrow"><p class="empty">${UI.settings.forbidden}</p></div>`
  if (admin.error && !saved) return html`<div class="page narrow"><p class="error-text" role="alert">${admin.error.message} <button class="link" onClick=${admin.reload}>${UI.retry}</button></p></div>`
  if (!draft) return html`<div class="page narrow"><div class="skeleton block"></div></div>`

  const dirty = !sameDraft(draft, saved)
  const set = patch => setDraft({ ...draft, ...patch })
  const setItem = (list, index, patch) => set({ [list]: draft[list].map((item, i) => i === index ? { ...item, ...patch } : item) })
  // A new row is dropped outright; a saved one is archived so history keeps it.
  const removeItem = (list, index) => set({ [list]: draft[list].flatMap((item, i) => i !== index ? [item] : (item.id ? [{ ...item, archived: true }] : [])) })

  const save = async e => {
    e.preventDefault()
    setSaving(true)
    const res = await api.patch('/api/workspace', draft)
    setSaving(false)
    if (res.ok) {
      admin.setData({ ...admin.data, workspace: res.data.workspace })
      setDraft(structuredClone(res.data.workspace))
      const { companyName, teamName, assistantName, replyTargetDays } = res.data.workspace
      store.set({ workspace: { companyName, teamName, assistantName, replyTargetDays } })
      auditLog.reload()
      toast(UI.settings.saved, 'ok')
    } else toast(res.error.message, 'error')
  }

  const reset = async () => {
    setConfirmReset(false)
    const res = await api.post('/api/admin/reset')
    if (res.ok) {
      toast(UI.settings.resetDone, 'ok')
      setDraft(null)
      admin.reload()
      auditLog.reload()
      const me = await api.get('/api/auth/me')
      if (me.ok) store.set({ workspace: me.data.workspace, user: me.data.user })
    } else toast(res.error.message, 'error')
  }

  const system = admin.data.system

  return html`
    <form class="page narrow settings" onSubmit=${save}>
      <header class="page-head">
        <h1>${UI.settings.title}</h1>
        <p class="lead">${t(UI.settings.lead)}</p>
      </header>

      <${Section} id="s-ws" title=${UI.settings.workspace}>
        <div class="grid two">
          <div class="field">
            <label for="s-company">${UI.settings.companyName}</label>
            <input id="s-company" class="input" maxlength="60" required value=${draft.companyName} onInput=${e => set({ companyName: e.target.value })} />
          </div>
          <div class="field">
            <label for="s-team">${UI.settings.teamName}</label>
            <input id="s-team" class="input" maxlength="60" required value=${draft.teamName} onInput=${e => set({ teamName: e.target.value })} />
            <p class="hint">${UI.settings.teamNameHint}</p>
          </div>
          <div class="field">
            <label for="s-asst">${UI.settings.assistantName}</label>
            <input id="s-asst" class="input" maxlength="60" required value=${draft.assistantName} onInput=${e => set({ assistantName: e.target.value })} />
            <p class="hint">${UI.settings.assistantNameHint}</p>
          </div>
          <div class="field">
            <label for="s-target">${UI.settings.replyTarget}</label>
            <div class="row"><input id="s-target" class="input short" type="number" min="1" max="10" required value=${draft.replyTargetDays} onInput=${e => set({ replyTargetDays: Number(e.target.value) })} /><span class="muted">${UI.settings.businessDays}</span></div>
            <p class="hint">${UI.settings.replyTargetHint}</p>
          </div>
        </div>
      <//>

      <${Section} id="s-dept" title=${UI.settings.departments} lead=${UI.settings.departmentsLead}>
        <ul class="edit-list">
          ${draft.departments.map((d, i) => html`
            <li class=${cx(d.archived && 'archived')}>
              <label class="sr-only" for=${`dept-${i}`}>${UI.settings.departments} ${i + 1}</label>
              <input id=${`dept-${i}`} class="input grow" maxlength="60" required disabled=${d.archived} placeholder=${UI.settings.newDepartment} value=${d.name} onInput=${e => setItem('departments', i, { name: e.target.value })} />
              ${d.archived
                ? html`<span class="tag">${UI.settings.archived}</span><button type="button" class="btn sm" onClick=${() => setItem('departments', i, { archived: false })}>${UI.settings.restore}</button>`
                : html`<button type="button" class="icon-btn" aria-label=${`${UI.settings.remove} ${d.name}`} onClick=${() => removeItem('departments', i)}><${Icon} name="trash" /></button>`}
            </li>`)}
        </ul>
        <button type="button" class="btn sm" onClick=${() => set({ departments: [...draft.departments, { name: '', archived: false }] })}><${Icon} name="plus" />${UI.settings.addDepartment}</button>
      <//>

      <${Section} id="s-people" title=${UI.settings.team} lead=${UI.settings.teamLead}>
        <ul class="edit-list">
          ${draft.team.map((m, i) => html`
            <li class=${cx(m.archived && 'archived')}>
              <label class="sr-only" for=${`m-name-${i}`}>${UI.settings.memberName}</label>
              <input id=${`m-name-${i}`} class="input grow" maxlength="60" required disabled=${m.archived} placeholder=${UI.settings.memberName} value=${m.name} onInput=${e => setItem('team', i, { name: e.target.value })} />
              <label class="sr-only" for=${`m-title-${i}`}>${UI.settings.memberTitle}</label>
              <input id=${`m-title-${i}`} class="input grow" maxlength="60" disabled=${m.archived} placeholder=${UI.settings.memberTitle} value=${m.title} onInput=${e => setItem('team', i, { title: e.target.value })} />
              <label class="check"><input type="checkbox" checked=${m.admin} disabled=${m.archived} onChange=${e => setItem('team', i, { admin: e.target.checked })} />${UI.settings.admin}</label>
              ${m.archived
                ? html`<span class="tag">${UI.settings.archived}</span><button type="button" class="btn sm" onClick=${() => setItem('team', i, { archived: false })}>${UI.settings.restore}</button>`
                : html`<button type="button" class="icon-btn" aria-label=${`${UI.settings.remove} ${m.name}`} disabled=${m.id === user.id} onClick=${() => removeItem('team', i)}><${Icon} name="trash" /></button>`}
            </li>`)}
        </ul>
        <button type="button" class="btn sm" onClick=${() => set({ team: [...draft.team, { name: '', title: '', admin: false, archived: false }] })}><${Icon} name="plus" />${UI.settings.addMember}</button>
      <//>

      <${Section} id="s-int" title=${UI.settings.integrations} lead=${UI.settings.integrationsLead}>
        <div class="table-wrap">
          <table class="table">
            <tbody>
              ${system.adapters.map(a => html`
                <tr>
                  <th scope="row">${UI.settings.adapters[a.id]}</th>
                  <td><span class="mono">${a.name}</span></td>
                  <td class="muted">${a.detail}</td>
                </tr>`)}
            </tbody>
          </table>
        </div>
        <p class="fine">${t(UI.settings.systemLine, { version: system.version, tz: system.businessTz })}</p>
      <//>

      <${Section} id="s-audit" title=${UI.settings.audit} lead=${UI.settings.auditLead}>
        ${(auditLog.data || []).length === 0 && html`<p class="empty small">${UI.settings.auditEmpty}</p>`}
        <ol class="activity">
          ${(auditLog.data || []).slice(0, 25).map(a => html`<li><span class="dot"></span><span><strong>${a.actor}</strong> · <span class="mono">${a.action}</span>${a.detail ? ` · ${a.detail}` : ''}</span><span class="meta">${dateTime(a.at)}</span></li>`)}
        </ol>
      <//>

      <${Section} id="s-demo" title=${UI.settings.demoTitle} lead=${UI.settings.demoLead}>
        ${confirmReset
          ? html`<div class="row wrap"><span>${UI.board.resetConfirm}</span><button type="button" class="btn danger" onClick=${reset}>${UI.board.reset}</button><button type="button" class="btn ghost" onClick=${() => setConfirmReset(false)}>${UI.chat.cancel}</button></div>`
          : html`<div class="row wrap"><button type="button" class="btn" onClick=${() => setConfirmReset(true)}>${UI.board.reset}</button><a class="btn" href="/api/export/ideas.json" download><${Icon} name="download" />${UI.board.exportJson}</a></div>`}
      <//>

      ${dirty && html`
        <div class="savebar" role="region" aria-label=${UI.settings.save}>
          <span>${UI.settings.unsaved}</span>
          <button type="button" class="btn ghost" onClick=${() => setDraft(structuredClone(saved))}>${UI.settings.discard}</button>
          <button class="btn primary" disabled=${saving}>${UI.settings.save}</button>
        </div>`}
    </form>`
}
