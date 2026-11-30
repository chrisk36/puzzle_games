// The site: one page, one router. Every view is a real URL (History API); the server answers each
// of them with the same shell (unknown URLs with a 404 status), so links, back/forward and
// refresh all work.
//
//   /                    home: name, join by code, game cards, open rooms
//   /games/<id>          intro: goal, 3–5 bullets, tags, New game / Join game / Full rules
//   /games/<id>/rules    the full rulebook, tabbed, deep-linkable (#tab or #tab/section)
//   /room/<CODE>         the room (room.js)

import { SITE, GAMES, TYPES, SHOW_URL, gameById, playersLabel } from './registry.js';
import { h, raw, esc, toast, store } from './dom.js';
import { cover } from './covers.js';
import { loadRules, mountRulebook, parseTarget } from './rulebook.js';
import { mountRoom } from './room.js';

const Kit = window.HubKit;
const main = document.getElementById('main');

// Every game's identity (house tint, material, motif, display face), scoped to [data-game]. The
// plaques show every cover, so all of them load here.
for (const g of GAMES) {
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = `/static/games/${g.id}/identity.css`;
  l.dataset.identity = g.id;
  document.head.appendChild(l);
}
const who = document.getElementById('who');
document.getElementById('site-foot').textContent = SITE.footer;

// ---- routes ------------------------------------------------------------------------------------

function resolve(pathname) {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (p === '/') return { view: 'home' };
  let m = p.match(/^\/games\/([a-z0-9-]+)(\/rules)?$/);
  if (m && gameById(m[1])) return { view: m[2] ? 'rules' : 'intro', game: gameById(m[1]) };
  m = p.match(/^\/room\/([A-Za-z]{4})$/);
  if (m) return { view: 'room', code: m[1].toUpperCase() };
  return { view: '404' };
}

let current = null; // { unmount() } of the mounted view
let timers = [];

function go(path, { replace = false } = {}) {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  render();
  window.scrollTo(0, 0);
}

