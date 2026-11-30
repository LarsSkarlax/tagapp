import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, ValidationError, migrate } from '../public/shared/inventory.js';
import {
  sanitizeSessions, sessionTitle, sessionsSummary, nextSession, showFor, showAfter, dateRangeText, sessionDays, isNow,
} from '../public/shared/sessions.js';
import { shiftSummary, openRolesText } from '../public/shared/shifts.js';
import { MemoryStore } from './memory-store.js';

const ADMIN = { id: 'u-admin', username: 'admin', displayName: 'Ada Admin', role: 'admin', active: true };

// Musical: 4 Tage Proben, Aufbau, dann 3 Shows an 2 Tagen, Abbau.
const MUSICAL = [
  { id: 's-show3', type: 'show', date: '2027-03-07', time: '15:00', endTime: '17:30' },
  { type: 'probe', date: '2027-03-01', time: '16:00', endTime: '19:00' },
  { type: 'probe', date: '2027-03-02', time: '16:00', endTime: '19:00' },
  { type: 'probe', date: '2027-03-03', time: '16:00', endTime: '19:00' },
  { type: 'aufbau', date: '2027-03-04', time: '08:00', endTime: '15:00' },
  { type: 'probe', date: '2027-03-04', time: '16:00', endTime: '20:00', label: 'Generalprobe' },
  { id: 's-show1', type: 'show', date: '2027-03-06', time: '19:00', endTime: '21:30' },
  { id: 's-show2', type: 'show', date: '2027-03-07', time: '11:00', endTime: '13:30' },
  { type: 'abbau', date: '2027-03-07', time: '17:30' },
  { type: 'probe', date: '' }, // leere Zeile aus dem Formular
];

test('Termine prüfen: sortiert, leere Zeilen weg, Fehler bei Unsinn', () => {
  let n = 0;
  const list = sanitizeSessions(MUSICAL, [], () => `id-${++n}`);
  assert.equal(list.length, 9);
  assert.deepEqual(list.map((s) => `${s.date} ${s.time} ${s.type}`).slice(0, 2), ['2027-03-01 16:00 probe', '2027-03-02 16:00 probe']);
  assert.deepEqual(list.filter((s) => s.type === 'show').map((s) => s.id), ['s-show1', 's-show2', 's-show3']);
  const event = { sessions: list };
  assert.deepEqual(list.filter((s) => s.type === 'show').map((s) => sessionTitle(event, s)), ['Show 1', 'Show 2', 'Show 3']);
  assert.equal(sessionTitle(event, list.find((s) => s.label)), 'Generalprobe');
  assert.equal(sessionTitle(event, list.find((s) => s.type === 'aufbau')), 'Aufbau');
  assert.equal(sessionsSummary(event), 'Aufbau · 4 Proben · 3 Shows · Abbau');
  assert.equal(sessionDays(event).length, 6);
  assert.equal(sanitizeSessions([{ type: 'quatsch', date: '2027-01-01' }])[0].type, 'sonst');
  assert.throws(() => sanitizeSessions([{ date: '1.3.2027' }]), /Datum/);
  assert.throws(() => sanitizeSessions([{ date: '2027-03-01', time: '25:00' }]), /Uhrzeit/);
});

test('Welcher Termin ist dran? Welche Show startet das Live-Script?', () => {
  const event = { sessions: sanitizeSessions(MUSICAL) };
  assert.equal(nextSession(event, '2027-02-20').date, '2027-03-01');
  assert.equal(nextSession(event, '2027-03-04', '12:00').type, 'aufbau');
  assert.ok(isNow(nextSession(event, '2027-03-04', '12:00'), '2027-03-04', '12:00'));
  assert.equal(nextSession(event, '2027-03-04', '15:30').label, 'Generalprobe');
  assert.equal(nextSession(event, '2027-03-08'), null);
  assert.equal(showFor(event, '2027-03-01', '10:00').id, 's-show1');
  assert.equal(showFor(event, '2027-03-07', '12:00').id, 's-show2');
  assert.equal(showFor(event, '2027-03-07', '14:00').id, 's-show3');
  assert.equal(showFor(event, '2027-04-01', '10:00').id, 's-show3', 'danach: die letzte Show');
  assert.equal(showAfter(event, { id: 's-show1' }).id, 's-show2');
  assert.equal(showAfter(event, { id: 's-show3' }), null);
  assert.equal(dateRangeText({ date: '2027-03-01', endDate: '2027-03-07' }), '1.–7.3.');
  assert.equal(dateRangeText({ date: '2027-02-27', endDate: '2027-03-02' }), '27.2.–2.3.');
});

async function world() {
  const store = new MemoryStore();
  return { store, admin: new InventoryService(store, { actor: () => ADMIN }) };
}

