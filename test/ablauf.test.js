import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { InventoryService, ValidationError } from '../public/shared/inventory.js';
import {
  ABLAUF_SCHEMA, ABLAUF_FORMAT, exportAblauf, readAblauf, ablaufToText, parseAblaufText, cueTypeFrom, aiPrompt, ablaufSummary,
} from '../public/shared/ablauf.js';
import { liveState } from '../public/shared/script.js';
import { MemoryStore } from './memory-store.js';

const LARS = { id: 'u1', username: 'lars', displayName: 'Lars', role: 'admin', active: true };

async function theater() {
  const store = new MemoryStore();
  const s = new InventoryService(store, { actor: () => LARS });
  const ev = await s.createEvent({ title: 'Der Sturm', date: '2027-03-12' });
  await s.addCue(ev.id, { type: 'einlass', title: 'Einlass', time: '18:30', duration: 30, notes: 'Saal 80 %\nPausenmusik', blocks: [{ team: 'Ton', ref: 'Q1', text: 'Playlist' }] });
  await s.addCue(ev.id, { type: 'abschnitt', title: '1. Akt' });
  const event = await s.addCue(ev.id, {
    type: 'szene', title: 'Szene 1 – Schiff', duration: 9, blocks: [{ team: 'Licht', ref: 'LX 10', text: 'Blackout' }],
    scriptText: '(Sturm.)\nKAPITÄN: Bootsmann!\n@Ton (Q6): Donner\nBOOTSMANN: Hier!',
  });
  return { s, store, event };
}

test('Ablauf-Format: Schema-Datei passt zum Code', () => {
  const file = JSON.parse(fs.readFileSync(new URL('../public/ablauf-schema.json', import.meta.url), 'utf8'));
  assert.deepEqual(file, JSON.parse(JSON.stringify(ABLAUF_SCHEMA)), 'public/ablauf-schema.json neu erzeugen');
});

test('Ablauf-Format: Export enthält genau die internen Felder, Import liest ihn wieder', async () => {
  const { s, event } = await theater();
  const doc = exportAblauf(event, { ts: '2027-01-01T00:00:00Z' });
  assert.equal(doc.format, ABLAUF_FORMAT);
  assert.equal(doc.version, 1);
  assert.equal(doc.cues.length, 3);
  assert.deepEqual(Object.keys(doc.cues[1]), ['id', 'type', 'title'], 'Akt: nur Art und Titel');
  assert.deepEqual(doc.cues[2].lines.map((l) => l.kind), ['direction', 'dialog', 'tech', 'dialog']);
  assert.equal(doc.cues[2].lines[2].ref, 'Q6');
  assert.equal(doc.cues[0].version, undefined, 'Keine Versionsdaten im Austauschformat');

  // In eine andere Veranstaltung anhängen: alles neu, gleicher Inhalt
  const other = await s.createEvent({ title: 'Wiederholung' });
  const r = await s.importScript(other.id, JSON.stringify(doc), { fileName: 'sturm.json' });
  assert.equal(r.imported, 3);
  assert.deepEqual(r.warnings, []);
  const again = exportAblauf(r.event, { ts: doc.exportedAt, withIds: false });
  assert.deepEqual(again.cues, exportAblauf(event, { withIds: false }).cues);
  assert.notEqual(r.event.cues[2].id, event.cues[2].id, 'Beim Anhängen neue ids');
});