function render() {
  current?.unmount?.();
  current = null;
  for (const t of timers) clearInterval(t);
  timers = [];
  closeWho();
  const route = resolve(location.pathname);
  document.body.dataset.page = route.view;

  // Old invite links: /#ABCD (or a game's old page with #ABCD, which redirects to its intro).
  const hashCode = location.hash.replace(/^#/, '');
  if ((route.view === 'home' || route.view === 'intro') && /^[A-Za-z]{4}$/.test(hashCode)) {
    return go(`/room/${hashCode.toUpperCase()}`, { replace: true });
  }
  if (route.view === 'room' && location.pathname !== `/room/${route.code}`) history.replaceState(null, '', `/room/${route.code}`);

  if (route.view === 'home') home();
  else if (route.view === 'intro') intro(route.game);
  else if (route.view === 'rules') rulesPage(route.game);
  else if (route.view === 'room') current = mountRoom(main, route.code, { go });
  else notFound();

  if (route.view !== 'room') {
    document.title =
      route.view === 'home'
        ? `${SITE.name}: party games for friends`
        : route.view === 'intro'
          ? `${route.game.title} · ${SITE.name}`
          : route.view === 'rules'
            ? `${route.game.title} rules · ${SITE.name}`
            : `Page not found · ${SITE.name}`;
  }
  renderWho();
}

// Same-site links render here instead of reloading the page.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname.startsWith('/static/') || url.pathname.startsWith('/api/')) return;
  if (resolve(url.pathname).view === '404' && !a.hasAttribute('data-link')) return;
  e.preventDefault();
  if (url.pathname === location.pathname && url.hash) {
    history.replaceState(null, '', url.pathname + url.hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  go(url.pathname + url.search + url.hash);
});
window.addEventListener('popstate', render);

// Disabled controls that say why: a tap shows the reason (hover shows it via title).
document.addEventListener(
  'click',
  (e) => {
    const d = e.target.closest('[aria-disabled="true"]');
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const why = d.dataset.reason || d.title;
    if (why) showReason(d, why);
  },
  true,
);
let reasonEl = null;
let reasonTimer = null;
function showReason(el, text) {
  if (!reasonEl) {
    reasonEl = document.createElement('div');
    reasonEl.className = 'reason';
    reasonEl.setAttribute('role', 'status');
    document.body.appendChild(reasonEl);
  }
  reasonEl.textContent = text;
  reasonEl.hidden = false;
  const r = el.getBoundingClientRect();
  const w = Math.min(320, window.innerWidth - 24);
  reasonEl.style.left = `${Math.max(12, Math.min(r.left, window.innerWidth - w - 12))}px`;
  reasonEl.style.top = `${r.bottom + 8 + 40 > window.innerHeight ? r.top - 48 : r.bottom + 8}px`;
  clearTimeout(reasonTimer);
  reasonTimer = setTimeout(() => (reasonEl.hidden = true), 2600);
}

// ---- live counts ------------------------------------------------------------------------------

let health = null;
async function refreshHealth() {
  try {
    health = await (await fetch('/healthz', { cache: 'no-store' })).json();
  } catch {
    return;
  }
  for (const el of document.querySelectorAll('[data-live]')) {
    const v = health.games?.[el.dataset.live];
    el.textContent = v ? v.summary : 'Coming soon';
    el.classList.toggle('on', !!v?.players);
  }
}
const playable = (id) => !health || !!health.games?.[id];

function poll(fn, ms) {
  fn();
  timers.push(
    setInterval(() => {
      if (!document.hidden) fn();
    }, ms),
  );
}

// ---- pieces --------------------------------------------------------------------------------------

function gameTags(g, extra = []) {
  return h`<span class="tags">${g.season ? h`<span class="tag season">Season ${g.season}</span>` : ''}<span class="tag">${playersLabel(g)}</span>${extra.map(
    (t) => h`<span class="tag">${t}</span>`,
  )}<span class="tag">${TYPES[g.type] || g.type}</span></span>`;
}

/** One line of small meta for a plaque: players · type · season. */
const metaLine = (g) => [g.season ? `Season ${g.season}` : null, playersLabel(g), TYPES[g.type] || g.type].filter(Boolean).join(' · ');

function box(g) {
  return h`<a class="box" href="/games/${g.id}" data-link data-game="${g.id}">
    ${cover(g)}
    <span class="box-body">
      <span class="box-title">${g.title}</span>
      <span class="box-desc">${g.description}</span>
      <span class="box-meta"><span>${metaLine(g)}</span><span class="live-count" data-live="${g.id}"></span></span>
    </span></a>`;
}

const roomLink = (r) => {
  const g = gameById(r.game);
  return h`<tr>
    <td><span class="code-chip num">${r.code}</span></td>
    <td>${g ? g.title : r.game}</td>
    <td>${r.host || ''}</td>
    <td class="r num">${r.players}/${r.max}</td>
    <td class="r"><a class="btn sm" href="/room/${r.code}" data-link data-needs-name>Join</a></td></tr>`;
};

function openRoomsTable(list) {
  if (!list.length) return h`<p class="muted empty-rooms">No open rooms right now.</p>`;
  return h`<div class="panel rooms-panel"><table class="table rooms-table">
    <thead><tr><th scope="col">Code</th><th scope="col">Game</th><th scope="col">Host</th><th scope="col" class="r">Players</th><th scope="col"><span class="sr-only">Join</span></th></tr></thead>
    <tbody>${list.map(roomLink)}</tbody></table></div>`;
}

async function fetchRooms() {
  try {
    const r = await fetch('/api/rooms', { cache: 'no-store' });
    return (await r.json()).rooms || [];
  } catch {
    return null;
  }
}

/** A room-code entry like a keypad lock: four boxes; one real input sits over them. */
function keypad(id, statusId) {
  return h`<span class="keypad">
    <span class="keypad-cells" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
    <input class="code-input" id="${id}" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false"
      inputmode="text" aria-describedby="${statusId}" />
  </span>`;
}

/** A 4-letter code input: letters only, capitals; the boxes show which letters are in. */
function codeInputHandlers(input, onCode) {
  const cells = [...input.parentElement.querySelectorAll('.keypad-cells i')];
  const paint = () => {
    const n = input.value.length;
    const focused = document.activeElement === input;
    cells.forEach((c, i) => {
      c.classList.toggle('filled', i < n);
      c.classList.toggle('next', focused && i === Math.min(n, 3));
    });
  };
  input.addEventListener('input', () => {
    const v = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    if (v !== input.value) input.value = v;
    paint();
    onCode(v);
  });
  input.addEventListener('focus', paint);
  input.addEventListener('blur', paint);
  paint();
}

async function lookUp(code) {
  try {
    const r = await fetch(`/api/rooms/${code}`, { cache: 'no-store' });
    if (r.status === 404) return { missing: true };
    return await r.json();
  } catch {
    return { offline: true };
  }
}

function describeRoom(info) {
  if (info.missing) return { text: 'No room with that code.', bad: true };
  if (info.offline) return { text: "Can't reach the server right now.", bad: true };
  const g = gameById(info.game);
  const title = g ? g.title : info.game;
  // One pattern: game · whose room · state.
  const whose = info.host ? `${info.host}'s room` : 'open room';
  const count = `${info.players}/${info.max} players`;
  if (info.status === 'playing') {
    return info.canJoin ? { text: `${title} · ${whose} · in progress, ${count}`, ok: true } : { text: `${title} · ${whose} · in progress, watch only` };
  }
  if (!info.canJoin) return { text: `${title} · ${whose} · full, ${count}`, bad: true };
  return { text: `${title} · ${whose} · ${count}`, ok: true };
}

/** Require a name before going into a room. Returns true if one is set. */
function needName(focusSel) {
  if (Kit.getName()) return true;
  const field = document.querySelector(focusSel || '#home-name, #intro-name');
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    const err = document.getElementById(field.getAttribute('aria-describedby').split(' ')[0]);
    if (err) err.textContent = Kit.problem('');
    field.focus();
  } else {
    openWho(Kit.problem(''));
  }
  return false;
}

