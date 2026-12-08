import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showTimes, countdownText, countdownState, dayText } from '../public/shared/clock.js';

const now = new Date(2026, 11, 8, 18, 47, 23); // Di 8.12.2026, 18:47:23 Ortszeit
const ev = (x) => ({ id: x.title, live: { status: 'idle' }, sessions: [], ...x });

test('ohne Veranstaltung: null', () => {
  assert.equal(showTimes([], now), null);
  assert.equal(showTimes([ev({ title: 'Alt', date: '2026-12-01', time: '19:00' })], now), null);
});

test('nächste einfache Veranstaltung mit Beginn und Ende', () => {
  const x = showTimes([
    ev({ title: 'Später', date: '2027-01-15', time: '10:00' }),
    ev({ title: 'Konzert', date: '2026-12-08', time: '19:30', endTime: '21:45', location: 'Aula' }),
  ], now);
  assert.equal(x.title, 'Konzert');
  assert.equal(x.sub, 'Aula');
  assert.deepEqual(x.start, new Date(2026, 11, 8, 19, 30));
  assert.deepEqual(x.end, new Date(2026, 11, 8, 21, 45));
});

test('laufende Veranstaltung bleibt bis zum Ende, danach die nächste', () => {
  const list = [ev({ title: 'Konzert', date: '2026-12-08', time: '18:00', endTime: '19:00' }), ev({ title: 'Morgen', date: '2026-12-09', time: '08:00' })];
  assert.equal(showTimes(list, now).title, 'Konzert');
  assert.equal(showTimes(list, new Date(2026, 11, 8, 19, 0, 1)).title, 'Morgen');
});

test('Ende über Mitternacht', () => {
  const x = showTimes([ev({ title: 'Abiball', date: '2026-12-08', time: '20:00', endTime: '01:00' })], now);
  assert.deepEqual(x.end, new Date(2026, 11, 9, 1, 0));
});

test('ohne Uhrzeit: start/end null, bleibt bis Tagesende', () => {
  const x = showTimes([ev({ title: 'Tag', date: '2026-12-08' })], now);
  assert.equal(x.start, null);
  assert.equal(x.end, null);
});

test('mehrtägig: heutiger Termin vor der Show, sonst die nächste Show', () => {
  const musical = ev({ title: 'Musical', sessions: [
    { id: 'p', type: 'probe', date: '2026-12-08', time: '15:00', endTime: '19:00' },
    { id: 'p2', type: 'probe', date: '2026-12-10', time: '15:00', endTime: '18:00' },
    { id: 's1', type: 'show', date: '2026-12-12', time: '18:30', endTime: '21:00' },
  ] });
  musical.date = '2026-12-08';
  assert.equal(showTimes([musical], now).session.id, 'p');
  const later = new Date(2026, 11, 8, 19, 30);
  const x = showTimes([musical], later);
  assert.equal(x.session.id, 's1');
  assert.equal(x.sub, 'Show');
});

test('laufendes Live-Script hat Vorrang', () => {
  const list = [
    ev({ title: 'Früher', date: '2026-12-08', time: '19:00' }),
    ev({ title: 'Live', date: '2026-12-08', time: '20:00', live: { status: 'running' } }),
  ];
  assert.equal(showTimes(list, now).title, 'Live');
});

test('countdownText', () => {
  assert.equal(countdownText(42 * 60000 + 37000), '00:42:37');
  assert.equal(countdownText(400), '00:00:01');
  assert.equal(countdownText(-65000), '+00:01:05');
  assert.equal(countdownText(52 * 3600000), '52:00:00');
  assert.equal(countdownText(9 * 86400000), '9 Tage');
});

test('countdownState und dayText', () => {
  assert.equal(countdownState(20 * 60000), 'wait');
  assert.equal(countdownState(5 * 60000), 'soon');
  assert.equal(countdownState(30000), 'now');
  assert.equal(countdownState(-1), 'past');
  assert.equal(dayText('2026-12-08', now), 'heute');
  assert.equal(dayText('2026-12-09', now), 'morgen');
  assert.equal(dayText('2026-12-17', now), 'Do 17.12.');
});