test('Ablauf-Format: Ersetzen behält Bausteine mit gleicher id und die Stelle der Regie', async () => {
  const { s, event } = await theater();
  const scene = event.cues[2];
  await s.liveControl(event.id, { action: 'goto', cueId: scene.id });
  await s.liveControl(event.id, { action: 'line', cueId: scene.id, lineId: scene.lines[1].id });
  const doc = exportAblauf(await s.getEvent(event.id));

  await assert.rejects(s.importScript(event.id, doc, { mode: 'replace' }), ValidationError, 'Nicht ersetzen, während es läuft');
  await s.liveControl(event.id, { action: 'stop' });
  await s.liveControl(event.id, { action: 'reset' });
  await s.liveControl(event.id, { action: 'goto', cueId: scene.id });
  await s.liveControl(event.id, { action: 'line', cueId: scene.id, lineId: scene.lines[1].id });
  await s.liveControl(event.id, { action: 'stop' });

  // KI hat bearbeitet: Einlass raus, neue Szene dazu, Text in Szene 1 ergänzt
  doc.cues.shift();
  doc.cues[1].lines.push({ kind: 'direction', text: 'Blackout.' });
  doc.cues.push({ type: 'szene', title: 'Szene 2', lines: [{ kind: 'dialog', speaker: 'ARIEL', text: 'Heil!' }] });
  const r = await s.importScript(event.id, doc, { mode: 'replace' });
  const e = r.event;
  assert.deepEqual(e.cues.map((c) => c.title), ['1. Akt', 'Szene 1 – Schiff', 'Szene 2']);
  assert.equal(e.cues[1].id, scene.id, 'Szene 1 ist derselbe Baustein');
  assert.equal(e.cues[1].lines[1].id, scene.lines[1].id, 'Zeilen behalten ihre id');
  assert.equal(e.cues[1].version, scene.version + 1);
  assert.equal(e.cues[0].version, event.cues[1].version, 'Unveränderter Akt bleibt unverändert');
});

test('Ablauf-Format: Fehler sagen, welcher Baustein – und nichts wird geändert', async () => {
  const { s, event } = await theater();
  const bad = { format: ABLAUF_FORMAT, version: 1, cues: [{ type: 'szene', title: 'Gut' }, { type: 'szene', title: '' }, { type: 'szene', title: 'X', blocks: [{ text: 'ohne Team' }] }] };
  await assert.rejects(s.importScript(event.id, bad), /Baustein 3 \(„X“\): „Team“ darf nicht leer sein/);
  assert.equal((await s.getEvent(event.id)).cues.length, 3);
  assert.throws(() => readAblauf('{ "cues": [ }'), /fehlerhaft/);
  assert.throws(() => readAblauf({ format: 'etwas-anderes', cues: [{}] }), /Unbekanntes Format/);
  assert.throws(() => readAblauf({ format: ABLAUF_FORMAT, version: 2, cues: [{}] }), /Version 2/);
  assert.throws(() => readAblauf({ cues: [] }), /keine Bausteine/);
  await assert.rejects(s.importScript(event.id, bad, { mode: 'quatsch' }), ValidationError);
});

test('Ablauf-Format: verzeiht typische KI-Antworten', () => {
  const answer = 'Hier ist der Ablauf:\n```json\n'
    + JSON.stringify([
      { type: 'Akt', title: '1. Akt' },
      { type: 'Scene', title: 'Szene 1', time: '19.05 Uhr', duration: '12 Min.', lines: [{ speaker: 'ROMEO', text: 'Hallo' }, { team: 'Licht', text: 'an' }, { text: 'Er geht.' }] },
      { type: 'Tanz', title: 'Tanz', time: '25:99', duration: 'lang' },
    ])
    + '\n```\nViel Erfolg!';
  const { cues, warnings } = readAblauf(answer);
  assert.deepEqual(cues.map((c) => c.type), ['abschnitt', 'szene', 'programm']);
  assert.equal(cues[1].time, '19:05');
  assert.equal(cues[1].duration, 12);
  assert.deepEqual(cues[1].lines.map((l) => l.kind), ['dialog', 'tech', 'direction']);
  assert.equal(warnings.length, 3, warnings.join('\n'));
  assert.equal(cueTypeFrom('Musik / Auftritt'), 'musik');
  assert.equal(cueTypeFrom('Video / Präsentation'), 'video');
  assert.equal(ablaufSummary(cues), '2 Bausteine · 1 Abschnitt · 3 Textzeilen · Teams: Licht');
});