/** The name field. `inline`: the label sits beside the box and there is no hint line (the intro,
 *  where the actions follow right below). */
function nameField(id, errId, { inline = false } = {}) {
  const name = Kit.getName();
  return h`<div class="field ${inline ? 'inline' : ''}"><label class="label" for="${id}">Your name</label>
    <input class="input" id="${id}" maxlength="16" autocomplete="nickname" spellcheck="false" value="${name}"
      placeholder="Up to 16 characters" aria-describedby="${errId}${inline ? '' : ` ${id}-hint`}" />
    ${inline ? '' : h`<p class="field-hint" id="${id}-hint" ${name ? 'hidden' : ''}>Enter a name to start or join a room.</p>`}
    <p class="err" id="${errId}" role="alert"></p></div>`;
}
/** Save the name as it's typed (when it's valid); show what's wrong when it isn't. */
function wireNameField(input, errEl) {
  const hint = document.getElementById(`${input.id}-hint`);
  input.addEventListener('input', () => {
    const v = input.value;
    if (!Kit.clean(v)) {
      // Cleared: forget the name, and ask for one.
      Kit.clearName();
      errEl.textContent = '';
      input.removeAttribute('aria-invalid');
      if (hint) hint.hidden = false;
      return;
    }
    if (hint) hint.hidden = true;
    const p = Kit.problem(v);
    errEl.textContent = p;
    input.setAttribute('aria-invalid', p ? 'true' : 'false');
    if (!p) Kit.setName(v);
  });
}

// ---- home ------------------------------------------------------------------------------------------

