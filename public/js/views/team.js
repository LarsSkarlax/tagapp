// Reiter „Team“ einer Veranstaltung: Wer ist dabei?
//
// Beim Anlegen legt man fest, wie viele Leute man je Rolle braucht
// (z. B. 1× Licht, 1× Ton, 3× Auf-/Abbau). Alle Mitglieder bekommen eine
// Push-Benachrichtigung und tragen sich hier für eine Rolle ein. Wer keine
// Benachrichtigungen bekommt (z. B. iPhone ohne installierte App), sieht
// offene Plätze auf der Startseite unter „Leute gesucht“.
//
// Fachlogik: shared/shifts.js · Push auf dem Gerät: js/push.js

import { shiftSummary, rolesOf, SUGGESTED_SHIFT_ROLES, MAX_PER_ROLE } from '../../shared/shifts.js';
import { $, $$, esc, initials, hue, toast, confirmDialog, registerActions, registerChanges, loginHint, plural, fmtDateTime } from '../ui.js';

let ctx;
const svc = () => ctx.backend.service;

export function initTeam(context) { ctx = context; }

const norm = (t) => t.trim().toLowerCase();
/** Passt die Rolle zu den Team-Labels der Person (Licht ↔ Licht)? */
export const matchesTeams = (role, user) => (user?.teams ?? []).some((t) => norm(t) === norm(role) || norm(role).startsWith(norm(t)));

/** Kleine Pills für Listen: „2 frei“ bzw. „Team ✓“ und „Du: Licht“. */
export function shiftPills(event, user) {
  const t = shiftSummary(event);
  if (!t.needed) return '';
  const mine = user ? rolesOf(event, user.id).map((s) => s.role) : [];
  return [
    mine.length ? `<span class="pill pill-label" title="Du bist eingetragen">Du: ${esc(mine.join(', '))}</span>` : '',
    t.open ? `<span class="pill pill-beschaedigt" title="${esc(`${t.filled} von ${t.needed} Plätzen besetzt`)}">${t.open} frei</span>` : '<span class="pill pill-ok">Team ✓</span>',
  ].join('');
}

// ---------- Reiter ----------

export async function sectionTeam(event) {
  const user = ctx.user();
  const t = shiftSummary(event);
  const isAdmin = user?.role === 'admin';
  const users = isAdmin ? (await svc().listUsers()).filter((u) => u.active) : [];
  const pushState = await ctx.backend.push.state().catch(() => 'unsupported');

  if (!t.needed) {
    return `
      <section class="card pad">
        <p>Für diese Veranstaltung ist noch nicht festgelegt, wie viele Leute ihr braucht.</p>
        <p class="muted small">Zum Beispiel 1× Licht, 1× Ton und 3× Auf-/Abbau. Danach bekommen alle eine Benachrichtigung und können sich hier eintragen.</p>
        ${ctx.canEdit() ? '<button class="btn primary" data-action="edit-event">Rollen festlegen</button>' : loginHint('Um Rollen festzulegen,')}
      </section>`;
  }

  const pct = Math.round((t.filled / t.needed) * 100);
  const roleCard = (r) => {
    const shift = event.shifts.find((s) => s.id === r.id);
    const inIt = user && shift.people.some((p) => p.userId === user.id);
    const match = !inIt && r.open && matchesTeams(r.role, user);
    const free = users.filter((u) => !shift.people.some((p) => p.userId === u.id));
    const person = (p) => `
      <li class="slot filled ${user && p.userId === user.id ? 'me' : ''}">
        <span class="avatar" style="--h:${hue(p.name)}">${esc(initials(p.name))}</span>
        <span class="slot-name"><span>${esc(p.name)}${user && p.userId === user.id ? ' <span class="muted small">(du)</span>' : ''}</span><span class="muted small" title="eingetragen">${esc(fmtDateTime(p.at))}</span></span>
        ${user && (p.userId === user.id || isAdmin) ? `<button class="btn small" data-action="leave-shift" data-shift="${esc(shift.id)}" ${p.userId === user.id ? '' : `data-user="${esc(p.userId)}"`}>${p.userId === user.id ? 'Austragen' : '✕'}</button>` : ''}
      </li>`;
    const openSlot = (i) => `
      <li class="slot open">
        <span class="avatar avatar-free" aria-hidden="true">?</span>
        <span class="slot-name muted">Frei</span>
        ${i === 0 && user && !inIt ? `<button class="btn small primary" data-action="join-shift" data-shift="${esc(shift.id)}">Ich bin dabei</button>` : ''}
        ${i === 0 && isAdmin && free.length ? `<select class="assign" data-change="assign-shift" data-shift="${esc(shift.id)}" aria-label="Jemanden eintragen">
          <option value="">Eintragen …</option>${free.map((u) => `<option value="${esc(u.id)}">${esc(u.displayName)}</option>`).join('')}
        </select>` : ''}
      </li>`;
    return `
      <section class="card shift ${inIt ? 'mine' : ''} ${match ? 'match' : ''} ${r.open ? '' : 'full'}">
        <div class="shift-head">
          <strong>${esc(r.role)}</strong>
          <span class="pill ${r.open ? 'pill-beschaedigt' : 'pill-ok'}">${r.filled}/${r.needed}</span>
        </div>
        ${match ? '<p class="small shift-hint">Passt zu deinem Label</p>' : ''}
        <ul class="slots">
          ${shift.people.map(person).join('')}
          ${Array.from({ length: r.open }, (_, i) => openSlot(i)).join('')}
        </ul>
      </section>`;
  };

  return `
    <div class="toolbar">
      <p class="muted small">${t.complete ? 'Alle Plätze sind besetzt. 🎉' : `${t.filled} von ${t.needed} Plätzen besetzt, ${plural(t.open, 'Platz', 'Plätze')} frei.`}${user ? ' Du kannst mehrere Rollen übernehmen.' : ''}</p>
      ${ctx.canEdit() ? `<div class="toolbar-actions">
        <button class="btn" data-action="edit-event">Rollen ändern</button>
        ${ctx.backend.kind === 'server' ? `<button class="btn primary" data-action="notify-event">📣 ${t.filled ? 'Erinnern' : 'Alle benachrichtigen'}</button>` : ''}
      </div>` : ''}
    </div>
    ${user ? '' : loginHint('Um dich einzutragen,')}
    <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div style="width:${pct}%"></div></div>
    ${pushHint(pushState)}
    <div class="shift-grid">${t.roles.map(roleCard).join('')}</div>`;
}

