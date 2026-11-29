// Startseite: Was steht an, was ist offen, was fehlt? Dazu die Suche über alles.
//
// Bausteine (jeweils nur sichtbar, wenn es etwas zu zeigen gibt):
//   Nächste Veranstaltungen · Leute gesucht · Rückkontrolle offen · Nachkaufen · Nicht einsatzbereit
//   · Zuletzt geändert (nur angemeldet) · Bestand in Zahlen · Lager · Sets / Cases
// Sobald man etwas ins Suchfeld tippt, stehen statt der Übersicht die Treffer da.

import { placeIndex, needsRestock, summarizeReturnCheck, CONDITION_LABEL } from '../../shared/inventory.js';
import { esc, icon, plural, today, historyHtml, amount, stockPill } from '../ui.js';
import { searchState, searchField, searchResults } from './search.js';
import { eventRow, splitEvents, dateBadge, relativeDay } from './events.js';
import { liveState } from '../../shared/script.js';
import { shiftSummary, rolesOf } from '../../shared/shifts.js';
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
  const history = ctx.canEdit() ? await svc().listHistory({ limit: 5 }).catch(() => []) : [];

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
            ${dateBadge(e.date, t)}
            <div class="item-main">
              <strong>${esc(e.title)}</strong>
              <span class="wanted-roles">${open.map((r) => `<span class="pill ${matchesTeams(r.role, user) && !mine.includes(r.role) ? 'pill-match' : ''}">${r.open}× ${esc(r.role)}</span>`).join(' ')}</span>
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
    ${livePanel(events)}
    <div class="stats">${stats.map((s) => {
      const inner = `<span class="stat-ico">${icon(s.ico)}</span><span class="stat-num">${s.n}</span><span class="stat-label">${s.label}</span>`;
      return s.href
        ? `<a class="card stat" style="--h:${s.h}" href="${s.href}">${inner}</a>`
        : `<button class="card stat" style="--h:${s.h}" data-action="show-restock" data-kind="${s.kind}">${inner}</button>`;
    }).join('')}</div>

    <div class="dash ${side ? '' : 'single'}">
      <div class="dash-col">${eventsPanel}${wantedPanel}${checksPanel}</div>
      ${side ? `<div class="dash-col">${side}</div>` : ''}
    </div>

    ${top.length ? `
      <div class="section-head"><h2>Lager</h2>${moreLink('#/lager')}</div>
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

/** Läuft gerade ein Live-Script? Dann ganz oben mit Link zur Live-Ansicht. */
function livePanel(events) {
  return events.filter((e) => e.live?.status === 'running').map((e) => {
    const st = liveState(e);
    return `
      <section class="panel live-panel">
        <div class="live-panel-main">
          <span class="live-status running"><span class="live-dot"></span>Live</span>
          <strong>${esc(e.title)}</strong>
          <span class="muted small">Jetzt: ${st.number}. ${esc(st.current?.title ?? '')}${st.line ? ` (Zeile ${st.lineIndex + 1})` : ''}${st.next ? ` · Als Nächstes: ${esc(st.next.title)}` : ''}</span>
        </div>
        <div class="live-panel-actions">
          <a class="btn primary" href="#/live/${esc(e.id)}">📺 Live-Ansicht</a>
          ${ctx.canEdit() ? `<a class="btn" href="#/live/${esc(e.id)}/regie">🎬 Regie</a>` : ''}
        </div>
      </section>`;
  }).join('');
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
        ${step(1, 'shelf', 'Lager anlegen', 'Kabelwagen, Schränke und ihre Boxen', '#/lager')}
        ${step(2, 'box', 'Inventar erfassen', 'Geräte, Material und Flight Cases', '#/inventar')}
        ${step(3, 'calendar', 'Veranstaltung planen', 'Geräte einplanen und danach zurück abhaken', '#/veranstaltungen')}
      </div>
      ${ctx.canEdit() ? '' : '<p class="muted small">Zum Anlegen bitte zuerst <button class="link" data-action="login">anmelden</button>.</p>'}
    </section>`;
}
