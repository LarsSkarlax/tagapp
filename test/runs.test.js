import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordRun, runTimes, finishedRuns, MAX_RUNS } from '../public/shared/runs.js';
import { applyLiveAction, emptyLive, readyState } from '../public/shared/script.js';
import { InventoryService } from '../public/shared/inventory.js';
import { MemoryStore } from './memory-store.js';

const at = (sec) => new Date(Date.parse('2026-12-24T18:00:00Z') + sec * 1000).toISOString();
const show = () => ({
  live: emptyLive(),
  cues: ['a', 'b', 'c'].map((id) => ({ id, type: 'programm', title: id.toUpperCase(), blocks: [], lines: [] })),
});
/** Spielt Klicks der Regie nach: [[Sekunde, Aktion, cueId?], …] */
function play(event, clicks) {
  for (const [sec, action, cueId] of clicks) {
    const live = applyLiveAction(event, { action, cueId }, { ts: at(sec), by: null });
    recordRun(event, event.live, live, { action, ts: at(sec) });
    event.live = live;
  }
  return event;
}
const times = (run) => Object.fromEntries(runTimes(run).map((t) => [t.cueId, t.sec]));

test('Zeitprotokoll: ein Durchlauf von vorn bis hinten', () => {
  const e = play(show(), [[0, 'next'], [60, 'next'], [150, 'next'], [180, 'next']]);
  const [run] = finishedRuns(e);
  assert.deepEqual(times(run), { a: 60, b: 90, c: 30 });
  assert.equal(run.endedAt, at(180));
});

test('Zeitprotokoll: vertippt, durchgeschaltet, Zeit neu gestartet', () => {
  // Nach 60 s aus Versehen weiter und gleich zurück: A lief trotzdem 100 s.
  const slip = play(show(), [[0, 'next'], [60, 'next'], [62, 'prev'], [100, 'next'], [160, 'stop']]);
  assert.deepEqual(times(finishedRuns(slip)[0]), { a: 100, b: 60 });
  // Direkt zu C gesprungen, dort die Musik erst nach 10 s gestartet.
  const jump = play(show(), [[0, 'next'], [2, 'next'], [4, 'next'], [14, 'timer'], [74, 'next']]);
  assert.deepEqual(times(finishedRuns(jump)[0]), { c: 60 });
});

test('Zeitprotokoll: mehrmals geprobt, der letzte vollständige Durchgang zählt', () => {
  const e = play(show(), [[0, 'next'], [100, 'goto', 'b'], [140, 'goto', 'a'], [220, 'goto', 'b'], [230, 'stop']]);
  assert.deepEqual(times(finishedRuns(e)[0]), { a: 80, b: 40 }, 'der abgebrochene zweite Durchgang von B zählt nicht');
});

test('Zeitprotokoll: nach dem Ende doch weiter, Pause zählt nicht mit', () => {
  const e = play(show(), [[0, 'next'], [60, 'next'], [120, 'next'], [180, 'next'], [600, 'prev'], [640, 'next']]);
  assert.equal(e.runs.length, 1);
  assert.deepEqual(times(finishedRuns(e)[0]), { a: 60, b: 60, c: 40 });
});

test('Zeitprotokoll: Zurücksetzen beendet den Lauf, angetippte Läufe bleiben nicht liegen', () => {
  const e = play(show(), [[0, 'next'], [60, 'next'], [120, 'reset']]);
  assert.deepEqual(times(finishedRuns(e)[0]), { a: 60, b: 60 });
  play(e, [[200, 'next'], [201, 'reset']]);
  play(e, [[300, 'next'], [301, 'reset']]);
  assert.equal(e.runs.length, 1);
  for (let i = 0; i < MAX_RUNS + 5; i++) play(e, [[1000 + i * 100, 'next'], [1050 + i * 100, 'stop'], [1051 + i * 100, 'reset']]);
  assert.equal(e.runs.length, MAX_RUNS);
});

async function service() {
  const store = new MemoryStore();
  let user = null;
  const s = new InventoryService(store, { actor: () => user });
  ({ user } = await s.setupFirstAdmin({ displayName: 'Mia', username: 'mia', password: 'geheim123' }));
  const event = await s.createEvent({ title: 'Konzert' });
  for (const [title, team] of [['Anfang', 'Licht'], ['Lied', 'Ton']]) await s.addCue(event.id, { type: 'programm', title, blocks: [{ team, text: 'x' }] });
  return { s, store, id: event.id, as: (u) => { user = u; }, admin: user };
}

test('Echte Zeiten als Dauer übernehmen: nur ausgewählte Bausteine', async () => {
  const { s, store, id } = await service();
  await s.liveControl(id, { action: 'next' });
  await s.liveControl(id, { action: 'next' });
  await assert.rejects(() => s.applyRunTimes(id, { runId: 'x', cueIds: ['y'] }), /Während die Show läuft/);
  await s.liveControl(id, { action: 'stop' });
  // Die Uhr zurückdrehen, statt im Test zu warten.
  const { runs, cues } = store.data.events[0];
  [0, 125, 185].forEach((sec, i) => { runs[0].log[i].at = at(sec); });
  runs[0].endedAt = at(185);
  const e = await s.applyRunTimes(id, { runId: runs[0].id, cueIds: [cues[0].id] });
  assert.equal(e.cues[0].durationSec, 125);
  assert.equal(e.cues[0].duration, 3);
  assert.equal(e.cues[0].version, 2);
  assert.equal(e.cues[1].duration, null);
  await assert.rejects(() => s.applyRunTimes(id, { runId: runs[0].id, cueIds: ['gibt-es-nicht'] }), /keine Zeiten/);
});

test('Bereit melden: zählt je Team, gilt bis zum Start der nächsten Show', async () => {
  const { s, id, as, admin } = await service();
  const res = await s.setReady(id, { team: 'licht' });
  assert.equal(res.full, false);
  await s.setReady(id, { team: 'Licht' });
  let e = await s.getEvent(id);
  assert.equal(e.live.ready.length, 1, 'zweimal Licht ist einmal Licht');
  assert.equal(e.live.ready[0].by.name, 'Mia');
  assert.deepEqual(readyState(e).missing, ['Ton']);
  assert.deepEqual(readyState(e, { extra: ['Mikros'] }).missing, ['Ton', 'Mikros']);
  assert.deepEqual(readyState(e, { nowMs: Date.now() + 13 * 3600 * 1000 }).missing, ['Licht', 'Ton'], 'gestern bereit zählt heute nicht');
  await s.setReady(id, { team: 'Licht', ready: false });
  assert.equal((await s.getEvent(id)).live.ready.length, 0);
  await s.setReady(id, { team: 'Ton' });
  await s.liveControl(id, { action: 'next' });
  await assert.rejects(() => s.setReady(id, { team: 'Licht' }), /läuft schon/);
  await s.liveControl(id, { action: 'reset' });
  e = await s.getEvent(id);
  assert.deepEqual(e.live.ready, []);
  as({ ...admin, role: 'gast' });
  await assert.rejects(() => s.setReady(id, { team: 'Licht' }), /Gast/);
});
