import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InventoryService, ConflictError, ValidationError, AuthError, ForbiddenError, migrate } from '../public/shared/inventory.js';
import {
  sanitizeCue, liveState, liveMarker, blocksFor, nextCueFor, scriptTeams, plannedTimes, totalMinutes, teamHue,
  parseScript, formatScript, cueNumbers, scriptRoles, groupBySection,
  parseDuration, durationText, formatDurationInput, cueSeconds, cueEndsAt, startsAt, totalSeconds,
  cueColorValue, cueColors,
  sanitizeGroups, scriptGroups, nextGroupCue, stageLinePosition,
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

test('Live-Script: Bausteine ziehen, ein Akt nimmt seine Bausteine mit', async () => {
  const { s, event } = await withScript();
  const [einlass, begruessung, band] = event.cues;
  const titles = (e) => e.cues.map((c) => c.title).join(' ');
  assert.equal(titles(await s.moveCue(event.id, band.id, { beforeId: einlass.id })), 'Band Einlass Begrüßung');
  assert.equal(titles(await s.moveCue(event.id, band.id, { beforeId: begruessung.id })), 'Einlass Band Begrüßung');
  assert.equal(titles(await s.moveCue(event.id, einlass.id, { beforeId: null })), 'Band Begrüßung Einlass');
  assert.equal(titles(await s.moveCue(event.id, band.id, { beforeId: begruessung.id })), 'Band Begrüßung Einlass', 'schon dort');
  assert.equal(titles(await s.moveCue(event.id, band.id, { beforeId: band.id })), 'Band Begrüßung Einlass');

  const id = (e, title) => e.cues.find((c) => c.title === title).id;
  let e = await s.addCue(event.id, { type: 'abschnitt', title: 'Akt1' }, { afterId: band.id });
  e = await s.addCue(event.id, { type: 'abschnitt', title: 'Akt2' });
  e = await s.addCue(event.id, { type: 'szene', title: 'Szene' });
  assert.equal(titles(e), 'Band Akt1 Begrüßung Einlass Akt2 Szene');
  e = await s.moveCue(event.id, id(e, 'Akt1'), { beforeId: null, withSection: true });
  assert.equal(titles(e), 'Band Akt2 Szene Akt1 Begrüßung Einlass');
  e = await s.moveCue(event.id, id(e, 'Akt1'), { beforeId: id(e, 'Akt2'), withSection: true });
  assert.equal(titles(e), 'Band Akt1 Begrüßung Einlass Akt2 Szene');
  e = await s.moveCue(event.id, id(e, 'Akt1'), { beforeId: id(e, 'Einlass'), withSection: true });
  assert.equal(titles(e), 'Band Akt1 Begrüßung Einlass Akt2 Szene', 'nicht in sich selbst hinein');
  const [log] = await s.listHistory({ entityId: event.id, limit: 1 });
  assert.match(log.text, /„Akt1“ mit 2 Bausteinen verschoben/);
  await assert.rejects(s.moveCue(event.id, band.id, { beforeId: 'weg' }), /gerade geändert/);
});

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

test('Dauer: Minuten oder Minuten:Sekunden', () => {
  const cases = {
    5: 300, '5': 300, '5 Min.': 300, '3:42': 222, '3.42': 222, '3,42': 222, "3'42": 222, '1,5': 90, '0:45': 45,
    '45 s': 45, '90 Sek.': 90, '3 min 42 s': 222, '3m42s': 222, '1:05:30': 3930, '1:30 h': 5400, '2 h': 7200, '': null,
  };
  for (const [input, sec] of Object.entries(cases)) assert.equal(parseDuration(input), sec, `„${input}“`);
  assert.equal(parseDuration(null), null);
  for (const bad of ['lang', '3:75', '-2', '1441', '25 h']) assert.equal(parseDuration(bad), undefined, `„${bad}“ ist Unsinn`);
  assert.equal(durationText(222), '3:42 Min.');
  assert.equal(durationText(300), '5 Min.');
  assert.equal(durationText(45), '45 Sek.');
  assert.equal(durationText(222, { short: true }), '3:42');
  assert.equal(durationText(300, { short: true }), '5′');
  assert.equal(formatDurationInput(222), '3:42');
  assert.equal(formatDurationInput(300), '5');
  assert.equal(formatDurationInput(null), '');

  const song = sanitizeCue({ type: 'musik', title: 'Tanz-AG', duration: '3:42' }, () => 'x');
  assert.equal(song.duration, 4, 'Für ältere App-Versionen: aufgerundete Minuten');
  assert.equal(song.durationSec, 222);
  assert.equal(cueSeconds(song), 222);
  const plain = sanitizeCue({ title: 'Rede', duration: '5' }, () => 'x');
  assert.equal(plain.duration, 5);
  assert.equal(plain.durationSec, null, 'Ganze Minuten brauchen keine Sekunden');
  assert.equal(cueSeconds({ duration: 5 }), 300, 'Alte Bausteine ohne durationSec');
  assert.equal(sanitizeCue({ title: 'Video', durationSec: 95 }, () => 'x').durationSec, 95);
  assert.throws(() => sanitizeCue({ title: 'X', duration: 'lang' }, () => 'x'), /Minuten:Sekunden/);
  assert.throws(() => sanitizeCue({ title: 'X', durationSec: 1.5 }, () => 'x'), /Dauer/);
  assert.equal(sanitizeCue({ type: 'abschnitt', title: '1. Akt', duration: '3:42' }, () => 'x').durationSec, null);
});

test('Dauer: sekundengenau in Planung, Restzeit und „beginnt in“', async () => {
  const store = new MemoryStore();
  const s = new InventoryService(store, { actor: () => LARS });
  const ev = await s.createEvent({ title: 'Weihnachtsfeier' });
  await s.addCue(ev.id, { type: 'moderation', title: 'Begrüßung', time: '19:00', duration: '2:30' });
  await s.addCue(ev.id, { type: 'musik', title: 'Tanz 1', duration: '3:42' });
  await s.addCue(ev.id, { type: 'abschnitt', title: 'Teil 2' });
  await s.addCue(ev.id, { type: 'video', title: 'Film', duration: '1:15' });
  let event = await s.addCue(ev.id, { type: 'rede', title: 'Schulleitung' });
  assert.deepEqual(plannedTimes(event.cues).map((t) => t.time), ['19:00', '19:03', '', '19:06', '19:07']);
  assert.equal(totalSeconds(event.cues), 150 + 222 + 75);
  assert.equal(totalMinutes(event.cues), 7);

  const [begr, tanz, , film, rede] = event.cues;
  assert.equal(cueEndsAt(event), null, 'Vor dem Start keine Restzeit');
  await s.liveControl(event.id, { action: 'goto', cueId: tanz.id });
  event = await s.getEvent(event.id);
  const t0 = Date.parse(event.live.cueStartedAt);
  assert.equal(cueEndsAt(event), t0 + 222000);
  assert.equal(startsAt(event, 3), t0 + 222000, 'Der Abschnitt dazwischen zählt nicht');
  assert.equal(startsAt(event, 4), t0 + 222000 + 75000);
  assert.equal(startsAt(event, 1), null, 'Nur für spätere Bausteine');

  // Musik erst später gestartet: Zeit neu zählen
  await new Promise((r) => { setTimeout(r, 5); });
  const live = (await s.liveControl(event.id, { action: 'timer' })).live;
  assert.equal(live.cueId, tanz.id, 'Bleibt beim selben Baustein');
  assert.ok(Date.parse(live.cueStartedAt) > t0);

  // Ohne Dauer keine Restzeit, und danach kein „beginnt in“
  await s.liveControl(event.id, { action: 'goto', cueId: rede.id });
  assert.equal(cueEndsAt(await s.getEvent(event.id)), null);
  await s.liveControl(event.id, { action: 'goto', cueId: begr.id });
  assert.equal(startsAt(await s.getEvent(event.id), 4), Date.parse((await s.getEvent(event.id)).live.cueStartedAt) + (150 + 222 + 75) * 1000);

  // Neue Dauer im Dialog ersetzt die sekundengenaue
  event = await s.updateCue(event.id, film.id, { duration: '2' }, film.version);
  const changed = event.cues.find((c) => c.id === film.id);
  assert.equal(cueSeconds(changed), 120);
  assert.equal(changed.durationSec, null);
  event = await s.updateCue(event.id, film.id, { title: 'Film (neu)' }, changed.version);
  assert.equal(cueSeconds(event.cues.find((c) => c.id === film.id)), 120, 'Andere Änderungen behalten die Dauer');
  event = await s.updateCue(event.id, tanz.id, { title: 'Tanz 1 – Jazzdance' }, tanz.version);
  assert.equal(cueSeconds(event.cues.find((c) => c.id === tanz.id)), 222);
});

test('Farbe: wird geprüft und vereinheitlicht, Akte vererben ihre Farbe', () => {
  assert.equal(cueColorValue(''), '');
  assert.equal(cueColorValue(undefined), '');
  assert.equal(cueColorValue('#ABC'), '#aabbcc');
  assert.equal(cueColorValue('3B82F6'), '#3b82f6');
  assert.throws(() => cueColorValue('rot'), /Farbe/);
  assert.throws(() => cueColorValue('#12345g'), /Farbe/);
  assert.equal(sanitizeCue({ title: 'A', color: '#E11D48' }).color, '#e11d48');
  assert.equal(sanitizeCue({ title: 'A' }).color, '');
  assert.equal(sanitizeCue({ type: 'abschnitt', title: '1. Akt', color: '#22c55e' }).color, '#22c55e');

  const cues = [
    { id: 'a', type: 'programm', title: 'Einlass', color: '' },
    { id: 's1', type: 'abschnitt', title: '1. Akt', color: '#22c55e' },
    { id: 'b', type: 'szene', title: 'Szene 1', color: '' },
    { id: 'c', type: 'szene', title: 'Szene 2', color: '#e11d48' },
    { id: 's2', type: 'abschnitt', title: '2. Akt', color: '' },
    { id: 'd', type: 'szene', title: 'Szene 3' },
  ];
  const colors = cueColors(cues);
  assert.equal(colors.has('a'), false);
  assert.equal(colors.get('b'), '#22c55e', 'erbt vom Akt');
  assert.equal(colors.get('c'), '#e11d48', 'eigene Farbe geht vor');
  assert.equal(colors.has('d'), false, 'neuer Akt ohne Farbe beendet die Vererbung');
});

test('Farbe: bleibt beim Bearbeiten ohne Farbfeld erhalten und lässt sich entfernen', async () => {
  const svc = new InventoryService(new MemoryStore(), { actor: () => LARS });
  const ev = await svc.createEvent({ title: 'Show' });
  let event = await svc.addCue(ev.id, { title: 'Tanz', color: '#8b5cf6' });
  let cue = event.cues[0];
  assert.equal(cue.color, '#8b5cf6');
  event = await svc.updateCue(ev.id, cue.id, { notes: 'Nebel' }, cue.version);
  cue = event.cues[0];
  assert.equal(cue.color, '#8b5cf6');
  event = await svc.updateCue(ev.id, cue.id, { color: '' }, cue.version);
  assert.equal(event.cues[0].color, '');
  await assert.rejects(svc.addCue(ev.id, { title: 'X', color: 'blau' }), ValidationError);
});

test('Regie geht im Textbuch nur durch Text und Regieanweisungen, nicht durch Technik-Zeilen', async () => {
  const svc = new InventoryService(new MemoryStore(), { actor: () => LARS });
  const ev = await svc.createEvent({ title: 'Theater' });
  const e = await svc.addCue(ev.id, { type: 'szene', title: 'Szene 1', scriptText: '@Licht (LX 1): an\nROMEO: Hallo\n@Ton: Glocke\n@Licht: Mond\n(Julia kommt.)\nJULIA: Tschüss\n@Licht: aus' });
  const cue = e.cues[0];
  const [t1, romeo, t2, t3, dir, julia, t4] = cue.lines;
  await svc.liveControl(ev.id, { action: 'start' });
  const step = async (action) => (await svc.liveControl(ev.id, { action })).live.lineId;
  assert.equal(await step('nextLine'), romeo.id, 'Technik vor dem ersten Text wird übersprungen');
  assert.equal(await step('nextLine'), dir.id, 'zwei Technik-Zeilen übersprungen');
  assert.equal(await step('nextLine'), julia.id);
  assert.equal(await step('nextLine'), julia.id, 'Technik am Ende: bleibt beim letzten Text');
  assert.equal(await step('prevLine'), dir.id);
  assert.equal(await step('prevLine'), romeo.id);
  assert.equal(await step('prevLine'), null, 'vor den ersten Text = Szene beginnt');
  assert.deepEqual(stageLinePosition(cue.lines, -1), { number: 0, total: 3, hasNext: true, hasPrev: false });
  assert.deepEqual(stageLinePosition(cue.lines, cue.lines.indexOf(dir)), { number: 2, total: 3, hasNext: true, hasPrev: true });
  assert.deepEqual(stageLinePosition(cue.lines, cue.lines.indexOf(julia)), { number: 3, total: 3, hasNext: false, hasPrev: true });
  assert.ok([t1, t2, t3, t4].every((l) => l.kind === 'tech'));
});

test('Auftritts-Gruppen: eintragen und „wann sind wir dran?“', async () => {
  assert.deepEqual(sanitizeGroups(' Tanz 5b,  Chor ; tanz 5B,,'), ['Tanz 5b', 'Chor'], 'Komma/Semikolon, Doppelte weg');
  assert.deepEqual(sanitizeGroups(undefined), []);
  assert.throws(() => sanitizeGroups(['x'.repeat(41)]));
  assert.deepEqual(sanitizeCue({ type: 'abschnitt', title: 'Akt', groups: 'Chor' }).groups, [], 'Akte haben keine Gruppen');

  const svc = new InventoryService(new MemoryStore(), { actor: () => LARS });
  const ev = await svc.createEvent({ title: 'Weihnachtsfeier' });
  await svc.addCue(ev.id, { title: 'Begrüßung', duration: 5 });
  await svc.addCue(ev.id, { type: 'abschnitt', title: 'Teil 1' });
  await svc.addCue(ev.id, { title: 'Chor', duration: 4, groups: 'Chor' });
  await svc.addCue(ev.id, { title: 'Moderation', duration: 2 });
  let e = await svc.addCue(ev.id, { title: 'Tanz', durationSec: 222, groups: ['Tanz 5b', 'Chor'] });
  const [begr, , chor, , tanz] = e.cues;
  assert.deepEqual(scriptGroups(e), ['Chor', 'Tanz 5b']);

  // Vor dem Start: drei Bausteine davor
  let g = nextGroupCue(e, 'tanz 5b');
  assert.deepEqual([g.cue.id, g.distance, g.now, g.later], [tanz.id, 3, false, 0]);
  assert.equal(nextGroupCue(e, 'Chor').later, 1, 'Chor tritt danach noch einmal auf');
  assert.equal(nextGroupCue(e, 'Band'), null);

  await svc.liveControl(ev.id, { action: 'start' });
  e = await svc.getEvent(ev.id);
  g = nextGroupCue(e, 'Tanz 5b');
  assert.equal(g.distance, 3, 'der laufende Baustein zählt mit');
  await svc.liveControl(ev.id, { action: 'goto', cueId: chor.id });
  e = await svc.getEvent(ev.id);
  assert.equal(nextGroupCue(e, 'Chor').now, true);
  assert.equal(nextGroupCue(e, 'Tanz 5b').distance, 2);
  await svc.liveControl(ev.id, { action: 'goto', cueId: tanz.id });
  e = await svc.getEvent(ev.id);
  assert.deepEqual([nextGroupCue(e, 'Chor').now, nextGroupCue(e, 'Chor').later], [true, 0]);
  await svc.liveControl(ev.id, { action: 'stop' });
  assert.equal(nextGroupCue(await svc.getEvent(ev.id), 'Chor'), null, 'Show vorbei');

  // Bearbeiten ohne Gruppenfeld behält sie, leeres Feld entfernt sie
  e = await svc.updateCue(ev.id, tanz.id, { notes: 'Nebel' });
  assert.deepEqual(e.cues[4].groups, ['Tanz 5b', 'Chor']);
  e = await svc.updateCue(ev.id, begr.id, { groups: '' });
  assert.deepEqual(e.cues[0].groups, []);
});