/** Kurzer Hinweis, wenn dieses Gerät (noch) keine Benachrichtigungen bekommt. */
export function pushHint(state, { compact = false } = {}) {
  const text = {
    off: 'Du bekommst auf diesem Gerät noch keine Benachrichtigungen, wenn Leute gesucht werden.',
    'ios-install': 'Auf iPhone/iPad gibt es Benachrichtigungen nur, wenn die App auf dem Home-Bildschirm liegt: in Safari „Teilen“ → „Zum Home-Bildschirm“, dann die App von dort öffnen.',
    denied: 'Benachrichtigungen sind für diese App blockiert. Das lässt sich in den Einstellungen des Browsers bzw. Geräts wieder erlauben.',
  }[state];
  if (!text) return '';
  return `
    <div class="card pad push-hint ${compact ? 'compact' : ''}">
      <span class="push-bell" aria-hidden="true">🔔</span>
      <span class="small">${esc(text)}</span>
      ${state === 'off' ? '<button class="btn small primary" data-action="push-enable">Einschalten</button>' : ''}
    </div>`;
}

// ---------- Rollen im Dialog „Veranstaltung“ ----------

const roleRow = (s = {}) => `
  <div class="shift-row" data-id="${esc(s.id ?? '')}">
    <input class="shift-needed" type="number" min="1" max="${MAX_PER_ROLE}" inputmode="numeric" value="${s.needed ?? 1}" aria-label="Anzahl">
    <span class="muted" aria-hidden="true">×</span>
    <input class="shift-role" list="shift-role-list" maxlength="40" value="${esc(s.role ?? '')}" placeholder="Rolle, z. B. Licht" aria-label="Rolle">
    ${s.people?.length ? `<span class="pill pill-label" title="schon eingetragen">${s.people.length} dabei</span>` : ''}
    <button type="button" class="seg ghost" data-action="remove-shift-row" title="Rolle entfernen" aria-label="Rolle entfernen">✕</button>
  </div>`;

