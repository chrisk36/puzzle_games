// The room page (/room/<CODE>): joining, the waiting room, the Main Match and the results.
//
// The room system (lib/rooms.js) is the same for every game. While the Main Match runs, this page
// draws the status bar (round, phase, countdown, whose turn, Rules, Leave) from the engine's `hud`
// and hands the rest of the screen to the game's play screen, games/<id>/public/client.js:
//
//   export function mount(root, ctx) { ...; return { update(game, room), unmount() } }
//
// ctx: { you, act(action) -> Promise<{ok, error}>, now(), name(id), seat(id), hint(tab, section,
//        label), openRules(tab, section), dimChrome(on), toast(msg), h, raw, esc, fmtClock }

import { gameById, playersLabel, TYPES } from './registry.js';
import { h, raw, esc, fmtClock, toast, store } from './dom.js';
import { openRules, closeRules, resetRules, parseTarget, loadRules, isRulesOpen } from './rulebook.js';
import { cover } from './covers.js';

const Kit = window.HubKit;
const seatKey = (code) => `parlor.seat.${code}`;

function loadSocketIO() {
  if (window.io) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/socket.io/socket.io.min.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the game. Check your connection and refresh.'));
    document.head.appendChild(s);
  });
}

const clientCache = new Map();
function loadClient(gameId) {
  if (!clientCache.has(gameId)) {
    if (!document.querySelector(`link[data-game-css="${gameId}"]`)) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = `/static/games/${gameId}/client.css`;
      l.dataset.gameCss = gameId;
      document.head.appendChild(l);
    }
    clientCache.set(gameId, import(`/static/games/${gameId}/client.js`));
  }
  return clientCache.get(gameId);
}

/**
 * Mount the room page into `main`. Returns { unmount() }.
 * `go(path)` navigates within the site.
 */
