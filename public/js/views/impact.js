// Impact: what the backlog is worth and what has come back, for the team
// lead and the buyer. Every ratio shows its numerator and denominator.
import { html, useState, useEffect, api, useStore, useResource, t, go, num, monthLabel, cx, sourceLabel, UI } from '../lib.js'
import { Icon } from '../icons.js'

const Kpi = ({ label, value, unit, detail, tone }) => html`
  <div class=${cx('kpi', tone)}>
    <dt>${label}</dt>
    <dd><span class="figure">${value}</span>${unit && html`<span class="unit">${unit}</span>`}</dd>
    ${detail && html`<p class="meta">${detail}</p>`}
  </div>`

// Cumulative hours a year in service at the end of each month. Bars, with
// the month's own addition drawn as the darker cap, and a table for screen
// readers and anyone who wants the numbers.
const Trend = ({ trend }) => {
  const max = Math.max(1, ...trend.map(p => p.cumulative))
  return html`
    <figure class="trend">
      <div class="trend-plot" aria-hidden="true">
        ${trend.map(p => html`
          <div class="trend-col">
            <span class="trend-value">${num(p.cumulative)}</span>
            <div class="trend-bar" style=${`height:${Math.max(2, (p.cumulative / max) * 100)}%`}>
              ${p.added > 0 && html`<div class="trend-added" style=${`height:${(p.added / Math.max(1, p.cumulative)) * 100}%`}></div>`}
            </div>
            <span class="trend-label">${monthLabel(p.month)}</span>
          </div>`)}
      </div>
      <figcaption class="fine"><span class="swatch added"></span>${UI.impact.legendAdded}<span class="swatch base"></span>${UI.impact.legendBase}</figcaption>
      <table class="sr-only">
        <caption>${UI.impact.trendTitle}</caption>
        <thead><tr><th>${UI.impact.month}</th><th>${UI.impact.added}</th><th>${UI.impact.total}</th></tr></thead>
        <tbody>${trend.map(p => html`<tr><td>${monthLabel(p.month)}</td><td>${p.added}</td><td>${p.cumulative}</td></tr>`)}</tbody>
      </table>
    </figure>`
}

// Asks the assistant for a short read of the backlog. Cached for the visit
// so moving between tabs does not spend another model call.
let cachedBriefing = null

const Briefing = () => {
  const { ai } = useStore()
  const [answer, setAnswer] = useState(cachedBriefing)
  const [busy, setBusy] = useState(false)
  const load = async () => {
    setBusy(true)
    const res = await api.post('/api/assist/ask', { question: UI.assist.briefingQuestion })
    setBusy(false)
    if (res.ok) {
      cachedBriefing = res.data.answer
      setAnswer(res.data.answer)
    }
  }
  // The built-in assistant is free and instant; a real model runs on request.
  useEffect(() => { if (!answer && ai === 'mock') load() }, [])
  return html`
    <section class="panel briefing" aria-labelledby="briefing-h">
      <header class="panel-head">
        <h2 id="briefing-h"><${Icon} name="spark" />${UI.assist.briefingTitle}</h2>
        ${answer && html`<span class="meta">${sourceLabel(answer.source)}</span>`}
        <button class="icon-btn sm" aria-label=${UI.assist.briefRefresh} disabled=${busy} onClick=${load}><${Icon} name="refresh" size=${14} /></button>
      </header>
      ${!answer && !busy && html`<button class="btn" onClick=${load}>${UI.assist.briefingCreate}</button>`}
      ${busy && !answer && html`<p class="muted">${UI.assist.working}</p>`}
      ${answer && html`
        <p class="briefing-text">${answer.text.split('\n')[0]}</p>
        ${answer.ideas.length > 0 && html`
          <ul class="mini-list">
            ${answer.ideas.map(i => html`
              <li>
                <button class="link-row" onClick=${() => go('board', i.id)}><span class="mono">#${i.id}</span> ${i.title}</button>
                <span class="meta">${i.department}${i.hours === null ? '' : ` · ${num(i.hours)} ${UI.impact.hoursUnit}`}</span>
              </li>`)}
          </ul>`}`}
    </section>`
}

