// The rules and help system, shared by every game. All rule text lives in games/<id>/rules.js:
//
//   export default {
//     intro: { goal, bullets: [3–5 strings], tags: { players, length, type } },
//     tabs: [{ id, label?, sections: [{ id?, heading, body?, steps?, table?, example? }] }],
//     phaseToTab: { <phase id>: '<tab id>' | '<tab id>/<section id>' },
//   }
//
// Three surfaces read it: the intro (app.js), the rulebook (a page at /games/<id>/rules, or a
// drawer over the play screen) and the "?" hints on the play screen. Nothing here is per game.

import { h, raw, esc, fmt, fmtClock, store } from './dom.js';
import { TAB_ORDER } from './registry.js';

const cache = new Map();
/** The rules data for a game (cached). */
export function loadRules(gameId) {
  if (!cache.has(gameId)) {
    cache.set(
      gameId,
      import(`/static/games/${gameId}/rules.js`).then((m) => m.default),
    );
  }
  return cache.get(gameId);
}

export const slug = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
export const sectionId = (sec) => sec.id || slug(sec.heading);
const tabLabel = (tab) => tab.label || TAB_ORDER.find((t) => t.id === tab.id)?.label || tab.id;

/** "tab" or "tab/section" -> { tab, section } (the tab must exist). */
export function parseTarget(rules, target) {
  const [tab, section] = String(target || '').replace(/^#/, '').split('/');
  return rules.tabs.some((t) => t.id === tab) ? { tab, section: section || null } : null;
}

// ---- memory: the last tab per game, for this browser session ---------------------------------

const memKey = (gameId) => `parlor.rules.${gameId}`;
function remember(gameId, tab, phase) {
  store.set(memKey(gameId), JSON.stringify({ tab, phase: phase ?? null }), 'sessionStorage');
}
function recall(gameId) {
  try {
    return JSON.parse(store.get(memKey(gameId), 'sessionStorage')) || null;
  } catch {
    return null;
  }
}

/**
 * Which tab to open in play. The tab for the current phase, unless the player already moved to
 * another tab during this same phase; with no phase match, the last tab they used.
 */
export function tabForPhase(rules, gameId, phase) {
  const mapped = phase ? parseTarget(rules, rules.phaseToTab?.[phase]) : null;
  const mem = recall(gameId);
  const memOk = mem && rules.tabs.some((t) => t.id === mem.tab);
  if (mapped) return memOk && mem.phase === phase ? { tab: mem.tab, section: null } : mapped;
  return memOk ? { tab: mem.tab, section: null } : { tab: 'overview', section: null };
}

// ---- rendering -------------------------------------------------------------------------------

const paras = (body) => (Array.isArray(body) ? body : body ? [body] : []).map((p) => h`<p>${raw(fmt(p))}</p>`);
const steps = (list) => (list?.length ? h`<ol class="rb-steps">${list.map((s) => h`<li>${raw(fmt(s))}</li>`)}</ol>` : '');
// A cell that is a number: a count, a time, a range ("2–5", "1 to 10"), an ordinal, a duration
// ("30 s"), optionally followed by a short note in brackets ("2 (both forced)").
const NUM = /^([−+-]?\d+(?:[:.]\d+)?(?:st|nd|rd|th)?(?:\s?(?:–|to)\s?\d+)?(?:\s?(?:s|seconds|min))?)(\s\(.*\))?$/;
/** Which columns hold only numbers. Those are set in mono, and right-aligned after the first. */
function numericColumns(t) {
  const n = Math.max(0, ...t.rows.map((r) => r.length));
  return Array.from({ length: n }, (_, i) => t.rows.every((r) => NUM.test(String(r[i] ?? '').trim())));
}
function numCell(c) {
  const [, n, note] = String(c).trim().match(NUM);
  return h`<span class="num">${n}</span>${note ? h`<span class="rb-note">${note}</span>` : ''}`;
}
function table(t) {
  if (!t) return '';
  const num = numericColumns(t);
  const cls = (i) => (num[i] ? (i === 0 ? 'num' : 'r') : '');
  return h`<div class="rb-table-wrap"><table class="table rb-table">
    ${t.caption ? h`<caption>${t.caption}</caption>` : ''}
    ${t.head ? h`<thead><tr>${t.head.map((c, i) => h`<th scope="col" class="${i > 0 ? cls(i) : ''}">${c}</th>`)}</tr></thead>` : ''}
    <tbody>${t.rows.map(
      (r) =>
        h`<tr>${r.map((c, i) => {
          const body = num[i] ? numCell(c) : raw(fmt(c));
          return i === 0 ? h`<th scope="row" class="${cls(i)}">${body}</th>` : h`<td class="${cls(i)}">${body}</td>`;
        })}</tr>`,
    )}</tbody>
  </table></div>`;
}
function example(ex) {
  if (!ex) return '';
  const e = typeof ex === 'string' ? { body: ex } : ex;
  return h`<div class="rb-example"><div class="eyebrow">${e.title || 'Example'}</div>${paras(e.body)}${steps(e.steps)}${table(e.table)}</div>`;
}

function panelHtml(rules, tab, prefix) {
  return h`${tab.sections.map(
    (sec) => h`<section class="rb-sec" id="${prefix}-${tab.id}-${sectionId(sec)}" data-section="${sectionId(sec)}">
      <h3>${sec.heading}</h3>${paras(sec.body)}${steps(sec.steps)}${table(sec.table)}${example(sec.example)}</section>`,
  )}`;
}

/**
 * Render a tabbed rulebook into `root`. Returns { select(tab, section) }.
 * opts: gameId, tab, section, prefix (unique id prefix), onSelect(tab) (e.g. to update the URL),
 * phase (remembered with the tab in play; a value or a function that returns the current phase).
 */
export function mountRulebook(root, rules, { gameId, tab = 'overview', section = null, prefix = 'rb', onSelect, phase } = {}) {
  const tabs = rules.tabs;
  root.innerHTML = h`<div class="rulebook">
    <div class="rb-tabs" role="tablist" aria-label="Rules">
      ${tabs.map(
        (t) => h`<button type="button" role="tab" class="rb-tab" id="${prefix}-tab-${t.id}" data-tab="${t.id}"
          aria-controls="${prefix}-panel" aria-selected="false" tabindex="-1">${tabLabel(t)}</button>`,
      )}
    </div>
    <div class="rb-panel" id="${prefix}-panel" role="tabpanel" tabindex="0"></div>
  </div>`.s;
  const list = root.querySelector('.rb-tabs');
  const panel = root.querySelector('.rb-panel');
  const buttons = [...root.querySelectorAll('.rb-tab')];
  let current = null;
  const phaseNow = () => (typeof phase === 'function' ? phase() : phase);

  function select(id, sec = null, { focus = false, quiet = false } = {}) {
    const t = tabs.find((x) => x.id === id) || tabs[0];
    if (t.id !== current) {
      current = t.id;
      for (const b of buttons) {
        const on = b.dataset.tab === t.id;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        b.classList.toggle('on', on);
      }
      panel.setAttribute('aria-labelledby', `${prefix}-tab-${t.id}`);
      panel.innerHTML = panelHtml(rules, t, prefix).s;
      panel.scrollTop = 0;
      const btn = buttons.find((b) => b.dataset.tab === t.id);
      // Keep the chosen tab in view in a scrolling tab bar (phones).
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (gameId) remember(gameId, t.id, phaseNow());
      if (!quiet) onSelect?.(t.id, null);
    }
    if (focus) buttons.find((b) => b.dataset.tab === t.id).focus();
    if (sec) {
      const el = panel.querySelector(`[data-section="${CSS.escape(sec)}"]`);
      if (el) {
        el.scrollIntoView({ block: 'start' });
        el.classList.remove('flash');
        void el.offsetWidth;
        el.classList.add('flash');
        if (!quiet) onSelect?.(t.id, sec);
      }
    }
  }

  list.addEventListener('click', (e) => {
    const b = e.target.closest('.rb-tab');
    if (b) select(b.dataset.tab, null, { focus: true });
  });
  list.addEventListener('keydown', (e) => {
    const i = buttons.findIndex((b) => b.dataset.tab === current);
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % buttons.length;
    else if (e.key === 'ArrowLeft') j = (i - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = buttons.length - 1;
    if (j === null) return;
    e.preventDefault();
    select(buttons[j].dataset.tab, null, { focus: true });
  });

  select(tab, null, { quiet: true });
  if (section) requestAnimationFrame(() => select(tab, section, { quiet: true }));
  return { select, get tab() { return current; } };
}

// ---- the drawer: the rulebook over the play screen ------------------------------------------
// Never a modal: the game keeps running and stays usable. On wide screens the page makes room for
// the drawer (nothing is covered); on phones it is a bottom sheet under the sticky status bar.
// Its own header repeats the phase and the countdown, and says "Your turn" when it is.

let drawer = null;
let returnFocus = null;
let hudFn = null;
let openPhase = null;
// The phase right now (it can change while the drawer is open), so a tab the player picks is
// remembered against the phase they picked it in.
const livePhase = () => hudFn?.()?.phase ?? openPhase;
let hudTimer = null;

function ensureDrawer() {
  if (drawer) return drawer;
  drawer = document.createElement('aside');
  drawer.className = 'drawer';
  drawer.id = 'rules-drawer';
  drawer.setAttribute('aria-labelledby', 'drawer-title');
  drawer.hidden = true;
  drawer.innerHTML = `<div class="drawer-head">
      <div class="drawer-titles"><div class="eyebrow">Rules</div><h2 id="drawer-title"></h2></div>
      <button type="button" class="btn ghost drawer-x" aria-label="Close rules">${closeIcon}</button>
    </div>
    <div class="drawer-hud" aria-live="off"></div>
    <div class="drawer-turn" role="status" hidden>Your turn</div>
    <div class="drawer-body"></div>`;
  document.body.appendChild(drawer);
  drawer.querySelector('.drawer-x').addEventListener('click', () => closeRules());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isRulesOpen()) {
      e.preventDefault();
      closeRules();
    }
  });
  // Tapping outside closes it. The click lands on what was under the pointer first; only then does
  // the drawer close (closing reflows the page, which would otherwise move the target).
  document.addEventListener(
    'click',
    (e) => {
      if (!isRulesOpen()) return;
      if (drawer.contains(e.target) || e.target.closest('[data-rules], [data-open-rules]')) return;
      setTimeout(() => closeRules({ restoreFocus: false }), 0);
    },
    true,
  );
  return drawer;
}

