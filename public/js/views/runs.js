// Echte Zeiten (#/veranstaltungen/<id>/zeiten): Wie lange hat welcher Baustein
// wirklich gedauert? Die App schreibt bei jedem Live-Lauf mit (shared/runs.js),
// auch bei der Probe. Hier lassen sich die Zeiten als Dauer in den Ablauf übernehmen.
//
// Der Abschnitt steht nicht in der Abschnittsleiste, sondern hinter den Knöpfen
// „Echte Zeiten“ im Ablauf und nach dem Ende in der Live-Ansicht.

import { finishedRuns, runTimes } from '../../shared/runs.js';
import { cueNumbers, cueSeconds, durationText, isSection } from '../../shared/script.js';
import { sessionText } from '../../shared/sessions.js';
import { $, $$, esc, icon, toast, registerActions, registerChanges, loginHint, plural, fmtDate } from '../ui.js';

let ctx;
export function initRuns(context) { ctx = context; }

export const hasRuns = (event) => finishedRuns(event).length > 0;

/** Bei diesen Arten sagt die gemessene Zeit nichts über die geplante. Haken erst einmal aus. */
const NOT_BY_DEFAULT = ['einlass', 'ende', 'pause'];

// Auswahl auf der Seite, bleibt beim Neuzeichnen erhalten.
let chosen = { run: null, off: null };

const clock = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

function runLabel(event, run) {
  const session = (event.sessions ?? []).find((s) => s.id === run.sessionId);
  return `${fmtDate(run.startedAt)}, ${clock(run.startedAt)} bis ${clock(run.endedAt)} Uhr${session ? ` (${sessionText(event, session)})` : ''}`;
}

function difference(real, planned) {
  if (planned === null) return '<span class="muted">neu</span>';
  const d = real - planned;
  if (Math.abs(d) < 5) return '<span class="muted">passt</span>';
  return `<span class="${d > 0 ? 'run-longer' : 'run-shorter'}">${mmss(Math.abs(d))} ${d > 0 ? 'länger' : 'kürzer'}</span>`;
}

export function sectionRuns(event) {
  const runs = finishedRuns(event);
  if (!runs.length) {
    return '<div class="empty"><p>Noch keine Zeiten.</p><p>Sobald die Regie eine Probe oder Show im Live-Script durchgeschaltet und beendet hat, steht hier, wie lange jeder Baustein wirklich gedauert hat.</p></div>';
  }
  const run = runs.find((r) => r.id === chosen.run) ?? runs[0];
  const times = new Map(runTimes(run).map((t) => [t.cueId, t]));
  if (chosen.run !== run.id || !chosen.off) {
    chosen = { run: run.id, off: new Set(event.cues.filter((c) => NOT_BY_DEFAULT.includes(c.type)).map((c) => c.id)) };
  }
  const edit = ctx.canEdit();
  const running = event.live?.status === 'running';
  const numbers = cueNumbers(event.cues);
  const cues = event.cues.filter((c) => !isSection(c));
  const picked = cues.filter((c) => times.has(c.id) && !chosen.off.has(c.id));
  const row = (cue) => {
    const t = times.get(cue.id);
    const planned = cueSeconds(cue);
    return `
      <tr class="${t ? '' : 'no-time'}" data-cue="${esc(cue.id)}">
        ${edit ? `<td class="run-check">${t ? `<input type="checkbox" data-change="run-cue" aria-label="${esc(cue.title)} übernehmen" ${chosen.off.has(cue.id) ? '' : 'checked'}>` : ''}</td>` : ''}
        <th scope="row"><span class="run-title"><span class="run-num">${numbers.get(cue.id)}</span><span>${esc(cue.title)}${t?.visits > 1 ? ` <span class="muted small">${t.visits}× gespielt</span>` : ''}</span></span></th>
        <td class="mono">${planned === null ? '<span class="muted">offen</span>' : esc(mmss(planned))}</td>
        <td class="mono">${t ? `<strong>${esc(mmss(t.sec))}</strong>` : '<span class="muted">nicht gespielt</span>'}</td>
        <td class="run-diff">${t ? difference(t.sec, planned) : ''}</td>
      </tr>`;
  };
  const total = [...times.values()].reduce((sum, t) => sum + t.sec, 0);
  return `
    <section class="panel runs" id="runs-view" data-event="${esc(event.id)}" data-run="${esc(run.id)}">
      <div class="panel-head"><h2>${esc(runLabel(event, run))}</h2><span class="muted">zusammen ${esc(durationText(total, { short: true }))}</span></div>
      <p class="muted">Die App schreibt mit, wann die Regie weiterschaltet, auch bei der Probe. Hier siehst du, wie lange jeder Baustein wirklich gedauert hat.</p>
      ${runs.length > 1 ? `<label class="run-pick">Anderer Lauf <select data-change="run-pick">${runs.map((r) => `<option value="${esc(r.id)}" ${r === run ? 'selected' : ''}>${esc(runLabel(event, r))}</option>`).join('')}</select></label>` : ''}
      <div class="table-scroll"><table class="run-table">
        <thead><tr>${edit ? '<th class="run-check"><span class="sr-only">Übernehmen</span></th>' : ''}<th scope="col">Baustein</th><th scope="col">Geplant</th><th scope="col">Echt</th><th scope="col">Unterschied</th></tr></thead>
        <tbody>${cues.map(row).join('')}</tbody>
      </table></div>
      ${!edit ? loginHint('Um die Zeiten zu übernehmen,') : running ? '<p class="notice">Gerade läuft das Live-Script. Danach kannst du die Zeiten übernehmen.</p>' : `
      <div class="toolbar">
        <button class="btn primary" data-action="run-apply" ${picked.length ? '' : 'disabled'}>${icon('check')} <span data-run-count>${applyText(picked.length)}</span></button>
        <span class="muted small">Die bisherige Dauer dieser Bausteine wird ersetzt.</span>
      </div>`}
    </section>`;
}

const applyText = (n) => (n ? `${plural(n, 'Zeit', 'Zeiten')} als Dauer übernehmen` : 'Nichts ausgewählt');

registerChanges({
  'run-pick': (el) => { chosen = { run: el.value, off: null }; ctx.render(); },
  'run-cue': (el) => {
    const { cue } = el.closest('[data-cue]').dataset;
    if (el.checked) chosen.off.delete(cue); else chosen.off.add(cue);
    const n = $$('#runs-view [data-change="run-cue"]:checked').length;
    $('#runs-view [data-run-count]').textContent = applyText(n);
    $('#runs-view [data-action="run-apply"]').disabled = !n;
  },
});

registerActions({
  'run-apply': async () => {
    const view = $('#runs-view');
    const cueIds = $$('[data-change="run-cue"]:checked', view).map((el) => el.closest('[data-cue]').dataset.cue);
    await ctx.backend.service.applyRunTimes(view.dataset.event, { runId: view.dataset.run, cueIds });
    toast(`${plural(cueIds.length, 'Zeit', 'Zeiten')} in den Ablauf übernommen`);
  },
});
