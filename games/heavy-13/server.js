// HEAVY 13 — multiplayer server, mounted by the hub (see /server.js and games/registry.js).
// Zero dependencies beyond Node. Real-time updates go over Server-Sent Events under the game's
// own path prefix, so nothing here ever sees another game's traffic.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validateName } from '../../lib/names.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INDEX = path.join(__dirname, 'public', 'index.html');

const COLORS = ['red', 'blue', 'green'];
const TOTAL_ROUNDS = 14;
const REDEAL_AFTER = 7;
const LIMIT = 13;
const MAX_PLAYERS = 12;
const ROOM_GONE = 'That room does not exist. It may have ended, or the server restarted.';

/** Timers (ms). Override with environment variables to tweak without editing code. */
export function timersFromEnv(env = process.env) {
  const s = (key, def) => 1000 * Number(env[key] || def);
  return {
    CHOOSE_MS: s('CHOOSE_SECONDS', 150), // think + lock in token and card
    REVEAL_MS: s('REVEAL_SECONDS', 10), // everything flips at once; time to read it
    STUDY_MS: s('STUDY_SECONDS', 90), // everything face-up before turns start
    HURRY_FLOOR_MS: s('HURRY_FLOOR_SECONDS', 15), // time left for holdouts after a Hurry press
    TURN_MS: s('TURN_SECONDS', 30), // a turn when you can still pass
    NO_PASS_TURN_MS: s('NO_PASS_TURN_SECONDS', 5), // a turn when your pass is used up
  };
}

/**
 * Mount Heavy 13 at `basePath` (e.g. '/devils-plan/season-3/heavy-13').
 * `server` is the shared http.Server (unused: Heavy 13 needs no WebSocket upgrade).
 * Returns { handle(req, res, next), health(), close() }. `handle` expects req.url to be
 * relative to basePath, which is what Express gives a router mounted with app.use(basePath, …).
 */