test('Mehrtägige Veranstaltung: Datum folgt den Terminen, kleine bleiben wie bisher', async () => {
  const { admin } = await world();
  const small = await admin.createEvent({ title: 'Elternabend', date: '2027-01-10', time: '19:00' });
  assert.deepEqual([small.date, small.time, small.endDate, small.sessions], ['2027-01-10', '19:00', '', []]);

  const musical = await admin.createEvent({ title: 'Musical', date: '2026-01-01', sessions: MUSICAL });
  assert.equal(musical.date, '2027-03-01', 'Datum = erster Termin');
  assert.equal(musical.time, '16:00');
  assert.equal(musical.endDate, '2027-03-07');
  assert.equal(musical.sessions.length, 9);

  // Termine wieder entfernen → wieder eine einfache Veranstaltung.
  const plain = await admin.updateEvent(musical.id, { sessions: [], date: '2027-03-06', time: '19:00' }, musical.version);
  assert.deepEqual([plain.date, plain.time, plain.endDate], ['2027-03-06', '19:00', '']);
});

test('Rollen je Termin: „Licht (Show 2)“, fällt mit dem Termin weg', async () => {
  const { admin } = await world();
  const event = await admin.createEvent({
    title: 'Musical', sessions: MUSICAL,
    shifts: [
      { role: 'Licht', needed: 1 },
      { role: 'Auf-/Abbau', needed: 4, sessionId: MUSICAL.find((s) => s.id === 's-show1') && 's-show1' },
      { role: 'Licht', needed: 1, sessionId: 's-show2' },
      { role: 'Ton', needed: 1, sessionId: 'gibt-es-nicht' },
    ],
  });
  assert.deepEqual(event.shifts.map((s) => [s.role, s.sessionId]), [['Licht', null], ['Auf-/Abbau', 's-show1'], ['Licht', 's-show2']]);
  assert.equal(openRolesText(event), '1× Licht, 4× Auf-/Abbau (Show 1), 1× Licht (Show 2)');
  assert.equal(shiftSummary(event).needed, 6);
  await assert.rejects(admin.createEvent({ title: 'X', sessions: MUSICAL, shifts: [{ role: 'Licht', sessionId: 's-show1' }, { role: 'licht', sessionId: 's-show1' }] }), /doppelt/);

  const lichtShow2 = event.shifts[2];
  await admin.joinShift(event.id, lichtShow2.id);
  const fresh = await admin.getEvent(event.id);
  const updated = await admin.updateEvent(event.id, { sessions: fresh.sessions.filter((s) => s.id !== 's-show2') }, fresh.version);
  assert.deepEqual(updated.shifts.map((s) => s.role), ['Licht', 'Auf-/Abbau'], 'Rolle von Show 2 ist mit der Show weg');
});

test('Live-Script je Show: startet für die gewählte bzw. nächste Show', async () => {
  const { admin } = await world();
  const event = await admin.createEvent({ title: 'Musical', sessions: MUSICAL });
  await admin.addCue(event.id, { title: 'Ouvertüre' });
  await admin.addCue(event.id, { title: 'Finale' });

  let r = await admin.liveControl(event.id, { action: 'start', sessionId: 's-show2' });
  assert.equal(r.live.sessionId, 's-show2');
  let e = await admin.getEvent(event.id);
  assert.ok(e.sessions.find((s) => s.id === 's-show2').liveAt, 'Show 2 ist als gespielt vermerkt');
  assert.match((await admin.listHistory({ limit: 1 }))[0].text, /Show 2/);

  await admin.liveControl(event.id, { action: 'stop' });
  r = await admin.liveControl(event.id, { action: 'reset', sessionId: 's-show3' });
  assert.equal(r.live.status, 'off');
  assert.equal(r.live.sessionId, 's-show3');
  r = await admin.liveControl(event.id, { action: 'start' });
  assert.equal(r.live.sessionId, 's-show3', 'die vorbereitete Show bleibt');

  await assert.rejects(admin.liveControl(event.id, { action: 'next', sessionId: 'probe-xy' }), ValidationError);

  // Ohne Auswahl: Die App nimmt selbst eine Show.
  await admin.liveControl(event.id, { action: 'reset' });
  r = await admin.liveControl(event.id, { action: 'start' });
  assert.ok(['s-show1', 's-show2', 's-show3'].includes(r.live.sessionId));
  e = await admin.getEvent(event.id);
  assert.equal(e.live.sessionId, r.live.sessionId);
});

test('Migration: ältere Veranstaltungen bekommen leere Termine', () => {
  const data = migrate({ schemaVersion: 7, events: [{ id: 'e1', title: 'Alt', date: '2026-05-01', items: [], shifts: [{ id: 'x', role: 'Licht', needed: 1, people: [] }] }] });
  assert.deepEqual(data.events[0].sessions, []);
  assert.equal(data.events[0].endDate, '');
  assert.equal(data.events[0].shifts[0].sessionId, null);
});
