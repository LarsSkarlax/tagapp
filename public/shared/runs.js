/**
 * Zeitprotokoll: Wann lief welcher Baustein wirklich?
 *
 *   event.runs = [{ id, startedAt, endedAt, sessionId,
 *                   log: [{ cueId, title, at, timerAt? }] }]
 *
 * Die Regie muss dafür nichts tun: Jeder Wechsel im Live-Script wird
 * mitgeschrieben (recordRun, aufgerufen von liveControl in inventory.js).
 * `cueId: null` ist eine Pause (Live-Script beendet und dann doch weiter).
 * Nach der Probe lassen sich die echten Zeiten als Dauer in den Ablauf
 * übernehmen (views/runs.js, applyRunTimes in inventory.js).
 *
 * Bewusst nicht in `event.live`: Das geht bei jedem Klick an alle Geräte.
 */

export const MAX_RUNS = 20;
const MAX_LOG = 1000;
/** Kürzer lief kein echter Baustein: Da hat die Regie nur durchgeschaltet. */
export const SHORT_VISIT_SEC = 5;

/** Schreibt einen Klick der Regie mit. `before`/`live`: Live-Zustand davor und danach. */
export function recordRun(event, before, live, { action, ts }) {
  event.runs ??= [];
  const runs = event.runs;
  if (live.status === 'running') {
    let run = runs.find((r) => r.id === live.startedAt);
    if (!run) {
      run = { id: live.startedAt, startedAt: live.startedAt, endedAt: null, sessionId: live.sessionId ?? null, log: [] };
      runs.push(run);
    }
    run.endedAt = null;
    run.sessionId = live.sessionId ?? null;
    const last = run.log.at(-1);
    if (last?.cueId !== live.cueId) {
      if (run.log.length < MAX_LOG) run.log.push({ cueId: live.cueId, title: event.cues.find((c) => c.id === live.cueId)?.title ?? '', at: ts });
    } else if (action === 'timer') last.timerAt = ts;
  } else if (before.status === 'running') {
    const run = runs.find((r) => r.id === before.startedAt);
    if (run) {
      run.endedAt = ts;
      if (run.log.at(-1)?.cueId) run.log.push({ cueId: null, title: '', at: ts });
    }
  }
  // Kurz angetippt und wieder zurückgesetzt ist kein Lauf. Nur die letzten behalten.
  event.runs = runs.filter((r) => r.id === live.startedAt || runTimes(r).length).slice(-MAX_RUNS);
}

/** Beendete Läufe mit brauchbaren Zeiten, der neueste zuerst. */
export const finishedRuns = (event) => (event.runs ?? []).filter((r) => r.endedAt && runTimes(r).length).reverse();

const seconds = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 1000);

/**
 * Echte Dauer je Baustein: [{ cueId, title, sec, visits }], in der Reihenfolge des Laufs.
 * - Beim Durchschalten nur kurz berührte Bausteine zählen nicht.
 * - Kurz weg und wieder da (vertippt) zählt als ein Durchgang.
 * - Mehrmals gespielt (Probe): der letzte Durchgang, außer er war nur ein
 *   Bruchteil des längsten (dann wurde er abgebrochen).
 */
export function runTimes(run) {
  const log = run.log ?? [];
  const visits = [];
  log.forEach((entry, i) => {
    const end = log[i + 1]?.at ?? run.endedAt;
    if (!end) return;
    if (seconds(entry.at, end) < SHORT_VISIT_SEC) return;
    const last = visits.at(-1);
    if (last && last.cueId === entry.cueId) { last.end = end; return; }
    visits.push({ cueId: entry.cueId, title: entry.title, start: entry.timerAt ?? entry.at, end });
  });
  const byCue = new Map();
  for (const v of visits) {
    if (!v.cueId) continue;
    const sec = seconds(v.start, v.end);
    if (sec < 1) continue;
    const old = byCue.get(v.cueId) ?? { cueId: v.cueId, title: v.title, all: [] };
    old.all.push(sec);
    byCue.set(v.cueId, old);
  }
  return [...byCue.values()].map(({ cueId, title, all }) => {
    const longest = Math.max(...all);
    return { cueId, title, sec: all.findLast((s) => s >= longest / 2), visits: all.length };
  });
}
