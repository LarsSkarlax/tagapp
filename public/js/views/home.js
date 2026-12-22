// Startseite: Was steht an, was ist offen, was fehlt? Dazu die Suche über alles.
//
// Bausteine (jeweils nur sichtbar, wenn es etwas zu zeigen gibt):
//   Jetzt dran (läuft live / heute / morgen – mit großen Knöpfen zu den Reitern)
//   · Nächste Veranstaltungen · Leute gesucht · Rückkontrolle offen · Nachkaufen · Nicht einsatzbereit
//   · Zuletzt geändert (nur angemeldet) · Bestand in Zahlen · Lager · Sets / Cases
// Sobald man etwas ins Suchfeld tippt, stehen statt der Übersicht die Treffer da.

import { placeIndex, needsRestock, summarizeReturnCheck, CONDITION_LABEL } from '../../shared/inventory.js';
import { esc, icon, plural, today, historyHtml, amount, stockPill } from '../ui.js';
import { searchState, searchField, searchResults } from './search.js';
import { micsEnabled, micSummary } from '../../shared/mics.js';
import { eventRow, splitEvents, dateBadge, relativeDay, daysUntil, eventSections, focusDate, nextSessionText, dayOfText } from './events.js';
import { hasSessions, sessionTitle } from '../../shared/sessions.js';
import { liveState } from '../../shared/script.js';
import { patchUsedCount } from '../../shared/patch.js';
import { stagePlans } from '../../shared/stage.js';
import { shiftSummary, rolesOf, roleText } from '../../shared/shifts.js';
import { matchesTeams, pushHint } from './team.js';

let ctx;
const svc = () => ctx.backend.service;

export function initHome(context) { ctx = context; }

export async function viewHome() {
  const [items, locations, articles, events] = await Promise.all([
    svc().listItems(), svc().listLocations(), svc().listArticles(), svc().listEvents(),
  ]);
  const place = placeIndex(items, locations);
  const q = searchState.query.trim();
  const body = q
    ? searchResults(q, { items, locations, articles, place })
    : await dashboard({ items, locations, articles, events, place });
  return `${hero()}<div id="search-results">${body}</div>`;
}

function hero() {
  const user = ctx.user();
  const now = new Date();
  const date = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const h = now.getHours();
  const hello = h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
  const firstName = user?.displayName.split(/\s+/)[0];
  return `
    <section class="hero">
      <p class="hero-date">${esc(date)}</p>
      <h1>${user ? `${hello}, ${esc(firstName)}!` : 'Technik AG'}</h1>
      <p class="hero-sub">Veranstaltungstechnik-AG · AEG Sankt Augustin</p>
      ${searchField()}
      ${ctx.canEdit() ? `
        <div class="quick">
          <button class="btn hero-btn" data-action="new-event">${icon('plus')} <span class="long">Veranstaltung</span><span class="short">Event</span></button>
          <button class="btn hero-btn" data-action="new-item">${icon('plus')} <span class="long">Gerät / Material</span><span class="short">Gerät</span></button>
          <button class="btn hero-btn" data-action="new-article">${icon('plus')} Anleitung</button>
        </div>` : ''}
    </section>`;
}

/** Kopf eines Kastens mit Symbol, Titel und optionalem Link rechts. */
const panelHead = (ico, title, more = '') =>
  `<div class="panel-head"><h2><span class="panel-ico">${icon(ico)}</span>${title}</h2>${more}</div>`;
const moreLink = (href, label = 'Alle') => `<a class="more" href="${href}">${label} ${icon('chevron')}</a>`;