const closeIcon =
  '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

export const isRulesOpen = () => !!drawer && !drawer.hidden;

/**
 * Open the rules drawer.
 * opts: gameId, title, target ({ tab, section } or null), phase, hud() -> { label, deadline, turn, yourTurn, now }
 */
export async function openRules({ gameId, title, target = null, phase = null, hud = null }) {
  const rules = await loadRules(gameId);
  const d = ensureDrawer();
  if (!isRulesOpen()) returnFocus = document.activeElement;
  d.querySelector('#drawer-title').textContent = `${title}`;
  hudFn = hud;
  openPhase = phase;
  const pick = target || tabForPhase(rules, gameId, phase);
  const body = d.querySelector('.drawer-body');
  if (!d._rb || d._game !== gameId) {
    d._rb = mountRulebook(body, rules, { gameId, tab: pick.tab, section: pick.section, prefix: 'dr', phase: livePhase });
    d._game = gameId;
  } else {
    d._rb.select(pick.tab, pick.section, { quiet: true });
  }
  d.hidden = false;
  document.body.classList.add('rules-open');
  paintHud();
  clearInterval(hudTimer);
  hudTimer = setInterval(paintHud, 250);
  requestAnimationFrame(() => d.querySelector('.rb-tab[aria-selected="true"]')?.focus({ preventScroll: true }));
}

export function closeRules({ restoreFocus = true } = {}) {
  if (!isRulesOpen()) return;
  drawer.hidden = true;
  document.body.classList.remove('rules-open');
  clearInterval(hudTimer);
  if (restoreFocus && returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
}

/** Forget the drawer (leaving a room). */
export function resetRules() {
  closeRules({ restoreFocus: false });
  if (drawer) {
    drawer._rb = null;
    drawer._game = null;
  }
  hudFn = null;
}

function paintHud() {
  if (!drawer) return;
  const info = hudFn?.();
  const el = drawer.querySelector('.drawer-hud');
  const turn = drawer.querySelector('.drawer-turn');
  if (!info) {
    el.hidden = true;
    turn.hidden = true;
    return;
  }
  el.hidden = false;
  const left = info.deadline ? info.deadline - info.now() : null;
  el.innerHTML = h`<span class="drawer-phase">${info.label || ''}</span>
    ${left !== null ? h`<span class="timer ${left <= 10_000 && info.yourTurn ? 'low' : ''}">${fmtClock(left)}</span>` : ''}
    ${info.turn && !info.yourTurn ? h`<span class="drawer-who">${info.turn}</span>` : ''}`.s;
  turn.hidden = !info.yourTurn;
}

export { esc };