test('Ablauf-Text: hin und zurück ohne Verlust (bis auf Zeilenumbrüche in Anweisungen)', async () => {
  const { event } = await theater();
  const doc = exportAblauf(event, { withIds: false });
  const text = ablaufToText(doc);
  assert.match(text, /^Technik AG Ablauf 1\nTitel: Der Sturm\n/);
  assert.match(text, /\n# 1\. Akt\n/);
  assert.match(text, /\n## Szene 1 – Schiff\nArt: Szene\nDauer: 9 Min\.\n@Licht \(LX 10\): Blackout\nTextbuch:\n\(Sturm\.\)\n/);
  const { cues, title, source } = readAblauf(text);
  assert.equal(source, 'text');
  assert.equal(title, 'Der Sturm');
  const roundTrip = cues.map((c) => {
    const { id, ...rest } = c;
    return rest;
  });
  const fromText = exportAblauf({ title: 'x', cues: roundTrip.map((c) => ({ ...c, blocks: c.blocks.map((b) => ({ ...b, ref: b.ref ?? '' })) })) }, { withIds: false }).cues;
  assert.deepEqual(fromText, doc.cues);
});

test('Ablauf-Text: von Hand geschrieben, ohne „Textbuch:“ und mit Kurzform', () => {
  const doc = parseAblaufText(`So sieht unser Abend aus:

# Teil 1
## Begrüßung
Art: Moderation
Zeit: 19:00 · Dauer: 5
Hinweis: Schulleitung
  kommt von links
@Ton: Funk 1 auf

## Szene 1 – Balkon
@Licht (LX 4): Mond
JULIA: Ach!
(Pause)
`);
  assert.equal(doc.cues.length, 3);
  const [teil, begr, szene] = doc.cues;
  assert.equal(teil.type, 'abschnitt');
  assert.equal(begr.type, 'Moderation');
  assert.equal(begr.time, '19:00');
  assert.equal(begr.duration, '5');
  assert.equal(begr.notes, 'Schulleitung\nkommt von links');
  assert.deepEqual(begr.blocks, [{ team: 'Ton', ref: '', text: 'Funk 1 auf' }]);
  assert.equal(szene.type, 'szene', 'Titel „Szene …“ = Art Szene');
  assert.equal(szene.blocks[0].ref, 'LX 4');
  assert.equal(szene.scriptText.trim(), 'JULIA: Ach!\n(Pause)');
  const { cues } = readAblauf(doc);
  assert.equal(cues[1].type, 'moderation');
  assert.equal(cues[2].lines.length, 2);
});

test('Ablauf-Format: KI-Vorlage nennt Format, Arten und Teams', () => {
  const p = aiPrompt({ teams: ['Licht', 'Ton', 'Kamera'] });
  assert.match(p, /"format": "technik-ag-ablauf"/);
  assert.match(p, /abschnitt \(Akt \/ Abschnitt\)/);
  assert.match(p, /Teams: Licht, Ton, Kamera/);
});

test('Ablauf: Kopieren aus anderer Veranstaltung nutzt das Austauschformat', async () => {
  const { s, event } = await theater();
  const other = await s.createEvent({ title: 'Kopie' });
  const e = await s.copyScript(other.id, event.id);
  assert.deepEqual(exportAblauf(e, { withIds: false }).cues, exportAblauf(event, { withIds: false }).cues);
  assert.equal(liveState(e).status, 'off');
});

test('Ablauf-Format: sekundengenaue Dauer (Song 3:42) hin und zurück', async () => {
  const store = new MemoryStore();
  const s = new InventoryService(store, { actor: () => LARS });
  const ev = await s.createEvent({ title: 'Weihnachtsfeier' });
  const event = await s.addCue(ev.id, { type: 'musik', title: 'Tanz-AG', duration: '3:42' });
  const doc = exportAblauf(event, { withIds: false });
  assert.equal(doc.cues[0].duration, 4);
  assert.equal(doc.cues[0].durationSec, 222);
  const text = ablaufToText(doc);
  assert.match(text, /\nDauer: 3:42 Min\.\n/);
  assert.equal(parseAblaufText(text).cues[0].duration, '3:42 Min.');
  const back = readAblauf(text);
  assert.equal(back.cues[0].durationSec, 222);
  assert.equal(back.cues[0].duration, 4);

  const ai = readAblauf({ cues: [
    { type: 'musik', title: 'Song', durationSec: 185 },
    { type: 'video', title: 'Film', duration: '2:30' },
    { type: 'musik', title: 'Kaputt', durationSec: 'lang', duration: 3 },
  ] });
  assert.deepEqual(ai.cues.map((c) => [c.duration, c.durationSec]), [[4, 185], [3, 150], [3, undefined]]);
  assert.equal(ai.warnings.length, 1);
  const r = await s.importScript(ev.id, { cues: [{ type: 'musik', title: 'Song', durationSec: 185 }] });
  assert.equal(r.event.cues[1].durationSec, 185);
});

test('Ablauf-Format: Farbe in JSON und Ablauf-Text', () => {
  const doc = exportAblauf({ title: 'Show', cues: [
    { id: 's1', type: 'abschnitt', title: '1. Akt', color: '#22c55e', notes: '', blocks: [], lines: [] },
    { id: 'c1', type: 'szene', title: 'Szene 1', time: '', duration: 5, color: '#e11d48', notes: '', blocks: [], lines: [] },
    { id: 'c2', type: 'szene', title: 'Szene 2', time: '', duration: 5, color: '', notes: '', blocks: [], lines: [] },
  ] });
  assert.equal(doc.cues[0].color, '#22c55e');
  assert.equal(doc.cues[1].color, '#e11d48');
  assert.equal('color' in doc.cues[2], false, 'leere Farbe wird weggelassen');
  const text = ablaufToText(doc);
  assert.match(text, /# 1\. Akt\nFarbe: #22c55e/);
  assert.match(text, /Farbe: #e11d48/);
  const back = readAblauf(text);
  assert.equal(back.cues[0].color, '#22c55e');
  assert.equal(back.cues[1].color, '#e11d48');
  assert.equal(back.cues[2].color, undefined);

  const bad = readAblauf(JSON.stringify({ cues: [{ type: 'szene', title: 'X', color: 'knallrot' }] }));
  assert.equal(bad.cues[0].color, undefined);
  assert.match(bad.warnings.join(' '), /Farbe „knallrot“/);
});

test('Ablauf-Format: Auftritts-Gruppen hin und zurück (JSON und Text)', async () => {
  const s = new InventoryService(new MemoryStore(), { actor: () => LARS });
  const ev = await s.createEvent({ title: 'Feier' });
  await s.addCue(ev.id, { title: 'Tanz', groups: 'Tanz 5b, Chor' });
  const doc = exportAblauf(await s.getEvent(ev.id));
  assert.deepEqual(doc.cues[0].groups, ['Tanz 5b', 'Chor']);
  const text = ablaufToText(doc);
  assert.match(text, /^Gruppen: Tanz 5b, Chor$/m);
  assert.deepEqual(readAblauf(text).cues[0].groups, ['Tanz 5b', 'Chor']);
  assert.deepEqual(readAblauf(JSON.stringify(doc)).cues[0].groups, ['Tanz 5b', 'Chor']);
  const bad = readAblauf(JSON.stringify({ ...doc, cues: [{ title: 'X', groups: ['y'.repeat(50)] }] }));
  assert.equal(bad.cues[0].groups, undefined);
  assert.match(bad.warnings.join(' '), /Gruppen/);
});