function home() {
  main.innerHTML = h`<div class="wrap home">
    <section class="desk" aria-label="Your name and room code">
      <div class="desk-lede">
        <h1>Party games for friends.</h1>
        <p>Everyone plays for themselves. Pick a game below, or enter a room code.</p>
      </div>
      <div class="desk-entry">
        <form class="name-card" data-form="name" novalidate>${nameField('home-name', 'home-name-err')}</form>
        <form class="join-card" data-form="code" novalidate>
          <label class="label" for="join-code">Join a room</label>
          ${keypad('join-code', 'join-status')}
          <button class="btn primary" type="submit">Join room</button>
          <p class="join-status" id="join-status" role="status">4-letter code</p>
        </form>
      </div>
    </section>
    <section class="home-games" aria-labelledby="games-h">
      <h2 id="games-h" class="section-h">Games</h2>
      <div class="shelf">${GAMES.map(box)}</div>
    </section>
    <section class="home-rooms" aria-labelledby="rooms-h">
      <h2 id="rooms-h" class="section-h">Open rooms</h2>
      <div id="open-rooms"><p class="muted empty-rooms">Looking for open rooms…</p></div>
    </section>
  </div>`.s;

  wireNameField(main.querySelector('#home-name'), main.querySelector('#home-name-err'));
  main.querySelector('[data-form="name"]').addEventListener('submit', (e) => e.preventDefault());

  const codeEl = main.querySelector('#join-code');
  const status = main.querySelector('#join-status');
  let seq = 0;
  const setStatus = (text, cls = '') => {
    status.textContent = text;
    status.className = `join-status ${cls}`;
  };
  codeInputHandlers(codeEl, async (code) => {
    const mine = ++seq;
    if (code.length < 4) return setStatus('4-letter code');
    setStatus(`Looking up ${code}…`);
    const d = describeRoom(await lookUp(code));
    if (mine === seq) setStatus(d.text, d.bad ? 'bad' : d.ok ? 'ok' : '');
  });
  main.querySelector('[data-form="code"]').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = codeEl.value;
    if (code.length !== 4) {
      setStatus('Enter all 4 letters of the code.', 'bad');
      codeEl.focus();
      return;
    }
    if (!needName('#home-name')) return;
    go(`/room/${code}`);
  });

  const roomsEl = main.querySelector('#open-rooms');
  poll(async () => {
    const list = await fetchRooms();
    if (list) roomsEl.innerHTML = openRoomsTable(list).s;
  }, 10_000);
  poll(refreshHealth, 15_000);
  if (!health) Kit.wakeWhile(refreshHealth());
}

// Joining from a list needs a name too.
document.addEventListener(
  'click',
  (e) => {
    const a = e.target.closest('[data-needs-name]');
    if (a && !Kit.getName()) {
      e.preventDefault();
      e.stopPropagation();
      needName();
    }
  },
  true,
);

// ---- intro -------------------------------------------------------------------------------------------

