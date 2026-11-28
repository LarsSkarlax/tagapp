import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, ConflictError, ValidationError, AuthError, migrate } from '../public/shared/inventory.js';
import {
  sanitizeCue, liveState, liveMarker, blocksFor, nextCueFor, scriptTeams, plannedTimes, totalMinutes, teamHue,
} from '../public/shared/script.js';
import { MemoryStore } from './memory-store.js';

const LARS = { id: 'u1', username: 'lars', displayName: 'Lars', role: 'admin', active: true };
const MIA = { id: 'u2', username: 'mia', displayName: 'Mia', role: 'mitglied', active: true };

async function withScript() {
  const store = new MemoryStore();
  const s = new InventoryService(store, { actor: () => LARS });
  const mia = new InventoryService(store, { actor: () => MIA });
  const ev = await s.createEvent({ title: 'Abiball', date: '2027-06-20' });
  await s.addCue(ev.id, { type: 'einlass', title: 'Einlass', time: '18:30', duration: 30, blocks: [{ team: 'Licht', text: 'Saal 50 %' }, { team: 'Ton', ref: 'Track 1', text: 'Einlassmusik' }] });
  await s.addCue(ev.id, { type: 'moderation', title: 'Begrüßung', duration: 5, notes: 'Schulleitung von links', blocks: [{ team: 'Ton', text: 'Funk 1 auf' }] });
  const event = await s.addCue(ev.id, { type: 'musik', title: 'Band', blocks: [{ team: 'Licht', ref: 'LX 12', text: 'Bühne bunt' }, { team: 'Stage', text: 'Vorhang auf' }] });
  return { s, mia, store, event };
}

test('Live-Script: Bausteine anlegen, prüfen, sortieren', async () => {
  const { s, event } = await withScript();
  assert.deepEqual(event.cues.map((c) => c.title), ['Einlass', 'Begrüßung', 'Band']);
  assert.equal(event.cues[0].blocks[1].ref, 'Track 1');
  assert.ok(event.cues[0].blocks[0].id, 'Blöcke bekommen eine id');
  assert.equal(event.version, 1, 'Die Veranstaltung selbst bleibt unverändert');

  const [a, b, c] = event.cues;
  let e = await s.moveCue(event.id, c.id, 0);
  assert.deepEqual(e.cues.map((x) => x.title), ['Band', 'Einlass', 'Begrüßung']);
  e = await s.addCue(event.id, { title: 'Umbau', type: 'umbau' }, { afterId: c.id });
  assert.equal(e.cues[1].title, 'Umbau');
  e = await s.duplicateCue(event.id, a.id);
  const copy = e.cues[e.cues.findIndex((x) => x.id === a.id) + 1];
  assert.equal(copy.title, 'Einlass');
  assert.notEqual(copy.id, a.id);
  assert.notEqual(copy.blocks[0].id, a.blocks[0].id);
  e = await s.deleteCue(event.id, copy.id);
  assert.equal(e.cues.length, 4);

  // Ändern mit Versionsprüfung je Baustein
  e = await s.updateCue(event.id, b.id, { title: 'Begrüßung Schulleitung' }, 1);
  assert.equal(e.cues.find((x) => x.id === b.id).version, 2);
  assert.equal(e.cues.find((x) => x.id === b.id).blocks.length, 1, 'Blöcke bleiben, wenn sie nicht mitgeschickt werden');
  await assert.rejects(s.updateCue(event.id, b.id, { title: 'alt' }, 1), ConflictError);

  // Prüfungen
  await assert.rejects(s.addCue(event.id, { title: '' }), ValidationError);
  await assert.rejects(s.addCue(event.id, { title: 'X', type: 'quatsch' }), ValidationError);
  await assert.rejects(s.addCue(event.id, { title: 'X', time: '25:00' }), ValidationError);
  await assert.rejects(s.addCue(event.id, { title: 'X', blocks: [{ team: '', text: 'ohne Team' }] }), ValidationError);
  assert.equal(sanitizeCue({ title: 'X', time: '7:05', blocks: [{ team: 'Licht', text: ' ' }] }).time, '07:05');
  assert.deepEqual(sanitizeCue({ title: 'X', blocks: [{ team: 'Licht', text: '' }] }).blocks, [], 'Leere Blöcke fallen weg');

  // Ohne Anmeldung nichts ändern
  const guest = new InventoryService(s.store);
  await assert.rejects(guest.addCue(event.id, { title: 'X' }), AuthError);
  await assert.rejects(guest.liveControl(event.id, { action: 'next' }), AuthError);
});