export function mountRoom(main, code, { go }) {
  let alive = true;
  const ui = {
    socket: null,
    state: null,
    skew: 0,
    connected: false,
    everConnected: false,
    you: null,
    screen: 'connecting', // connecting | gone | replaced | in-use | room
    inUseName: '',
    joinError: '',
    joinBusy: false,
    autoJoinTried: false,
    watching: false,
    leaving: false,
    game: null, // { id, mod, view, rootEl }
    lastTitle: '',
  };
  const meta = () => gameById(ui.state?.room.game);
  const token = () => store.get(seatKey(code), 'sessionStorage') || store.get(seatKey(code));
  const ownsToken = () => !!store.get(seatKey(code), 'sessionStorage');
  const saveToken = (t) => {
    store.set(seatKey(code), t, 'sessionStorage');
    store.set(seatKey(code), t);
  };
  const now = () => Date.now() + ui.skew;

  main.innerHTML = h`<div class="room-page"><div class="net" id="net" role="status" hidden>Reconnecting…</div><div id="room-body"></div></div>`.s;
  const body = main.querySelector('#room-body');
  const net = main.querySelector('#net');
  paint();

  loadSocketIO()
    .then(() => {
      if (!alive) return;
      connect();
    })
    .catch((e) => {
      ui.screen = 'error';
      ui.error = e.message;
      paint();
    });

  // ---- socket --------------------------------------------------------------------------------

  function connect() {
    const socket = window.io({ auth: { code }, reconnectionDelayMax: 4000, transports: ['websocket', 'polling'] });
    ui.socket = socket;
    let first;
    Kit.wakeWhile(new Promise((r) => (first = r)));
    socket.on('connect', () => {
      first();
      ui.connected = true;
      ui.everConnected = true;
      hello(false);
      paint();
    });
    socket.on('connect_error', () => {
      if (!ui.everConnected) return; // still waking up; the waking screen is showing
    });
    socket.on('disconnect', (reason) => {
      ui.connected = false;
      if (reason === 'io server disconnect' && ui.screen !== 'gone') setTimeout(() => alive && socket.connect(), 1000);
      paint();
    });
    socket.on('gone', () => {
      first();
      ui.screen = 'gone';
      saveToken(null);
      socket.close();
      paint();
    });
    socket.on('replaced', () => {
      ui.screen = 'replaced';
      ui.you = null;
      store.set(seatKey(code), null, 'sessionStorage');
      paint();
    });
    socket.on('state', (s) => {
      ui.skew = s.now - Date.now();
      ui.state = s;
      ui.you = s.room.you;
      if (ui.screen === 'connecting') ui.screen = 'room';
      maybeAutoJoin();
      paint();
    });
  }

  function emit(event, payload = {}) {
    return new Promise((resolve) => {
      if (!ui.socket || !ui.connected) return resolve({ ok: false, error: 'You are offline. Reconnecting…' });
      ui.socket.timeout(8000).emit(event, payload, (err, res) => {
        if (err) return resolve({ ok: false, error: 'No answer from the server. Try again.' });
        resolve(res || { ok: false, error: 'Something went wrong.' });
      });
    });
  }

  async function hello(takeover) {
    const t = token();
    const res = await emit('hello', { token: t, takeover: takeover || ownsToken() });
    if (!res.ok) return;
    if (res.you) {
      saveToken(t);
      ui.you = res.you;
      ui.screen = 'room';
    } else if (res.code === 'in-use') {
      ui.screen = 'in-use';
      ui.inUseName = res.name;
    } else {
      if (t) saveToken(null); // the server doesn't know that seat any more (it restarted, or you left)
      if (ui.screen !== 'gone') ui.screen = 'room';
    }
    paint();
  }

  async function join(name) {
    ui.joinBusy = true;
    ui.joinError = '';
    paint();
    const res = await emit('join', { name });
    ui.joinBusy = false;
    if (res.ok) {
      saveToken(res.token);
      ui.you = res.you;
      ui.watching = false;
      Kit.setName(res.name);
    } else {
      ui.joinError = res.error;
    }
    paint();
    return res;
  }

  // Coming in with a saved name: take a seat straight away (once). A taken name or a full room
  // falls back to the join form, which says why.
  function maybeAutoJoin() {
    const s = ui.state;
    if (ui.autoJoinTried || ui.you || !s || ui.screen !== 'room') return;
    if (!s.room.canJoin) return;
    const name = Kit.getName();
    if (!name) return;
    ui.autoJoinTried = true;
    join(name);
  }

  async function act(action) {
    const res = await emit('act', action);
    if (!res.ok && res.error) toast(res.error, { kind: 'warn' });
    return res;
  }

  // ---- rules -----------------------------------------------------------------------------------

  function hudInfo() {
    const s = ui.state;
    const hud = s?.game?.hud;
    if (!s || s.room.status !== 'playing' || !hud) return null;
    return { phase: hud.phase, label: hud.label, deadline: hud.deadline, now, yourTurn: !!hud.yourTurn, turn: turnText(hud) };
  }

  function rules(target) {
    const s = ui.state;
    if (!s) return;
    const g = meta();
    const phase = s.room.status === 'playing' ? s.game?.hud?.phase : 'lobby';
    // In the waiting room and on the results screen, the rulebook opens at the Overview.
    const t = target || (s.room.status === 'playing' ? null : { tab: s.room.status === 'over' ? 'end' : 'overview', section: null });
    openRules({ gameId: g.id, title: `${g.title}`, target: t, phase, hud: hudInfo });
  }

  // ---- painting ---------------------------------------------------------------------------------

  function paint() {
    if (!alive) return;
    net.hidden = !(ui.everConnected && !ui.connected && ui.screen !== 'gone');
    const s = ui.state;
    let view;
    if (ui.screen === 'error') view = 'error';
    else if (ui.screen === 'gone') view = 'gone';
    else if (ui.screen === 'replaced') view = 'replaced';
    else if (ui.screen === 'in-use') view = 'in-use';
    else if (!s) view = 'connecting';
    else if (s.room.status === 'playing') view = 'playing';
    else if (s.room.status === 'over') view = 'over';
    else view = 'lobby';

    if (view !== 'playing') unmountGame();
    document.body.classList.toggle('in-match', view === 'playing');

    if (view === 'connecting') body.innerHTML = h`<div class="wrap room-msg"><p class="muted">Connecting to room ${code}…</p></div>`.s;
    else if (view === 'error') body.innerHTML = h`<div class="wrap room-msg"><h1>Couldn't load the room</h1><p class="muted">${ui.error}</p></div>`.s;
    else if (view === 'gone') {
      body.innerHTML = h`<div class="wrap room-msg"><h1>Room ${code} no longer exists</h1>
        <p class="muted">Rooms close when everyone has left, and when the server restarts.</p>
        <div class="row"><a class="btn primary" href="/" data-link>Go to the home page</a></div></div>`.s;
    } else if (view === 'replaced') {
      body.innerHTML = h`<div class="wrap room-msg"><h1>Opened in another tab</h1>
        <p class="muted">You're playing room ${code} in another tab or window.</p>
        <div class="row"><button class="btn primary" data-do="takeover">Play here instead</button><a class="btn ghost" href="/" data-link>Home</a></div></div>`.s;
    } else if (view === 'in-use') {
      body.innerHTML = h`<div class="wrap room-msg"><h1>Already open in another tab</h1>
        <p class="muted">Room ${code} is open in another tab as ${ui.inUseName}.</p>
        <div class="row"><button class="btn primary" data-do="takeover">Play here as ${ui.inUseName}</button>
        <button class="btn" data-do="new-seat">Join as someone else</button></div></div>`.s;
    } else if (view === 'lobby') paintLobby();
    else if (view === 'over') paintResults();
    else paintPlaying();

    const g = meta();
    const yourTurn = view === 'playing' && s.game?.hud?.yourTurn;
    const title = `${yourTurn ? 'Your turn · ' : ''}${g ? `${g.title} · ` : ''}Room ${code} · Parlor`;
    if (title !== ui.lastTitle) document.title = ui.lastTitle = title;
  }

  const seatNo = (i) => String(i + 1).padStart(2, '0');
  function seatRow(seat, room, i) {
    const you = seat.id === room.you;
    return h`<li class="seat ${seat.connected ? '' : 'off'}">
      <span class="seatno num">${seatNo(i)}</span>
      <span class="seat-name">${seat.name}${you ? h` <span class="muted">(you)</span>` : ''}</span>
      ${seat.id === room.hostId ? h`<span class="badge host">Host</span>` : ''}
      ${!seat.connected ? h`<span class="badge">${seat.away ? 'Away' : 'Reconnecting'}</span>` : ''}
      <span class="seat-ready ${seat.ready ? 'on' : ''}">${seat.ready ? h`<span class="dot" aria-hidden="true"></span>Ready` : 'Not ready'}</span>
    </li>`;
  }

  /** For someone in the room without a seat: the name and Join room, in the action row (the error
   *  line goes under the row, joinError()). Or why they can only watch. */
  function joinForm(room) {
    const name = ui.joinDraft ?? Kit.getName();
    if (!room.canJoin) {
      return h`<p class="muted wait-host">${room.seats.length >= room.max ? `The room is full (${room.max} players). You are watching.` : 'The Main Match has started. You are watching.'}</p>`;
    }
    return h`<form class="join-inline" data-form="join" novalidate>
      <label class="label" for="join-name">Your name</label>
      <input class="input" id="join-name" name="name" maxlength="16" autocomplete="nickname" spellcheck="false" value="${name}"
        placeholder="Up to 16 characters" aria-describedby="join-err" aria-invalid="${ui.joinError ? 'true' : 'false'}" />
      <button class="btn primary lg" type="submit" ${ui.joinBusy ? 'disabled' : ''}>${ui.joinBusy ? 'Joining…' : 'Join room'}</button>
    </form>`;
  }
  const joinError = (room) => (room.canJoin ? h`<p class="err join-err" id="join-err" role="alert">${ui.joinError}</p>` : '');

  function settingsBlock(room, g, isHost) {
    if (!g.settings?.length) return '';
    return h`<div class="panel settings"><h2>Settings</h2>${g.settings.map((def) => {
      const v = room.settings[def.id];
      return isHost
        ? h`<label class="setting" for="set-${def.id}"><span>${def.label}</span><input class="input num" type="number" inputmode="numeric" min="${def.min}" max="${def.max}"
            value="${v}" id="set-${def.id}" data-setting="${def.id}" /></label>`
        : h`<div class="setting"><span>${def.label}</span><b class="num">${v}</b></div>`;
    })}</div>`;
  }

  function paintLobby() {
    const s = ui.state;
    const room = s.room;
    const g = meta();
    const me = room.seats.find((x) => x.id === room.you);
    const isHost = !!me && room.hostId === me.id;
    const n = room.seats.length;
    const short = room.min - n;
    const startReason = short > 0 ? `Needs ${short} more player${short === 1 ? '' : 's'} to start (minimum ${room.min}).` : '';
    const empty = Math.max(0, Math.min(room.max, Math.max(room.min, n + 1)) - n);
    const host = room.seats.find((x) => x.id === room.hostId);
    keepFocus(() => (body.innerHTML = h`<div class="wrap lobby">
      <div class="lobby-head" data-game="${g.id}">
        <div class="lobby-title">${cover(g)}<div><div class="eyebrow">Waiting room</div><h1>${g.title}</h1>
          <div class="tags">${g.season ? h`<span class="tag season">Season ${g.season}</span>` : ''}<span class="tag">${playersLabel(g)}</span><span class="tag">${TYPES[g.type] || g.type}</span></div></div></div>
      </div>
      <div class="lobby-grid">
        <section class="panel code-panel" aria-label="Room code">
          <h2>Room code</h2>
          <div class="code-tiles" aria-label="${code.split('').join(' ')}">${code.split('').map((c) => h`<span class="tile">${c}</span>`)}</div>
          <div class="row"><button class="btn secondary" data-do="copy">Copy invite link</button></div>
          ${settingsBlock(room, g, isHost)}
        </section>
        <section class="panel players-panel" aria-labelledby="players-h">
          <div class="panel-head"><h2 id="players-h" class="panel-title">Players <span class="num">${n}/${room.max}</span></h2>${
            room.watchers ? h`<span class="label">${room.watchers} watching</span>` : ''
          }</div>
          <ul class="seats ${room.seats.length + empty > 8 ? 'many' : ''}">${room.seats.map((x, i) => seatRow(x, room, i))}${Array.from({ length: empty }, (_, k) => h`<li class="seat empty"><span class="seatno num">${seatNo(n + k)}</span><span class="seat-name">Open seat</span></li>`)}</ul>
        </section>
      </div>
      <div class="lobby-actions">
        ${isHost
          ? h`<button class="btn primary lg" data-do="start" ${short > 0 ? raw(`aria-disabled="true" data-reason="${esc(startReason)}" title="${esc(startReason)}"`) : ''}>Start game</button>`
          : me
            ? h`<p class="muted wait-host">Waiting for ${host ? host.name : 'the host'} to start.</p>`
            : joinForm(room)}
        ${me ? h`<button class="btn" data-do="ready" aria-pressed="${me.ready ? 'true' : 'false'}">${me.ready ? 'Ready' : 'Mark ready'}</button>` : ''}
        <button class="btn secondary" data-open-rules>Rules</button>
        ${me ? h`<button class="btn ghost" data-do="leave">Leave room</button>` : h`<a class="btn ghost" href="/" data-link>Home</a>`}
      </div>
      ${me ? '' : joinError(room)}
    </div>`.s));
  }

  /** Re-render without losing what someone is typing (or where focus was). */
  function keepFocus(render) {
    const a = document.activeElement;
    const id = a && body.contains(a) ? a.id : null;
    const typing = id && a.tagName === 'INPUT' ? { value: a.value, start: a.selectionStart, end: a.selectionEnd } : null;
    render();
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) return;
    if (typing) {
      el.value = typing.value;
      try {
        el.setSelectionRange(typing.start, typing.end);
      } catch {
        /* number inputs have no selection */
      }
    }
    el.focus({ preventScroll: true });
  }

  function paintResults() {
    const s = ui.state;
    const room = s.room;
    const g = meta();
    const res = room.results || { columns: [], rows: [] };
    keepFocus(() => paintResultsNow(res, room, g));
  }

  function paintResultsNow(res, room, g) {
    const me = room.seats.find((x) => x.id === room.you);
    const isHost = !!me && room.hostId === me.id;
    const host = room.seats.find((x) => x.id === room.hostId);
    const name = (id) => res.names?.[id] ?? room.seats.find((x) => x.id === id)?.name ?? 'Player';
    // Number columns are mono and right-aligned; word columns ("Safe", "Round 16") are body text,
    // left-aligned. An empty cell shows a dash.
    const blank = (v) => v == null || v === '' || v === '–' || v === '—';
    const isNum = (v) => /^[−+-]?\d[\d.,:]*(?: ?(?:s|min))?$/.test(String(v).trim());
    const numeric = (c) => c.align !== 'left' && res.rows.every((r) => blank(r[c.key]) || isNum(r[c.key]));
    const cols = res.columns.map((c) => ({ ...c, cls: numeric(c) ? 'r' : 't' }));
    // Negative numbers get a true minus sign.
    const cell = (v) =>
      blank(v) ? h`<span class="muted" aria-label="none">–</span>` : typeof v === 'number' && v < 0 ? `−${Math.abs(v)}` : v;
    body.innerHTML = h`<div class="wrap results">
      <div class="lobby-head"><div><div class="eyebrow">${g.title} · Room ${code}</div><h1>Main Match results</h1></div></div>
      <div class="panel results-panel">
        <table class="table results-table ${res.rows.length > 8 ? 'many' : ''}">
          <thead><tr><th scope="col">Place</th><th scope="col">Player</th>${cols.map((c) => h`<th scope="col" class="${c.cls}">${c.label}</th>`)}</tr></thead>
          <tbody>${res.rows.map(
            (r) => h`<tr class="${r.id === room.you ? 'me' : ''} ${r.place === 1 ? 'first' : ''}">
              <td class="place num">${r.place}</td>
              <td>${name(r.id)}${r.id === room.you ? h` <span class="muted">(you)</span>` : ''}</td>
              ${cols.map((c) => h`<td class="${c.cls}">${cell(r[c.key])}</td>`)}</tr>`,
          )}</tbody>
        </table>
      </div>
      <div class="lobby-actions">
        ${isHost ? h`<button class="btn primary lg" data-do="again">Play again</button>` : me || !room.canJoin ? h`<p class="muted wait-host">Waiting for ${host ? host.name : 'the host'} to start another Main Match.</p>` : joinForm(room)}
        <button class="btn secondary" data-open-rules>Rules</button>
        ${me ? h`<button class="btn ghost" data-do="leave">Leave room</button>` : h`<a class="btn ghost" href="/" data-link>Home</a>`}
      </div>
      ${me ? '' : joinError(room)}
    </div>`.s;
  }

  function turnText(hud) {
    const s = ui.state;
    const name = (id) => s.room.seats.find((x) => x.id === id)?.name || s.room.results?.names?.[id] || 'Someone';
    // Status-bar labels: no full stops, like every other label in the bar.
    if (hud.yourTurn) return 'Your turn';
    if (hud.actor) return `${name(hud.actor)}'s turn`;
    if (hud.waiting?.length) {
      return hud.waiting.length <= 2 ? `Waiting on ${hud.waiting.map(name).join(' and ')}` : `Waiting on ${hud.waiting.length} players`;
    }
    return '';
  }

  /** "Round 3 of 18 · Cycle 1": the first part always shows; the rest steps aside when space is tight. */
  function roundLine(text) {
    const [first, ...rest] = String(text).split(' · ');
    return h`<span class="hud-round" title="${text}">${first}${rest.length ? h`<span class="sec">${rest.join(' · ')}</span>` : ''}</span>`;
  }

  function hudHtml() {
    const s = ui.state;
    const g = meta();
    const hud = s.game?.hud || {};
    const me = s.room.seats.find((x) => x.id === s.room.you);
    const isHost = !!me && s.room.hostId === me.id;
    const left = hud.deadline ? hud.deadline - now() : null;
    const turn = turnText(hud);
    return h`<div class="hud-in wrap">
      <div class="hud-id"><span class="hud-game">${g.title}</span><span class="hud-code num">${code}</span></div>
      <div class="hud-phase">${hud.round ? roundLine(hud.round) : ''}<span class="hud-label">${hud.label || ''}</span></div>
      <div class="hud-state">
        ${left !== null ? h`<span class="timer ${left <= 10_000 && hud.yourTurn ? 'low' : ''}" role="timer" data-deadline="${hud.deadline}" data-mine="${hud.yourTurn ? '1' : ''}">${fmtClock(left)}</span>` : ''}
        ${turn ? h`<span class="hud-turn ${hud.yourTurn ? 'mine' : ''}">${hud.yourTurn ? 'Your turn' : turn}</span>` : ''}
        ${!me ? h`<span class="hud-turn">Watching</span>` : ''}
      </div>
      <div class="hud-actions">
        <button class="btn sm secondary" data-open-rules aria-controls="rules-drawer">Rules</button>
        ${isHost && g.endable ? h`<button class="btn sm ghost" data-do="end">End Main Match</button>` : ''}
        ${me
          ? ui.leaving
            ? h`<span class="leave-ask"><span>Leave the Main Match?</span><button class="btn sm danger" data-do="leave">Leave</button><button class="btn sm ghost" data-do="stay">Stay</button></span>`
            : h`<button class="btn sm ghost" data-do="ask-leave">Leave</button>`
          : h`<a class="btn sm ghost" href="/" data-link>Home</a>`}
      </div>
    </div>`;
  }

  async function paintPlaying() {
    const s = ui.state;
    const g = meta();
    if (!ui.game || ui.game.id !== g.id || ui.game.matchNo !== s.room.matchNo) {
      unmountGame();
      body.innerHTML = h`<div class="match"><div class="hud" id="hud" role="region" aria-label="Main Match status"><div class="turnbar" aria-hidden="true"></div><div class="hud-slot"></div></div>
        <div class="match-body" data-game="${g.id}"><div class="g-${g.id} game-root wrap" id="game-root"></div></div></div>`.s;
      const rootEl = body.querySelector('#game-root');
      const slot = { id: g.id, matchNo: s.room.matchNo, view: null, rootEl, loading: true };
      ui.game = slot;
      const hudEl = body.querySelector('#hud');
      slot.ro = new ResizeObserver(() => document.documentElement.style.setProperty('--hud-h', `${hudEl.offsetHeight}px`));
      slot.ro.observe(hudEl);
      try {
        const mod = await loadClient(g.id);
        if (ui.game !== slot) return;
        slot.view = mod.mount(rootEl, gameCtx());
        slot.loading = false;
      } catch (e) {
        console.error(e);
        rootEl.innerHTML = h`<p class="err">Couldn't load this game's screen. Refresh to try again.</p>`.s;
        return;
      }
    }
    const hud = body.querySelector('#hud');
    if (hud) {
      hud.querySelector('.hud-slot').innerHTML = hudHtml().s;
      // "Your turn": a red bar draws across the top once, then holds.
      const bar = hud.querySelector('.turnbar');
      const mine = !!s.game?.hud?.yourTurn;
      if (mine !== bar.classList.contains('on')) bar.classList.toggle('on', mine);
      document.documentElement.style.setProperty('--hud-h', `${hud.offsetHeight}px`);
    }
    // The latest state, not the one from before the screen loaded (a late joiner's first view).
    const cur = ui.state;
    if (ui.game?.view && cur?.game && cur.room.status === 'playing') {
      try {
        ui.game.view.update(cur.game, cur.room);
      } catch (e) {
        console.error(e);
      }
    }
  }

  function unmountGame() {
    if (!ui.game) return;
    document.body.classList.remove('chrome-dim');
    ui.game.ro?.disconnect();
    try {
      ui.game.view?.unmount?.();
    } catch (e) {
      console.error(e);
    }
    ui.game = null;
  }

  function gameCtx() {
    const seat = (id) => ui.state?.room.seats.find((x) => x.id === id) || null;
    return {
      get you() {
        return ui.state?.room.you ?? null;
      },
      get room() {
        return ui.state?.room;
      },
      act,
      now,
      seat,
      name: (id) => seat(id)?.name || ui.state?.room.results?.names?.[id] || 'Player',
      hint: (tab, section, label) =>
        h`<button type="button" class="hint" data-rules="${section ? `${tab}/${section}` : tab}" aria-label="Rules: ${label || tab}" title="Rules: ${label || tab}">?</button>`,
      openRules: (tab, section) => rules(tab ? { tab, section: section || null } : null),
      // Dim everything outside the table (status bar, footer) while the game needs full focus.
      dimChrome: (on) => document.body.classList.toggle('chrome-dim', !!on),
      toast,
      h,
      raw,
      esc,
      fmtClock,
    };
  }

  // Keep the HUD's countdown moving between state updates.
  const ticker = setInterval(() => {
    for (const el of body.querySelectorAll('.hud [data-deadline]')) {
      const left = Number(el.dataset.deadline) - now();
      el.textContent = fmtClock(left);
      // Red only in your own last ten seconds: red means something of yours is at stake.
      el.classList.toggle('low', left <= 10_000 && el.dataset.mine === '1');
    }
  }, 250);

  // ---- events --------------------------------------------------------------------------------------

  async function onClick(e) {
    const r = e.target.closest('[data-rules]');
    if (r && body.contains(r)) {
      const g = meta();
      const rulesData = await loadRules(g.id);
      rules(parseTarget(rulesData, r.dataset.rules));
      return;
    }
    if (e.target.closest('[data-open-rules]')) {
      if (isRulesOpen()) closeRules();
      else rules(null);
      return;
    }
    const b = e.target.closest('[data-do]');
    if (!b || !body.contains(b) || b.getAttribute('aria-disabled') === 'true') return;
    const what = b.dataset.do;
    if (what === 'copy') {
      const link = `${location.origin}/room/${code}`;
      try {
        await navigator.clipboard.writeText(link);
        toast('Invite link copied.');
      } catch {
        toast(link, 8000);
      }
    } else if (what === 'start') {
      const res = await emit('start');
      if (!res.ok) toast(res.error, { kind: 'warn' });
    } else if (what === 'ready') {
      const me = ui.state.room.seats.find((x) => x.id === ui.state.room.you);
      await emit('ready', { ready: !me?.ready });
    } else if (what === 'again') {
      const res = await emit('again');
      if (!res.ok) toast(res.error, { kind: 'warn' });
    } else if (what === 'end') {
      const res = await emit('end');
      if (!res.ok) toast(res.error, { kind: 'warn' });
    } else if (what === 'ask-leave') {
      ui.leaving = true;
      paint();
      setTimeout(() => {
        if (ui.leaving) {
          ui.leaving = false;
          paint();
        }
      }, 6000);
    } else if (what === 'stay') {
      ui.leaving = false;
      paint();
    } else if (what === 'leave') {
      const res = await emit('leave');
      if (!res.ok) return toast(res.error, { kind: 'warn' });
      saveToken(null);
      go('/');
    } else if (what === 'takeover') {
      ui.screen = 'room';
      hello(true);
    } else if (what === 'new-seat') {
      saveToken(null);
      ui.screen = 'room';
      ui.autoJoinTried = true;
      hello(false);
    }
  }

  async function onSubmit(e) {
    const f = e.target.closest('[data-form="join"]');
    if (!f) return;
    e.preventDefault();
    const name = f.querySelector('#join-name').value;
    const problem = Kit.problem(name);
    if (problem) {
      ui.joinError = problem;
      paint();
      f.querySelector('#join-name')?.focus();
      return;
    }
    ui.joinDraft = name;
    const res = await join(Kit.clean(name));
    if (res.ok) ui.joinDraft = null;
    else document.getElementById('join-name')?.focus();
  }

  function onInput(e) {
    if (e.target.id === 'join-name') ui.joinDraft = e.target.value;
  }

  async function onChange(e) {
    const el = e.target.closest('[data-setting]');
    if (!el) return;
    const res = await emit('settings', { [el.dataset.setting]: el.value });
    if (!res.ok) {
      toast(res.error, { kind: 'warn' });
      paint();
    }
  }

  body.addEventListener('click', onClick);
  body.addEventListener('submit', onSubmit);
  body.addEventListener('input', onInput);
  body.addEventListener('change', onChange);

  return {
    unmount() {
      alive = false;
      clearInterval(ticker);
      unmountGame();
      resetRules();
      document.body.classList.remove('in-match', 'rules-open');
      body.removeEventListener('click', onClick);
      body.removeEventListener('submit', onSubmit);
      body.removeEventListener('input', onInput);
      body.removeEventListener('change', onChange);
      ui.socket?.close();
    },
  };
}