async function intro(g) {
  main.innerHTML = h`<div class="wrap intro"><p class="muted">Loading ${g.title}…</p></div>`.s;
  let rules;
  try {
    rules = await loadRules(g.id);
  } catch {
    rules = null;
  }
  if (resolve(location.pathname).game !== g) return; // navigated away meanwhile
  const it = rules?.intro || { goal: g.description, bullets: [], tags: {} };
  const tags = it.tags || {};
  main.innerHTML = h`<div class="wrap intro" data-game="${g.id}">
    <a class="back" href="/" data-link><span aria-hidden="true">←</span> All games</a>
    <div class="intro-grid">
      <div class="intro-side">
        <div class="intro-art">${cover(g)}</div>
        ${g.credit ? h`<p class="credit-line">${g.credit} Unofficial and not affiliated with Netflix. <a href="${SHOW_URL}" target="_blank" rel="noopener">Watch the show</a>.</p>` : ''}
      </div>
      <div class="intro-main">
        <span class="tags">${g.season ? h`<span class="tag season">Season ${g.season}</span>` : ''}<span class="tag">${tags.players || playersLabel(g)}</span>${tags.length ? h`<span class="tag">${tags.length}</span>` : ''}<span class="tag">${tags.type || TYPES[g.type] || g.type}</span></span>
        <h1>${g.title}</h1>
        <p class="goal">${it.goal}</p>
        <ol class="bullets">${it.bullets.map((b) => h`<li>${b}</li>`)}</ol>
        ${Kit.getName() ? '' : h`<div class="intro-name">${nameField('intro-name', 'intro-name-err', { inline: true })}</div>`}
        <div class="intro-actions">
          <button class="btn primary lg" data-do="new" ${playable(g.id) ? '' : raw('aria-disabled="true" data-reason="This game isn\'t ready yet."')}>New game</button>
          <button class="btn secondary lg" data-do="join" aria-expanded="false" aria-controls="intro-join">Join game</button>
          <a class="btn ghost lg" href="/games/${g.id}/rules#overview" data-link>Full rules</a>
        </div>
        <p class="err" id="intro-err" role="alert"></p>
        <form class="intro-join" id="intro-join" data-form="code" hidden novalidate>
          <label class="label" for="intro-code">Room code</label>
          <div class="join-row">${keypad('intro-code', 'intro-status')}
            <button class="btn secondary lg" type="submit">Join room</button></div>
          <p class="join-status" id="intro-status" role="status"></p>
          <div id="intro-rooms"></div>
        </form>
      </div>
    </div>
  </div>`.s;

  const nameEl = main.querySelector('#intro-name');
  if (nameEl) wireNameField(nameEl, main.querySelector('#intro-name-err'));
  const err = main.querySelector('#intro-err');
  const joinForm = main.querySelector('#intro-join');
  const status = main.querySelector('#intro-status');
  const codeEl = main.querySelector('#intro-code');

  main.querySelector('[data-do="new"]').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (!needName('#intro-name')) return;
    b.disabled = true;
    b.textContent = 'Opening a room…';
    err.textContent = '';
    try {
      const r = await Kit.wakeWhile(
        fetch('/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: g.id, name: Kit.getName() }) }),
      );
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Could not open a room.');
      store.set(`parlor.seat.${j.code}`, j.token, 'sessionStorage');
      store.set(`parlor.seat.${j.code}`, j.token);
      go(`/room/${j.code}`);
    } catch (ex) {
      err.textContent = ex.message === 'Failed to fetch' ? "Can't reach the server. Try again." : ex.message;
      b.disabled = false;
      b.textContent = 'New game';
    }
  });

  main.querySelector('[data-do="join"]').addEventListener('click', async (e) => {
    const open = joinForm.hidden;
    joinForm.hidden = !open;
    e.currentTarget.setAttribute('aria-expanded', String(open));
    if (!open) return;
    codeEl.focus({ preventScroll: true });
    joinForm.scrollIntoView({ block: 'nearest' });
    const list = await fetchRooms();
    const mine = (list || []).filter((r) => r.game === g.id);
    main.querySelector('#intro-rooms').innerHTML = mine.length ? openRoomsTable(mine).s : '';
    if (mine.length) joinForm.scrollIntoView({ block: 'nearest' });
  });

  let seq = 0;
  codeInputHandlers(codeEl, async (code) => {
    const mine = ++seq;
    if (code.length < 4) return (status.textContent = '');
    status.textContent = `Looking up ${code}…`;
    const d = describeRoom(await lookUp(code));
    if (mine === seq) {
      status.textContent = d.text;
      status.className = `join-status ${d.bad ? 'bad' : d.ok ? 'ok' : ''}`;
    }
  });
  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (codeEl.value.length !== 4) {
      status.textContent = 'Enter all 4 letters of the code.';
      status.className = 'join-status bad';
      return codeEl.focus();
    }
    if (!needName('#intro-name')) return;
    go(`/room/${codeEl.value}`);
  });
  refreshHealth().then(() => {
    const b = main.querySelector('[data-do="new"]');
    if (b && !playable(g.id)) {
      b.setAttribute('aria-disabled', 'true');
      b.dataset.reason = "This game isn't ready yet.";
    }
  });
}

// ---- rulebook page ------------------------------------------------------------------------------