export const ImpactView = () => {
  const res = useResource('/api/impact', { everyMs: 60000, pick: d => d.impact })
  const d = res.data

  if (res.error && !d) return html`<div class="page"><p class="error-text" role="alert">${UI.impact.error} <button class="link" onClick=${res.reload}>${UI.retry}</button></p></div>`
  if (!d) return html`<div class="page"><div class="skeleton block"></div></div>`

  const maxDept = Math.max(1, ...d.byDepartment.map(x => x.requestedHours))
  const maxStage = Math.max(1, ...d.byStage.map(x => x.hours))

  return html`
    <div class="page">
      <header class="page-head with-action">
        <div>
          <h1>${UI.impact.title}</h1>
          <p class="lead">${t(UI.impact.lead)}</p>
        </div>
        <a class="btn" href="/api/export/ideas.csv" download><${Icon} name="download" />${UI.board.export}</a>
      </header>

      <dl class="kpis">
        <${Kpi} label=${UI.impact.shippedTotal} value=${num(d.shippedHours)} unit=${UI.impact.hoursUnit} detail=${t(UI.impact.shippedCount, { n: d.shippedCount })} tone="good" />
        <${Kpi} label=${UI.impact.backlog} value=${num(d.openHours)} unit=${UI.impact.hoursUnit} detail=${`${t(UI.impact.backlogCount, { n: d.openCount })}${d.openUnsized ? `, ${t(UI.board.unsizedMore, { count: d.openUnsized }).replace('+', '')}` : ''}`} />
        <${Kpi} label=${UI.impact.onTime} value=${d.slaAttainment.pct === null ? '–' : `${d.slaAttainment.pct}%`} detail=${t(UI.impact.onTimeDetail, { num: d.slaAttainment.num, den: d.slaAttainment.den, days: d.replyTargetDays })} />
        <${Kpi} label=${UI.impact.medianReply} value=${d.medianFirstReplyHours === null ? '–' : num(d.medianFirstReplyHours)} unit=${d.medianFirstReplyHours === null ? '' : UI.impact.hoursShort} />
        <${Kpi} label=${UI.impact.sizedAtIntake} value=${d.sizedAtIntake.pct === null ? '–' : `${d.sizedAtIntake.pct}%`} detail=${t(UI.impact.ofIdeas, { num: d.sizedAtIntake.num, den: d.sizedAtIntake.den })} />
        <${Kpi} label=${UI.impact.measured} value=${d.measured.count ? num(d.measured.measuredHours) : '–'} unit=${d.measured.count ? UI.impact.hoursUnit : ''} detail=${d.measured.count ? t(UI.impact.measuredDetail, { n: d.measured.count, total: d.measured.shippedCount, estimated: num(d.measured.estimatedHours) }) : UI.impact.measuredNone} />
      </dl>

      <div class="grid impact-grid">
        <section class="panel" aria-labelledby="trend-h">
          <header class="panel-head"><h2 id="trend-h">${UI.impact.trendTitle}</h2></header>
          <p class="hint">${UI.impact.trendLead}</p>
          <${Trend} trend=${d.trend} />
        </section>
        <div class="stack">
          <${Briefing} />
          <section class="panel" aria-labelledby="stage-h">
            <header class="panel-head"><h2 id="stage-h">${UI.impact.stageTitle}</h2></header>
            <ul class="bars">
              ${d.byStage.map(s => html`
                <li>
                  <span class="bar-label">${s.label}</span>
                  <span class="bar-track"><span class="bar-fill" style=${`width:${(s.hours / maxStage) * 100}%`}></span></span>
                  <span class="bar-value"><span class="mono">${num(s.hours)}</span> <span class="muted">· ${s.ideas}</span></span>
                </li>`)}
            </ul>
          </section>
        </div>
      </div>

      <section class="panel" aria-labelledby="dept-h">
        <header class="panel-head"><h2 id="dept-h">${UI.impact.deptTitle}</h2></header>
        <p class="hint">${UI.impact.deptLead}</p>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>${UI.impact.dept}</th><th class="num">${UI.impact.ideasCol}</th><th class="num">${UI.impact.requestedCol}</th><th class="bar-col"><span class="sr-only">${UI.impact.share}</span></th><th class="num">${UI.impact.shippedCol}</th></tr></thead>
            <tbody>
              ${d.byDepartment.map(x => html`
                <tr>
                  <td>${x.department}</td>
                  <td class="num mono">${x.ideas}</td>
                  <td class="num mono">${num(x.requestedHours)}</td>
                  <td class="bar-col"><span class="bar-track"><span class="bar-fill" style=${`width:${(x.requestedHours / maxDept) * 100}%`}></span><span class="bar-fill good" style=${`width:${(x.shippedHours / maxDept) * 100}%`}></span></span></td>
                  <td class="num mono">${x.shippedHours ? num(x.shippedHours) : html`<span class="muted">–</span>`}</td>
                </tr>`)}
            </tbody>
          </table>
        </div>
      </section>
    </div>`
}