function renderSuggestions(box) {
  const have = $$('.shift-role', box).map((i) => norm(i.value)).filter(Boolean);
  $('.shift-suggest', box).innerHTML = SUGGESTED_SHIFT_ROLES.filter((r) => !have.includes(norm(r)))
    .map((r) => `<button type="button" class="chip" data-action="add-shift-row" data-role="${esc(r)}">+ ${esc(r)}</button>`).join('');
}

/** Füllt den Bereich „Wer wird gebraucht?“ im Dialog. */
export function shiftEditor(box, shifts) {
  box.innerHTML = `
    <div class="shift-rows">${shifts.map(roleRow).join('')}</div>
    <div class="chips shift-suggest" aria-label="Rolle hinzufügen"></div>
    <button type="button" class="btn small" data-action="add-shift-row">+ Andere Rolle</button>
    <datalist id="shift-role-list">${SUGGESTED_SHIFT_ROLES.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>`;
  renderSuggestions(box);
}

export function readShiftEditor(box) {
  return $$('.shift-row', box).map((row) => ({
    id: row.dataset.id || undefined,
    role: $('.shift-role', row).value.trim(),
    needed: Number($('.shift-needed', row).value || 1),
  })).filter((s) => s.role);
}

// ---------- Benachrichtigen ----------

/** Schickt allen eine Push-Nachricht zur Veranstaltung und sagt, wie viele sie bekommen haben. */
export async function notifyEvent(id, { ask = true } = {}) {
  const event = await svc().getEvent(id);
  const t = shiftSummary(event);
  const reminder = t.filled > 0;
  if (ask && !(await confirmDialog(
    reminder ? `Alle, die Benachrichtigungen eingeschaltet haben, an „${event.title}“ erinnern? ${t.open ? `Noch frei: ${t.roles.filter((r) => r.open).map((r) => `${r.open}× ${r.role}`).join(', ')}.` : ''}`
      : `Alle, die Benachrichtigungen eingeschaltet haben, über „${event.title}“ informieren?`,
    'Senden',
  ))) return;
  try {
    const r = await svc().notifyEvent(id, { reminder });
    const without = r.withoutPush ? ` ${plural(r.withoutPush, 'Mitglied hat', 'Mitglieder haben')} Benachrichtigungen noch nicht eingeschaltet.` : '';
    toast(r.sent
      ? `Benachrichtigung an ${plural(r.people, 'Person', 'Personen')} geschickt.${without}`
      : `Noch hat niemand sonst Benachrichtigungen eingeschaltet.${r.members ? ' Die Veranstaltung steht aber für alle auf der Startseite unter „Leute gesucht“.' : ''}`);
  } catch (err) { ctx.handleError(err); }
}

// ---------- Aktionen ----------

const eventId = () => $('#event-view')?.dataset.event;

registerActions({
  'join-shift': (el) => svc().joinShift(eventId() ?? el.closest('[data-event]').dataset.event, el.dataset.shift),
  'leave-shift': async (el) => {
    if (el.dataset.user && !(await confirmDialog(`${el.closest('.slot').querySelector('.slot-name').firstChild.textContent.trim()} austragen?`, 'Austragen', true))) return;
    await svc().leaveShift(eventId(), el.dataset.shift, { userId: el.dataset.user });
  },
  'notify-event': () => notifyEvent(eventId()),
  'add-shift-row': (el) => {
    const box = el.closest('#event-shifts');
    $('.shift-rows', box).insertAdjacentHTML('beforeend', roleRow({ role: el.dataset.role ?? '' }));
    renderSuggestions(box);
    const rows = $$('.shift-row', box);
    const last = rows[rows.length - 1];
    (el.dataset.role ? $('.shift-needed', last) : $('.shift-role', last)).focus();
  },
  'remove-shift-row': (el) => {
    const box = el.closest('#event-shifts');
    el.closest('.shift-row').remove();
    renderSuggestions(box);
  },
  'push-enable': async () => {
    await ctx.backend.push.enable();
    toast('Benachrichtigungen sind auf diesem Gerät eingeschaltet.');
    ctx.render();
  },
});

registerChanges({
  'assign-shift': async (el) => {
    if (!el.value) return;
    await svc().joinShift(eventId(), el.dataset.shift, { userId: el.value });
  },
});

// Vorschläge aktualisieren, wenn jemand eine Rolle von Hand eintippt.
document.addEventListener('input', (e) => {
  if (e.target.classList?.contains('shift-role')) renderSuggestions(e.target.closest('#event-shifts'));
});