async function rulesPage(g) {
  main.innerHTML = h`<div class="wrap rules-page"><p class="muted">Loading the rules…</p></div>`.s;
  let rules;
  try {
    rules = await loadRules(g.id);
  } catch {
    main.innerHTML = h`<div class="wrap rules-page"><h1>Couldn't load the rules</h1><p class="muted">Refresh to try again.</p></div>`.s;
    return;
  }
  if (resolve(location.pathname).game !== g) return;
  main.innerHTML = h`<div class="wrap rules-page">
    <a class="back" href="/games/${g.id}" data-link><span aria-hidden="true">←</span> ${g.title}</a>
    <div class="rules-head"><div class="eyebrow">Rulebook</div><h1>${g.title}</h1></div>
    <div id="rb"></div>
  </div>`.s;
  const start = parseTarget(rules, location.hash) || { tab: 'overview', section: null };
  const rb = mountRulebook(main.querySelector('#rb'), rules, {
    gameId: g.id,
    tab: start.tab,
    section: start.section,
    prefix: 'rp',
    onSelect: (tab, section) => history.replaceState(null, '', `${location.pathname}#${section ? `${tab}/${section}` : tab}`),
  });
  const onHash = () => {
    const t = parseTarget(rules, location.hash);
    if (t) rb.select(t.tab, t.section, { quiet: true });
  };
  window.addEventListener('hashchange', onHash);
  current = { unmount: () => window.removeEventListener('hashchange', onHash) };
}

// ---- 404 -------------------------------------------------------------------------------------------

function notFound() {
  main.innerHTML = h`<div class="wrap notfound">
    <div class="code-tiles small" aria-hidden="true"><span class="tile">4</span><span class="tile">0</span><span class="tile">4</span></div>
    <h1>Page not found</h1>
    <p class="muted">There's no page at this address.</p>
    <a class="btn primary" href="/" data-link>Go to the home page</a></div>`.s;
}

// ---- "Playing as" chip ---------------------------------------------------------------------------

let pop = null;
function renderWho() {
  const name = Kit.getName();
  who.classList.toggle('unset', !name);
  who.innerHTML = name ? h`<span>Playing as</span> <b>${name}</b>`.s : 'Set your name';
  who.setAttribute('aria-label', name ? `Playing as ${name}. Change name` : 'Set your name');
}
function openWho(message = '') {
  if (document.body.dataset.page === 'home') {
    const f = document.getElementById('home-name');
    if (f) {
      if (message) document.getElementById('home-name-err').textContent = message;
      f.focus();
      return;
    }
  }
  closeWho();
  pop = document.createElement('form');
  pop.className = 'who-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Your name');
  pop.noValidate = true;
  pop.innerHTML = h`${nameField('who-name', 'who-err')}<div class="row"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-close>Cancel</button></div>`.s;
  document.body.appendChild(pop);
  // Under the chip, right edges flush.
  const at = who.getBoundingClientRect();
  pop.style.top = `${Math.round(at.bottom + window.scrollY + 8)}px`;
  pop.style.right = `${Math.max(16, Math.round(document.documentElement.clientWidth - at.right))}px`;
  const input = pop.querySelector('#who-name');
  if (message) pop.querySelector('#who-err').textContent = message;
  input.focus();
  input.select();
  pop.addEventListener('submit', (e) => {
    e.preventDefault();
    const p = Kit.setName(input.value);
    if (p) {
      pop.querySelector('#who-err').textContent = p;
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    closeWho();
    who.focus();
  });
  pop.querySelector('[data-close]').addEventListener('click', () => {
    closeWho();
    who.focus();
  });
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeWho();
      who.focus();
    }
  });
}
function closeWho() {
  pop?.remove();
  pop = null;
}
who.addEventListener('click', () => (pop ? closeWho() : openWho()));
document.addEventListener('pointerdown', (e) => {
  if (pop && !pop.contains(e.target) && e.target !== who && !who.contains(e.target)) closeWho();
});
window.addEventListener('hub:name', () => {
  renderWho();
  const f = document.getElementById('home-name');
  if (f && document.activeElement !== f) f.value = Kit.getName();
});

render();
