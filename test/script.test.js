import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, ConflictError, ValidationError, AuthError, ForbiddenError, migrate } from '../public/shared/inventory.js';
import {
  sanitizeCue, liveState, liveMarker, blocksFor, nextCueFor, scriptTeams, plannedTimes, totalMinutes, teamHue,
  parseScript, formatScript, cueNumbers, scriptRoles, groupBySection, nextLineFor,
} from '../public/shared/script.js';
import { MemoryStore } from './memory-store.js';

const LARS = { id: 'u1', username: 'lars', displayName: 'Lars', role: 'admin', active: true };
const MIA = { id: 'u2', username: 'mia', displayName: 'Mia', role: 'mitglied', active: true, regie: true };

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

test('Live-Script: Regie nur für Admins und Mitglieder mit Regie-Recht', async () => {
  const { store, event } = await withScript();
  const ben = new InventoryService(store, { actor: () => ({ ...MIA, id: 'u3', displayName: 'Ben', regie: false }) });
  const lehrer = new InventoryService(store, { actor: () => ({ ...MIA, id: 'u4', displayName: 'Frau K.', role: 'gast', regie: true }) });
  await assert.rejects(ben.liveControl(event.id, { action: 'next', from: '' }), ForbiddenError);
  await assert.rejects(lehrer.liveControl(event.id, { action: 'next', from: '' }), ForbiddenError, 'Gäste nie, auch nicht mit Häkchen');
  // Den Ablauf bearbeiten darf Ben trotzdem, ein Gast nicht.
  await ben.addCue(event.id, { title: 'Zugabe' });
  await assert.rejects(lehrer.addCue(event.id, { title: 'X' }), ForbiddenError);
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
  assert.equal(data.schemaVersion, 7);
  assert.deepEqual(data.events[0].cues, []);
  assert.equal(data.events[0].live.status, 'off');
});

test('Textbuch: aus Text lesen und wieder schreiben', () => {
  const lines = parseScript(`ROMEO: Doch still, was schimmert
durch das Fenster dort?

(Julia erscheint auf dem Balkon.)
@Licht (LX 14): Mondlicht
@Ton: Grillen leise
JULIA: Ach, Romeo!
Um 19:30 beginnt die Pause
[Vorhang]`);
  assert.deepEqual(lines.map((l) => l.kind), ['dialog', 'direction', 'tech', 'tech', 'dialog', 'direction']);
  assert.equal(lines[0].speaker, 'ROMEO');
  assert.equal(lines[0].text, 'Doch still, was schimmert\ndurch das Fenster dort?', 'Folgezeilen gehören zum Text');
  assert.equal(lines[1].text, 'Julia erscheint auf dem Balkon.');
  assert.deepEqual([lines[2].team, lines[2].ref, lines[2].text], ['Licht', 'LX 14', 'Mondlicht']);
  assert.deepEqual([lines[3].team, lines[3].ref], ['Ton', '']);
  assert.equal(lines[4].text, 'Ach, Romeo!\nUm 19:30 beginnt die Pause', 'Uhrzeit ist kein Rollenname');
  assert.equal(lines[5].text, 'Vorhang');
  assert.deepEqual(parseScript(formatScript(lines)).map((l) => [l.kind, l.speaker, l.team, l.ref, l.text]),
    lines.map((l) => [l.kind, l.speaker, l.team, l.ref, l.text]), 'Hin und zurück ergibt dasselbe');
});