async function dashboard({ items, locations, articles, events, place }) {
  const t = today();
  const loc = place.loc;
  const { upcoming, past } = splitEvents(events, t);

  if (!items.length && !locations.length && !events.length) return firstSteps();

  const next = upcoming.slice(0, 4);
  const openChecks = past.filter((e) => e.items.length && !e.returnCheck.completedAt);
  const low = items.filter(needsRestock);
  const broken = items.filter((i) => i.condition === 'defekt' || i.condition === 'reparatur');
  const history = ctx.canEdit() ? await svc().listHistory({ limit: 3 }).catch(() => []) : [];

  const eventsPanel = `
    <section class="panel">
      ${panelHead('calendar', 'Nächste Veranstaltungen', moreLink('#/veranstaltungen'))}
      ${next.length
        ? `<ul class="list">${next.map((e) => eventRow(e, t)).join('')}</ul>
           ${upcoming.length > next.length ? `<p class="muted small panel-foot">und ${upcoming.length - next.length} weitere</p>` : ''}`
        : `<p class="panel-empty">Nichts geplant.${ctx.canEdit() ? ' <button class="link" data-action="new-event">Veranstaltung anlegen</button>' : ''}</p>`}
    </section>`;

  // „Leute gesucht“: auch für alle, die keine Push-Benachrichtigungen bekommen.
  const user = ctx.user();
  const wanted = upcoming.filter((e) => shiftSummary(e).open > 0);
  const pushState = wanted.length && user ? await ctx.backend.push.state().catch(() => '') : '';
  const wantedPanel = wanted.length ? `
    <section class="panel panel-wanted">
      ${panelHead('user', `Leute gesucht <span class="count">${wanted.length}</span>`)}
      <ul class="list">${wanted.slice(0, 4).map((e) => {
        const sum = shiftSummary(e);
        const mine = user ? rolesOf(e, user.id).map((x) => x.role) : [];
        const open = sum.roles.filter((r) => r.open);
        return `
          <li><a class="card item event-row" href="#/veranstaltungen/${esc(e.id)}/team">
            ${dateBadge(focusDate(e, t), t)}
            <div class="item-main">
              <strong>${esc(e.title)}</strong>
              <span class="wanted-roles">${open.map((r) => `<span class="pill ${matchesTeams(r.role, user) && !mine.includes(r.role) ? 'pill-match' : ''}">${esc(roleText(r))}</span>`).join(' ')}</span>
              ${mine.length ? `<span class="muted small">Du bist dabei: ${esc(mine.join(', '))}</span>` : ''}
            </div>
            <span class="muted small">${sum.filled}/${sum.needed}</span>
          </a></li>`;
      }).join('')}</ul>
      ${wanted.length > 4 ? `<p class="muted small panel-foot">und ${wanted.length - 4} weitere</p>` : ''}
      ${pushHint(pushState, { compact: true })}
    </section>` : '';

  const checksPanel = openChecks.length ? `
    <section class="panel">
      ${panelHead('clipboard', 'Rückkontrolle offen')}
      <ul class="list">${openChecks.slice(0, 4).map((e) => {
        const s = summarizeReturnCheck(e);
        const done = s.total - s.offen;
        return `
          <li><a class="card item event-row" href="#/veranstaltungen/${esc(e.id)}/rueckkontrolle">
            ${dateBadge(e.date, t)}
            <div class="item-main">
              <strong>${esc(e.title)}</strong>
              <span class="muted small">${done} von ${s.total} geprüft${e.date ? ` · ${relativeDay(e.date, t)}` : ''}</span>
              <div class="progress"><div style="width:${Math.round((done / s.total) * 100)}%"></div></div>
            </div>
            ${s.fehlt ? `<span class="pill pill-fehlt">${s.fehlt} fehlt</span>` : ''}
          </a></li>`;
      }).join('')}</ul>
    </section>` : '';

  const restockPanel = low.length ? `
    <section class="panel panel-warn">
      ${panelHead('alert', `Nachkaufen <span class="count">${low.length}</span>`, `<button class="more" data-action="show-restock">Alle ${icon('chevron')}</button>`)}
      <ul class="rows">${low.slice(0, 6).map((i) => `
        <li><a href="#/inventar/${esc(i.id)}"><span>${esc(i.name)}</span><span class="row-side"><span class="qty">${amount(i)}</span>${stockPill(i)}</span></a></li>`).join('')}
      </ul>
    </section>` : '';

  const brokenPanel = broken.length ? `
    <section class="panel">
      ${panelHead('wrench', `Nicht einsatzbereit <span class="count">${broken.length}</span>`)}
      <ul class="rows">${broken.slice(0, 6).map((i) => `
        <li><a href="#/inventar/${esc(i.id)}"><span>${esc(i.name)}${place.path(i) ? ` <span class="muted small">· ${esc(place.path(i))}</span>` : ''}</span><span class="pill pill-${esc(i.condition)}">${esc(CONDITION_LABEL[i.condition])}</span></a></li>`).join('')}
      </ul>
    </section>` : '';

  const historyPanel = history.length ? `
    <section class="panel">
      ${panelHead('clock', 'Zuletzt geändert', moreLink('#/einstellungen/verlauf', 'Verlauf'))}
      ${historyHtml(history)}
    </section>` : '';

  const side = restockPanel + brokenPanel + historyPanel;
  const count = (k) => items.filter((i) => i.kind === k).length;
  const stats = [
    { ico: 'box', h: 238, n: count('geraet'), label: 'Geräte', kind: 'geraet' },
    { ico: 'case', h: 275, n: count('set'), label: 'Sets / Cases', kind: 'set' },
    { ico: 'tape', h: 32, n: count('verbrauch'), label: 'Material', kind: 'verbrauch' },
    { ico: 'book', h: 168, n: articles.length, label: 'Anleitungen', href: '#/wissen' },
  ];
  const top = loc.children(null);
  const sets = place.sets();

  return `
    ${focusPanels(events, t)}
    <div class="dash ${side ? '' : 'single'}">
      <div class="dash-col">${eventsPanel}${wantedPanel}${checksPanel}</div>
      ${side ? `<div class="dash-col">${side}</div>` : ''}
    </div>

    <div class="stats">${stats.filter((s) => s.n > 0).map((s) => {
      const inner = `<span class="stat-ico">${icon(s.ico)}</span><span class="stat-num">${s.n}</span><span class="stat-label">${s.label}</span>`;
      return s.href
        ? `<a class="card stat" style="--h:${s.h}" href="${s.href}">${inner}</a>`
        : `<button class="card stat" style="--h:${s.h}" data-action="show-restock" data-kind="${s.kind}">${inner}</button>`;
    }).join('')}</div>

    ${top.length ? `
      <div class="section-head"><h2>Lagerorte</h2>${moreLink('#/lager')}</div>
      <div class="grid">${top.map((l) => `
        <a class="card tile" href="#/lager/${esc(l.id)}">
          <span class="tile-ico">${icon('shelf')}</span>
          <strong>${esc(l.name)}</strong>
          <span class="muted small">${plural(loc.children(l.id).length, 'Box/Fach', 'Boxen/Fächer')}</span>
        </a>`).join('')}</div>` : ''}
    ${sets.length ? `
      <div class="section-head"><h2>Sets / Cases</h2></div>
      <div class="grid">${sets.map((s) => `
        <a class="card tile" href="#/inventar/${esc(s.id)}">
          <span class="tile-ico">${icon('case')}</span>
          <strong>${esc(s.name)}</strong>
          <span class="muted small">${plural(place.contents(s.id).length, 'Teil', 'Teile')}${s.locationId ? ` · ${esc(loc.path(s.locationId))}` : ''}</span>
        </a>`).join('')}</div>` : ''}`;
}