test('Live-Script: Regie schaltet weiter, doppelte Klicks schalten nicht doppelt', async () => {
  const { s, mia, event } = await withScript();
  const [a, b, c] = event.cues;
  assert.equal(liveState(event).status, 'off');
  assert.equal(liveMarker(event), '');

  let r = await s.liveControl(event.id, { action: 'next', from: '' });
  assert.equal(r.live.status, 'running');
  assert.equal(r.live.cueId, a.id);
  assert.equal(r.live.by.name, 'Lars');
  assert.ok(r.live.startedAt && r.live.cueStartedAt);

  r = await s.liveControl(event.id, { action: 'next', from: a.id });
  assert.equal(r.live.cueId, b.id);
  // Mia hat noch den alten Stand gesehen und klickt auch „weiter“:
  await assert.rejects(mia.liveControl(event.id, { action: 'next', from: a.id }), ConflictError);
  assert.equal((await s.getEvent(event.id)).live.cueId, b.id, 'nicht doppelt weitergeschaltet');

  r = await mia.liveControl(event.id, { action: 'prev', from: b.id });
  assert.equal(r.live.cueId, a.id);
  assert.equal(r.live.by.name, 'Mia');
  r = await s.liveControl(event.id, { action: 'goto', cueId: c.id });
  assert.equal(r.live.cueId, c.id);
  r = await s.liveControl(event.id, { action: 'next', from: c.id });
  assert.equal(r.live.status, 'ended', 'Nach dem letzten Baustein ist Schluss');
  const ended = await s.getEvent(event.id);
  assert.equal(liveMarker(ended), '#ende');
  assert.equal(liveState(ended).current, null);

  r = await s.liveControl(event.id, { action: 'prev', from: '#ende' });
  assert.equal(r.live.cueId, c.id, 'Zurück nach dem Ende = letzter Baustein');
  r = await s.liveControl(event.id, { action: 'reset' });
  assert.equal(r.live.status, 'off');
  assert.ok(r.live.seq > 5, 'Zähler läuft weiter');

  await assert.rejects(s.liveControl(event.id, { action: 'quatsch' }), ValidationError);
  await assert.rejects(s.liveControl(event.id, { action: 'goto', cueId: 'gibtsnicht' }), ValidationError);
  const empty = await s.createEvent({ title: 'Leer' });
  await assert.rejects(s.liveControl(empty.id, { action: 'start' }), ValidationError);

  const history = await s.listHistory({ entityId: event.id });
  const texts = history.map((h) => h.text);
  assert.ok(texts.includes('Live-Script gestartet'));
  assert.ok(texts.includes('Live-Script beendet'));
  assert.ok(!texts.some((t) => /weiter/.test(t)), 'Nicht jeder Klick landet im Verlauf');
});

test('Live-Script: Löschen des aktuellen Bausteins, Ablauf übernehmen', async () => {
  const { s, event } = await withScript();
  const [a, b] = event.cues;
  await s.liveControl(event.id, { action: 'goto', cueId: a.id });
  let e = await s.deleteCue(event.id, a.id);
  assert.equal(e.live.cueId, b.id, 'Die Regie steht danach auf dem nächsten Baustein');

  const other = await s.createEvent({ title: 'Abiball 2028' });
  e = await s.copyScript(other.id, event.id);
  assert.deepEqual(e.cues.map((c) => c.title), ['Begrüßung', 'Band']);
  assert.notEqual(e.cues[0].id, b.id);
  assert.equal(e.live.status, 'off', 'Der Live-Zustand wird nicht mitkopiert');
  await assert.rejects(s.copyScript(other.id, other.id), ValidationError);
});

test('Live-Script: Filter nach Team, nächster Einsatz, Zeiten', async () => {
  const { event } = await withScript();
  const [a, b, c] = event.cues;
  assert.deepEqual(scriptTeams(event), ['Licht', 'Ton', 'Stage']);
  assert.deepEqual(blocksFor(c, ['licht']).map((x) => x.ref), ['LX 12'], 'Groß/klein egal');
  assert.equal(blocksFor(c, []).length, 2, 'Ohne Auswahl alles');
  assert.equal(nextCueFor(event, 0, ['Licht']).cue.id, c.id);
  assert.equal(nextCueFor(event, 0, ['Licht']).distance, 2);
  assert.equal(nextCueFor(event, -1, ['Ton']).cue.id, a.id);
  assert.equal(nextCueFor(event, 2, ['Ton']), null);
  assert.equal(nextCueFor(event, 0, []), null);
  assert.deepEqual(plannedTimes(event.cues), [
    { time: '18:30', estimated: false },
    { time: '19:00', estimated: true },
    { time: '19:05', estimated: true },
  ]);
  assert.equal(totalMinutes(event.cues), 35);
  assert.equal(teamHue('Licht'), teamHue('licht'));
  assert.ok(b);
});

test('Live-Script: ältere Datenstände bekommen leere Felder', () => {
  const data = migrate({ schemaVersion: 5, items: [], events: [{ id: 'e1', title: 'Alt', items: [], returnCheck: { completedAt: null } }] });
  assert.equal(data.schemaVersion, 6);
  assert.deepEqual(data.events[0].cues, []);
  assert.equal(data.events[0].live.status, 'off');
});