test('Theater: Akte, Szenen mit Text, Regie geht Zeile für Zeile', async () => {
  const store = new MemoryStore();
  const s = new InventoryService(store, { actor: () => LARS });
  const ev = await s.createEvent({ title: 'Romeo und Julia' });
  await s.addCue(ev.id, { type: 'abschnitt', title: '1. Akt', time: '19:00', blocks: [{ team: 'Licht', text: 'x' }], scriptText: 'A: b' });
  await s.addCue(ev.id, { type: 'szene', title: 'Szene 1', scriptText: 'ROMEO: Hallo\n@Licht (LX 1): an\nJULIA: Tschüss' });
  await s.addCue(ev.id, { type: 'abschnitt', title: '2. Akt' });
  let e = await s.addCue(ev.id, { type: 'szene', title: 'Szene 2', scriptText: 'JULIA: Wieder da\n(Ende)' });
  const [akt1, sz1, akt2, sz2] = e.cues;
  assert.deepEqual([akt1.time, akt1.blocks, akt1.lines], ['', [], []], 'Ein Akt hat keine Zeit, Anweisungen oder Text');
  assert.equal(sz1.lines.length, 3);
  assert.deepEqual([...cueNumbers(e.cues).values()], [null, 1, null, 2]);
  assert.deepEqual(scriptRoles(e), ['JULIA', 'ROMEO']);
  assert.deepEqual(scriptTeams(e), ['Licht']);
  assert.equal(groupBySection(e.cues).length, 2);

  // Start springt über den Akt zur ersten Szene
  let r = await s.liveControl(ev.id, { action: 'next', from: '' });
  assert.equal(r.live.cueId, sz1.id);
  e = await s.getEvent(ev.id);
  let st = liveState(e);
  assert.equal(st.number, 1);
  assert.equal(st.total, 2);
  assert.equal(st.section.id, akt1.id);
  assert.equal(st.next.id, sz2.id, 'Als Nächstes: Szene 2 (der 2. Akt wird übersprungen)');
  assert.equal(st.lineIndex, -1);

  r = await s.liveControl(ev.id, { action: 'nextLine', from: sz1.id, fromLine: '' });
  assert.equal(r.live.lineId, sz1.lines[0].id);
  await assert.rejects(s.liveControl(ev.id, { action: 'nextLine', from: sz1.id, fromLine: '' }), ConflictError, 'Doppelt gedrückt');
  r = await s.liveControl(ev.id, { action: 'line', lineId: sz1.lines[2].id });
  assert.equal(r.live.lineId, sz1.lines[2].id);
  r = await s.liveControl(ev.id, { action: 'nextLine' });
  assert.equal(r.live.lineId, sz1.lines[2].id, 'Am Ende der Szene bleibt es bei der letzten Zeile');
  e = await s.getEvent(ev.id);
  assert.equal(nextLineFor(e, ['julia']).cue.id, sz2.id, 'Julias nächster Text kommt in Szene 2');
  assert.equal(nextLineFor(e, ['Romeo']), null);

  // Text während der Show ändern: die Stelle bleibt erhalten
  e = await s.updateCue(ev.id, sz1.id, { scriptText: 'ROMEO: Hallo\n@Licht (LX 1): an\nJULIA: Tschüss\nROMEO: Neu' });
  assert.equal(e.cues[1].lines[2].id, sz1.lines[2].id);
  assert.equal(liveState(e).line.text, 'Tschüss');

  r = await s.liveControl(ev.id, { action: 'next', from: sz1.id });
  assert.equal(r.live.cueId, sz2.id);
  assert.equal(r.live.lineId, null, 'Neue Szene beginnt oben');
  r = await s.liveControl(ev.id, { action: 'prev', from: sz2.id });
  assert.equal(r.live.cueId, sz1.id, 'Zurück überspringt den Akt');
  r = await s.liveControl(ev.id, { action: 'goto', cueId: akt2.id });
  assert.equal(r.live.cueId, sz2.id, 'Springen zu einem Akt = dessen erste Szene');
  r = await s.liveControl(ev.id, { action: 'next', from: sz2.id });
  assert.equal(r.live.status, 'ended');

  // Kopieren nimmt das Textbuch mit
  e = await s.duplicateCue(ev.id, sz1.id);
  const copy = e.cues[2];
  assert.equal(copy.lines.length, 4);
  assert.notEqual(copy.lines[0].id, sz1.lines[0].id);
  await assert.rejects(s.addCue(ev.id, { title: 'X', lines: [{ kind: 'dialog', speaker: '', text: 'ohne Rolle' }] }), ValidationError);
});