/**
 * „Jetzt dran“: was gerade live läuft, sonst die Veranstaltung von heute
 * (oder morgen). Große Knöpfe führen mit einem Tipp in den passenden Reiter –
 * gedacht für den Aufbau, wenn es schnell gehen muss.
 */
function focusPanels(events, t) {
  const running = events.filter((e) => e.live?.status === 'running');
  const soon = splitEvents(events, t).upcoming
    .filter((e) => focusDate(e, t) && daysUntil(focusDate(e, t), t) <= 1 && e.live?.status !== 'running')
    .slice(0, running.length ? 1 : 2);
  return [...running, ...soon].map((e) => focusPanel(e, t)).join('');
}

function focusPanel(e, t) {
  const live = e.live?.status === 'running';
  const base = `#/veranstaltungen/${esc(e.id)}`;
  const team = shiftSummary(e);
  const check = summarizeReturnCheck(e);
  const patch = patchUsedCount(e);
  const st = live ? liveState(e) : null;
  const multi = hasSessions(e);
  // Mehrtägig: Welche Show läuft live? Sonst: welcher Termin ist dran?
  const liveShow = live && e.live.sessionId ? (e.sessions ?? []).find((x) => x.id === e.live.sessionId) : null;
  const label = live ? `<span class="live-status running"><span class="live-dot"></span>Live${liveShow ? ` · ${esc(sessionTitle(e, liveShow))}` : ''}</span>`
    : multi ? `<span class="focus-when">${esc(nextSessionText(e, t))}</span>`
      : `<span class="focus-when">${esc(relativeDay(e.date, t))}${e.time ? ` · ${esc(e.time)} Uhr` : ''}</span>`;
  const day = focusDate(e, t);
  const btn = (href, ico, title, sub = '', cls = '') => `
    <a class="focus-btn ${cls}" href="${href}">
      <span class="focus-btn-ico">${ico}</span>
      <span class="focus-btn-text"><strong>${title}</strong>${sub ? `<span>${sub}</span>` : ''}</span>
    </a>`;
  const sectionIcon = Object.fromEntries(eventSections().map((x) => [x.id, icon(x.icon)]));
  const buttons = [
    e.cues?.length ? btn(`#/live/${esc(e.id)}`, icon('play'), 'Live-Ansicht', live ? 'Was ist gerade dran?' : plural(e.cues.length, 'Baustein', 'Bausteine'), live ? 'is-live' : 'is-primary') : '',
    e.cues?.length && ctx.canRegie() ? btn(`#/live/${esc(e.id)}/regie`, icon('clapper'), 'Regie', live ? 'Weiterschalten' : 'GO-Knopf') : '',
    btn(`${base}/team`, sectionIcon.team, 'Team', team.needed ? `${team.filled}/${team.needed} besetzt` : 'Wer ist dabei?', team.open ? 'is-warn' : ''),
    btn(`${base}/geraete`, sectionIcon.geraete, 'Geräte', check.total ? plural(check.total, 'Eintrag', 'Einträge') : 'Noch nichts eingeplant'),
    e.cues?.length ? '' : btn(`${base}/ablauf`, sectionIcon.ablauf, 'Ablauf', 'Live-Script planen'),
    btn(`${base}/kanaele`, sectionIcon.kanaele, 'Kanäle', patch ? `${patch} belegt` : 'Belegung'),
    micsEnabled(e) ? btn(`${base}/mikrofone`, sectionIcon.mikrofone, 'Mikrofone', micSummary(e).mics ? `${micSummary(e).assigned}/${micSummary(e).mics} vergeben` : 'Wer trägt welches?') : '',
    stagePlans(e).length ? btn(`${base}/buehne`, sectionIcon.buehne, 'Bühne', stagePlans(e).length === 1 ? 'Plan' : `${stagePlans(e).length} Pläne`) : '',
  ].filter(Boolean).join('');
  return `
    <section class="panel focus-panel ${live ? 'is-live' : ''}">
      <a class="focus-head" href="${base}">
        ${dateBadge(day, t)}
        <span class="focus-title">
          ${label}
          <strong>${esc(e.title)}</strong>
          <span class="muted small">${live
            ? `Jetzt: ${st.number}. ${esc(st.current?.title ?? '')}${st.line ? ` (Zeile ${st.lineIndex + 1})` : ''}${st.next ? ` · Als Nächstes: ${esc(st.next.title)}` : ''}`
            : esc([e.location, day ? new Date(`${day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) : '', dayOfText(e, t)].filter(Boolean).join(' · '))}</span>
        </span>
        ${icon('chevron', 'focus-chevron')}
      </a>
      <div class="focus-actions">${buttons}</div>
    </section>`;
}

/** Noch leer: so fängt man an. */
function firstSteps() {
  const step = (n, ico, title, text, href) => `
    <a class="card step" href="${href}">
      <span class="step-n">${n}</span>
      <span class="item-main"><strong>${title}</strong><span class="muted small">${text}</span></span>
      ${icon(ico)}
    </a>`;
  return `
    <section class="panel">
      ${panelHead('check', 'So geht’s los')}
      <div class="steps">
        ${step(1, 'shelf', 'Lagerorte anlegen', 'Kabelwagen, Schränke und ihre Boxen', '#/lager')}
        ${step(2, 'box', 'Inventar erfassen', 'Geräte, Material und Flight Cases', '#/inventar')}
        ${step(3, 'calendar', 'Veranstaltung planen', 'Geräte einplanen und danach zurück abhaken', '#/veranstaltungen')}
      </div>
      ${ctx.canEdit() ? '' : '<p class="muted small">Zum Anlegen bitte zuerst <button class="link" data-action="login">anmelden</button>.</p>'}
    </section>`;
}