export function attach(server, basePath = '', { env = process.env } = {}) {
  const { CHOOSE_MS, REVEAL_MS, STUDY_MS, HURRY_FLOOR_MS, TURN_MS, NO_PASS_TURN_MS } = timersFromEnv(env);
  const games = new Map();

  // ---------- helpers ----------
  const fail = (msg) => { throw new Error(msg); };
  const rand = (n) => crypto.randomInt(n);

  function newCode() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += A[rand(A.length)];
      if (!games.has(c)) return c;
    }
  }
  // Hub-wide name rules: trimmed, 1–16 characters (lib/names.js).
  function cleanName(n) {
    const v = validateName(n);
    return v.error ? fail(v.error) : v.name;
  }
  function newPlayer(name) {
    return { id: crypto.randomUUID(), name, score: 0, lastHit: 0, tokens: {}, cards: [], passes: 0, play: null, placed: false, passed: false, conns: 0 };
  }
  function deal(p) {
    p.tokens = { red: 2, blue: 2, green: 2, rainbow: 1 };
    p.cards = [0, 1, 2, 3, 4, 5, 6];
    p.passes = 1; // one pass per 7 rounds, refilled with the hand
  }
  function log(g, t, k = '') {
    g.log.push({ t, k });
    if (g.log.length > 200) g.log.shift();
  }
  const byId = (g, id) => g.players.find((p) => p.id === id);
  const hostAway = (g) => { const h = byId(g, g.hostId); return !h || h.conns === 0; };
  const canHost = (g, p) => p.id === g.hostId || hostAway(g);

  function setTimer(g, ms, fn) {
    clearTimeout(g.timer);
    g.deadline = Date.now() + ms;
    g.timer = setTimeout(() => { try { fn(); } catch (e) { console.error(e); } broadcast(g); }, ms);
  }
  function clearTimer(g) { clearTimeout(g.timer); g.timer = null; g.deadline = null; }

  // ---------- game flow ----------
  function startGame(g) {
    g.players = g.players.filter((p) => p.conns > 0);
    if (g.players.length < 2) fail('Need at least 2 connected players');
    if (!byId(g, g.hostId)) g.hostId = g.players[0].id;
    for (const p of g.players) { p.score = 0; p.lastHit = 0; p.play = null; p.placed = p.passed = false; deal(p); }
    g.scales = { red: [], blue: [], green: [] };
    g.round = 1;
    g.priority = rand(g.players.length);
    g.losers = [];
    g.standings = [];
    g.hitSeq = 0;
    g.log = [];
    log(g, `The game begins. ${g.players[g.priority].name} holds the Priority marker.`, 'round');
    beginChoose(g);
  }

  function beginChoose(g) {
    for (const p of g.players) { p.play = null; p.placed = p.passed = false; }
    g.phase = 'choose';
    g.current = null;
    g.hurry = [];
    log(g, `Round ${g.round}`, 'round');
    // Out of time: anyone who has not locked in gets a random token and card.
    setTimer(g, CHOOSE_MS, () => {
      for (const p of g.players) if (!p.play) {
        const toks = Object.keys(p.tokens).filter((k) => p.tokens[k] > 0);
        p.play = { token: toks[rand(toks.length)], card: p.cards[rand(p.cards.length)] };
        log(g, `${p.name} ran out of time — fate chooses for them`);
      }
      reveal(g);
    });
  }

  function reveal(g) {
    const n = g.players.length;
    for (const p of g.players) {
      p.tokens[p.play.token]--;
      p.cards = p.cards.filter((c) => c !== p.play.card);
      p.placed = p.passed = false;
    }
    // Rainbow first, then heavier weights, then clockwise from the Priority marker.
    const order = g.players
      .map((p, i) => ({ p, d: (i - g.priority + n) % n }))
      .sort((a, b) =>
        (b.p.play.token === 'rainbow') - (a.p.play.token === 'rainbow') ||
        b.p.play.card - a.p.play.card ||
        a.d - b.d)
      .map((x) => x.p.id);
    g.queue = order;
    g.passStack = [];
    g.done = [];
    // Stage 1: every token and weight flips face-up at once (10s to read). Stage 2: study time,
    // which players can hurry. Stage 3: turns begin.
    g.phase = 'reveal';
    g.current = null;
    setTimer(g, REVEAL_MS, () => {
      g.phase = 'study';
      g.hurry = [];
      g.studyStart = Date.now();
      setTimer(g, STUDY_MS, () => startTurns(g));
    });
  }

  function startTurns(g) {
    g.phase = 'resolve';
    advance(g);
  }

  // Hurry vote during the study phase. The study time shrinks in proportion to the share of
  // players hurrying (half the table hurrying = half the study time), but anyone who has not
  // hurried always keeps at least HURRY_FLOOR_MS after the latest press. Everyone hurrying
  // starts turns right away.
  function hurry(g, p) {
    if (g.hurry.includes(p.id)) fail('You already hurried');
    g.hurry.push(p.id);
    const live = g.players.filter((x) => x.conns > 0);
    const h = live.filter((x) => g.hurry.includes(x.id)).length;
    if (h >= live.length) {
      log(g, 'Everyone hurried. Turns begin.');
      return startTurns(g);
    }
    log(g, `${p.name} hurries (${h}/${live.length})`);
    const now = Date.now();
    const target = Math.max(g.studyStart + STUDY_MS * (1 - h / live.length), now + HURRY_FLOOR_MS);
    if (target < g.deadline) setTimer(g, target - now, () => startTurns(g));
  }

  function advance(g) {
    // Normal queue first; then passers, most recent passer first.
    g.current = g.queue.length ? g.queue.shift() : g.passStack.length ? g.passStack.pop() : null;
    if (!g.current) return endRound(g);
    const p = byId(g, g.current);
    // Out of time: the weight is dropped for them (a rainbow goes wherever hurts least).
    // Only 5 seconds when the pass is already spent, since dropping is the only option.
    setTimer(g, p.passes > 0 ? TURN_MS : NO_PASS_TURN_MS, () => {
      log(g, `${p.name} ran out of time`);
      const cost = (c) => {
        const pile = g.scales[c];
        return pile.reduce((s, x) => s + x.v, 0) + p.play.card >= LIMIT ? pile.length : 0;
      };
      place(g, p, [...COLORS].sort((a, b) => cost(a) - cost(b))[0]);
    });
  }

  function place(g, p, scale) {
    if (p.play.token !== 'rainbow') scale = p.play.token;
    if (!COLORS.includes(scale)) fail('Pick a scale');
    const w = { v: p.play.card, by: p.id };
    const pile = g.scales[scale];
    pile.push(w);
    const total = pile.reduce((s, x) => s + x.v, 0);
    let msg = `${p.name} drops ${w.v} on ${scale.toUpperCase()} → ${total}`;
    if (total >= LIMIT) {
      const n = pile.length - 1;
      g.scales[scale] = [w];
      p.score -= n;
      p.lastHit = ++g.hitSeq;
      msg += `. THE SCALE BREAKS — ${n} weight${n === 1 ? '' : 's'} cleared, ${p.name} takes -${n}`;
    }
    p.placed = true;
    g.done.push(p.id);
    log(g, msg, total >= LIMIT ? 'break' : '');
    advance(g);
  }

  function pass(g, p) {
    if (p.passed) fail('You already passed this round');
    if (p.passes < 1) fail('No pass left until the refresh');
    p.passes--;
    p.passed = true;
    g.passStack.push(p.id);
    log(g, `${p.name} passes`);
    advance(g);
  }

  function endRound(g) {
    if (g.round >= TOTAL_ROUNDS) return finish(g);
    if (g.round === REDEAL_AFTER) {
      g.players.forEach(deal);
      log(g, 'Halfway. Everyone receives 7 fresh tokens, 7 fresh cards and a fresh pass.', 'round');
    }
    // Priority goes to whoever was docked points most recently (stays put until someone is).
    const hit = g.players.reduce((a, p, i) => (p.lastHit > (a < 0 ? 0 : g.players[a].lastHit) ? i : a), -1);
    if (hit >= 0 && hit !== g.priority) {
      g.priority = hit;
      log(g, `${g.players[hit].name} was docked most recently and takes the Priority marker.`);
    }
    g.round++;
    beginChoose(g);
  }

  function finish(g) {
    const n = g.players.length;
    const k = Math.max(1, Math.floor(n / 3));
    // Worst first: lowest score; on a tie, whoever was docked most recently is worse.
    const worst = [...g.players].sort((a, b) => a.score - b.score || b.lastHit - a.lastHit);
    // The bottom third loses, but nobody who finished at 0 (never docked) can be crushed.
    g.losers = worst.slice(0, k).filter((p) => p.score < 0).map((p) => p.id);
    g.standings = worst.reverse().map((p) => p.id);
    g.phase = 'over';
    g.current = null;
    clearTimer(g);
    log(g, 'The game is over.', 'round');
  }

  function act(g, p, a) {
    switch (a.type) {
      case 'start':
        if (!canHost(g, p)) fail('Only the host can start');
        if (g.phase !== 'lobby') fail('Game already running');
        return startGame(g);
      case 'lobby':
        if (!canHost(g, p) || g.phase !== 'over') fail('Not allowed');
        g.phase = 'lobby';
        clearTimer(g);
        return;
      case 'play': {
        if (g.phase !== 'choose') fail('Not the choosing phase');
        const card = Number(a.card);
        if (!(p.tokens[a.token] > 0)) fail('You do not have that token');
        if (!p.cards.includes(card)) fail('You do not have that card');
        p.play = { token: a.token, card };
        if (g.players.every((x) => x.play)) reveal(g);
        return;
      }
      case 'unplay':
        if (g.phase !== 'choose') fail('Too late to change');
        p.play = null;
        return;
      case 'place':
        if (g.phase !== 'resolve' || g.current !== p.id) fail('Not your turn');
        return place(g, p, a.v);
      case 'hurry':
        if (g.phase !== 'study') fail('Nothing to hurry');
        return hurry(g, p);
      case 'pass':
        if (g.phase !== 'resolve' || g.current !== p.id) fail('Not your turn');
        return pass(g, p);
      default:
        fail('Unknown action');
    }
  }

  // ---------- views & transport ----------
  function view(g, pid) {
    const cardsUp = ['reveal', 'study', 'resolve'].includes(g.phase);
    const me = byId(g, pid);
    return {
      code: g.code, phase: g.phase, round: g.round, totalRounds: TOTAL_ROUNDS, you: pid,
      hostId: g.hostId, canHost: !!me && canHost(g, me),
      priority: g.players[g.priority] ? g.players[g.priority].id : null,
      scales: g.scales,
      current: g.current, queue: cardsUp ? g.queue : [], passStack: g.passStack,
      done: cardsUp ? g.done : [], hurry: g.hurry,
      now: Date.now(), deadline: g.deadline || null,
      losers: g.losers, standings: g.standings, log: g.log.slice(-60),
      players: g.players.map((p) => ({
        id: p.id, name: p.name, score: p.score, connected: p.conns > 0,
        // Hands are private: only you see what you have left.
        tokens: p.id === pid ? p.tokens : null, cards: p.id === pid ? p.cards : null,
        locked: !!p.play, placed: p.placed, passed: p.passed, passes: p.passes,
        play: !p.play ? null : cardsUp || p.id === pid ? p.play : null,
      })),
    };
  }
  function broadcast(g) {
    g.touched = Date.now();
    for (const s of g.streams) s.res.write(`data: ${JSON.stringify(view(g, s.pid))}\n\n`);
  }

  function json(res, code, obj) {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      let d = '';
      req.on('data', (c) => { d += c; if (d.length > 1e4) { reject(new Error('Too large')); req.destroy(); } });
      req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { reject(new Error('Bad JSON')); } });
      req.on('error', reject);
    });
  }
  const getGame = (code) => games.get(String(code || '').toUpperCase()) || fail(ROOM_GONE);

  // The page, with every URL pointed under this game's prefix.
  const PAGE = fs.readFileSync(INDEX, 'utf8').replaceAll('%BASE_PATH%', basePath);

  async function handle(req, res, next = () => json(res, 404, { error: 'Not found' })) {
    const url = new URL(req.url, 'http://x');
    try {
      if (req.method === 'GET' && url.pathname === '/api/events') {
        let g, p;
        try {
          g = getGame(url.searchParams.get('code'));
          p = byId(g, url.searchParams.get('pid')) || fail('Not in this room');
        } catch (e) { return json(res, 404, { error: e.message }); }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
        });
        res.write('retry: 2000\n\n');
        const s = { res, pid: p.id };
        g.streams.add(s);
        p.conns++;
        broadcast(g);
        req.on('close', () => { g.streams.delete(s); p.conns--; broadcast(g); });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const g = getGame(url.searchParams.get('code'));
        return json(res, 200, view(g, url.searchParams.get('pid')));
      }
      if (req.method === 'POST' && url.pathname === '/api/create') {
        const b = await readBody(req);
        const p = newPlayer(cleanName(b.name));
        const g = {
          code: newCode(), phase: 'lobby', players: [p], hostId: p.id, round: 0, priority: 0,
          scales: { red: [], blue: [], green: [] }, queue: [], passStack: [], current: null,
          log: [], losers: [], standings: [], hitSeq: 0, hurry: [], done: [], streams: new Set(), touched: Date.now(), timer: null, deadline: null,
        };
        games.set(g.code, g);
        return json(res, 200, { code: g.code, pid: p.id });
      }
      if (req.method === 'POST' && url.pathname === '/api/join') {
        const b = await readBody(req);
        const g = getGame(b.code);
        const name = cleanName(b.name);
        const same = g.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
        if (same) {
          // Reclaim a seat (e.g. after switching device) if nobody is sitting in it.
          if (same.conns > 0) fail('That name is taken in this room');
          return json(res, 200, { code: g.code, pid: same.id });
        }
        if (g.phase !== 'lobby') fail('That game has already started');
        if (g.players.length >= MAX_PLAYERS) fail('Room is full');
        const p = newPlayer(name);
        g.players.push(p);
        broadcast(g);
        return json(res, 200, { code: g.code, pid: p.id });
      }
      if (req.method === 'POST' && url.pathname === '/api/action') {
        const b = await readBody(req);
        const g = getGame(b.code);
        const p = byId(g, b.pid) || fail('Not in this room');
        act(g, p, b);
        broadcast(g);
        return json(res, 200, { ok: true });
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/' || url.pathname === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(req.method === 'HEAD' ? undefined : PAGE);
      }
      if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Not found' });
      next(); // anything else under the prefix: the hub's 404 page
    } catch (e) {
      json(res, 400, { error: e.message || 'Error' });
    }
  }

  // SSE heartbeat (keeps proxies from closing idle streams) + stale room cleanup.
  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const [code, g] of games) {
      for (const s of g.streams) s.res.write(': hb\n\n');
      if (g.streams.size === 0 && now - g.touched > 3 * 3600e3) { clearTimeout(g.timer); games.delete(code); }
    }
  }, 20000);
  heartbeat.unref();

  return {
    handle,
    health() {
      const live = [...games.values()].map((g) => g.players.filter((p) => p.conns > 0).length);
      const players = live.reduce((a, b) => a + b, 0);
      const active = live.filter((n) => n > 0).length;
      return {
        rooms: games.size,
        activeRooms: active,
        players,
        // One line for the hub's game card.
        summary: players ? `${players} playing in ${active} room${active === 1 ? '' : 's'}` : 'Nobody playing right now',
      };
    },
    close() {
      clearInterval(heartbeat);
      for (const g of games.values()) {
        clearTimeout(g.timer);
        for (const s of g.streams) s.res.end();
      }
      games.clear();
    },
  };
}
