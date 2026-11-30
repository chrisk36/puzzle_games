// The shared room system (lib/rooms.js), driven over real Socket.IO connections with a fake
// clock for the game and presence timers.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { io as connect } from 'socket.io-client';
import { createRooms, REJOIN_MS, LOBBY_DROP_MS, EMPTY_ROOM_MS } from '../lib/rooms.js';
import { FakeClock } from '../lib/clock.js';
import { mulberry32 } from '../lib/random.js';
import * as tap from './fixtures/tap-engine.js';

const META = { id: 'tap', title: 'Tap', minPlayers: 2, maxPlayers: 3, settings: [{ id: 'laps', label: 'Laps', min: 1, max: 5, default: 1 }] };
const LATE = { ...META, id: 'late', lateJoin: true, endable: true };
const HIDDEN = { ...META, id: 'hidden', hidePresence: true };

let ctx;

async function setup() {
  const clock = new FakeClock();
  const app = express();
  const server = http.createServer(app);
  const games = new Map([
    ['tap', { meta: META, createMatch: tap.createMatch }],
    ['late', { meta: LATE, createMatch: (o) => ({ ...tap.createMatch(o), canJoin: () => true, join() {}, end() {} }) }],
    ['hidden', { meta: HIDDEN, createMatch: tap.createMatch }],
  ]);
  const rooms = createRooms({ server, games, clock, rng: mulberry32(1) });
  app.use('/api', rooms.api);
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  return { clock, server, rooms, url, sockets: [] };
}

async function api(method, path, body) {
  const r = await fetch(ctx.url + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
}

/** Connect to a room and say hello (with a seat token, if any). */
async function client(code, token = null, takeover = false) {
  const s = connect(ctx.url, { auth: { code }, transports: ['websocket'], forceNew: true, reconnection: false });
  s.state = null;
  s.gone = false;
  s.replaced = false;
  s.on('state', (st) => (s.state = st));
  s.on('gone', () => (s.gone = true));
  s.on('replaced', () => (s.replaced = true));
  ctx.sockets.push(s);
  await new Promise((r) => {
    s.once('connect', r);
    s.once('gone', r);
  });
  if (!s.gone) s.hello = await call(s, 'hello', { token, takeover });
  return s;
}
const call = (s, event, payload = {}) => new Promise((resolve) => s.emit(event, payload, resolve));

async function until(pred, label = 'condition', ms = 2000) {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > ms) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}
const tick = () => new Promise((r) => setTimeout(r, 20));

/** A room with a host and one more player, both connected. */
async function twoPlayers(game = 'tap') {
  const made = await api('POST', '/rooms', { game, name: 'Ana' });
  const a = await client(made.body.code, made.body.token);
  const b = await client(made.body.code);
  const j = await call(b, 'join', { name: 'Bo' });
  assert.equal(j.ok, true);
  await until(() => a.state?.room.seats.length === 2, 'two seats');
  return { code: made.body.code, a, b, aTok: made.body.token, bTok: j.token };
}

describe('rooms', () => {
  beforeEach(async () => {
    ctx = await setup();
  });
  afterEach(async () => {
    for (const s of ctx.sockets) s.close();
    await ctx.rooms.close();
  });

  test('create, look up, and list open rooms; codes are 4 capital letters', async () => {
    const made = await api('POST', '/rooms', { game: 'tap', name: '  Ana  ' });
    assert.equal(made.status, 200);
    assert.match(made.body.code, /^[A-HJ-NP-Z]{4}$/);
    const info = await api('GET', `/rooms/${made.body.code.toLowerCase()}`);
    assert.equal(info.body.game, 'tap');
    assert.equal(info.body.host, 'Ana');
    assert.equal(info.body.players, 1);
    // Not listed until someone is actually connected to it.
    assert.equal((await api('GET', '/rooms')).body.rooms.length, 0);
    await client(made.body.code, made.body.token);
    await tick();
    assert.equal((await api('GET', '/rooms')).body.rooms[0].code, made.body.code);
    assert.equal((await api('GET', '/rooms/ZZZZ')).status, 404);
    assert.equal((await api('POST', '/rooms', { game: 'nope', name: 'A' })).status, 400);
    assert.equal((await api('POST', '/rooms', { game: 'tap', name: '' })).status, 400);
    assert.equal((await api('POST', '/rooms', { game: 'tap', name: 'x'.repeat(17) })).status, 400);
  });

  test('an unknown code gets "gone"', async () => {
    const s = await client('QQQQ');
    assert.equal(s.gone, true);
  });

  test('names: unique per room (case-insensitive), 1–16 characters; full rooms refuse', async () => {
    const { code, a } = await twoPlayers();
    const c = await client(code);
    assert.equal((await call(c, 'join', { name: 'ANA' })).code, 'name-taken');
    assert.equal((await call(c, 'join', { name: '   ' })).code, 'name-invalid');
    assert.equal((await call(c, 'join', { name: 'x'.repeat(17) })).code, 'name-invalid');
    assert.equal((await call(c, 'join', { name: '<b>Cy</b>' })).ok, true);
    const d = await client(code);
    assert.equal((await call(d, 'join', { name: 'Di' })).code, 'full');
    await until(() => a.state.room.seats.length === 3);
    assert.equal(a.state.room.seats[2].name, '<b>Cy</b>'); // stored as text; pages escape it
  });

  test('only the host starts, and only with enough players; settings are host-only and checked', async () => {
    const made = await api('POST', '/rooms', { game: 'tap', name: 'Ana' });
    const a = await client(made.body.code, made.body.token);
    assert.equal((await call(a, 'start')).code, 'too-few');
    const b = await client(made.body.code);
    await call(b, 'join', { name: 'Bo' });
    assert.equal((await call(b, 'start')).code, 'not-host');
    assert.equal((await call(b, 'settings', { laps: 2 })).code, 'not-host');
    assert.equal((await call(a, 'settings', { laps: 9 })).code, 'bad-setting');
    assert.equal((await call(a, 'settings', { laps: 2 })).ok, true);
    await call(b, 'ready', { ready: true });
    await until(() => a.state.room.seats[1].ready && a.state.room.settings.laps === 2, 'ready + settings');
    assert.equal((await call(a, 'start')).ok, true);
    await until(() => b.state.room.status === 'playing', 'playing');
    assert.equal(b.state.game.hud.actor, a.state.room.you);
    assert.equal(a.state.game.hud.yourTurn, true);
    assert.equal(b.state.game.hud.yourTurn, false);
    assert.equal((await call(b, 'act', { type: 'tap' })).ok, false);
    assert.equal((await call(a, 'act', { type: 'tap' })).ok, true);
    // Nobody can take a seat once a (non-late-join) Main Match is running.
    const c = await client(made.body.code);
    assert.equal((await call(c, 'join', { name: 'Cy' })).code, 'started');
    await until(() => c.state, 'state');
    assert.equal(c.state.game.hud.actor, b.state.room.you); // watchers see the public view
  });

  test('timers run on the server; a dropped player has 30 s, then plays on the default at once', async () => {
    const { code, a, b, bTok } = await twoPlayers();
    await call(a, 'settings', { laps: 3 });
    await call(a, 'start');
    await until(() => a.state?.room.status === 'playing');
    const match = ctx.rooms.rooms.get(code).match;
    await call(a, 'act', { type: 'tap' }); // now Bo's turn
    b.close();
    await until(() => a.state.room.seats[1].connected === false, 'Bo disconnected');
    assert.equal(a.state.room.seats[1].away, false);
    // Under 30 s: Bo's own turn timer keeps running and its default applies when it ends.
    ctx.clock.advance(tap.TURN_MS);
    assert.deepEqual(match.log.slice(-1), [`${b.state.room.you}:timeout`]);
    await call(a, 'act', { type: 'tap' });
    // At 30 s Bo is away: from then on Bo's turns resolve immediately.
    ctx.clock.advance(REJOIN_MS);
    ctx.clock.advance(0);
    await until(() => a.state.room.seats[1].away === true, 'away');
    assert.equal(match.log.at(-1), `${b.state.room.you}:away`);
    // Back again: Bo's seat, by token, and Bo is "here".
    const b2 = await client(code, bTok);
    assert.equal(b2.hello.you, b.state.room.you);
    await until(() => a.state.room.seats[1].connected === true, 'back');
  });

  test('the host passes on when the host is gone 30 s or leaves', async () => {
    const { code, a, b } = await twoPlayers();
    const anaId = a.state.room.you;
    a.close();
    await until(() => b.state.room.seats[0].connected === false);
    ctx.clock.advance(REJOIN_MS);
    await until(() => b.state.room.hostId === b.state.room.you, 'host moved to Bo');
    // Ana's waiting-room seat is freed after a while away.
    ctx.clock.advance(LOBBY_DROP_MS);
    ctx.rooms.sweep();
    await until(() => !b.state.room.seats.some((s) => s.id === anaId), 'seat freed');
    const c = await client(code);
    await call(c, 'join', { name: 'Cy' });
    await call(b, 'leave');
    await until(() => c.state.room.hostId === c.state.room.you, 'host moved to Cy');
  });

  test('leaving mid-match keeps the seat on defaults; Play again clears it', async () => {
    const { a, b } = await twoPlayers();
    await call(a, 'start');
    await until(() => b.state?.room.status === 'playing');
    assert.equal((await call(b, 'leave')).ok, true);
    await until(() => a.state.room.seats[1].away === true, 'Bo away');
    // Bo's turn comes up and resolves at once; laps=1 so the match ends.
    await call(a, 'act', { type: 'tap' });
    ctx.clock.advance(0);
    await until(() => a.state.room.status === 'over', 'over');
    const res = a.state.room.results;
    assert.deepEqual(res.columns, [{ key: 'taps', label: 'Taps' }]);
    assert.equal(res.names[res.rows[1].id], 'Bo');
    assert.equal((await call(b, 'again')).code, 'not-seated');
    assert.equal((await call(a, 'again')).ok, true);
    await until(() => a.state.room.status === 'lobby');
    assert.equal(a.state.room.seats.length, 1);
    assert.equal(a.state.game, null);
  });

  test('a second tab: asked first, then takes over; the first is told it was replaced', async () => {
    const { code, b, bTok } = await twoPlayers();
    const boId = b.state.room.you;
    const b2 = await client(code, bTok, false);
    assert.equal(b2.hello.code, 'in-use');
    assert.equal(b2.hello.name, 'Bo');
    const b3 = await client(code, bTok, true);
    assert.equal(b3.hello.you, boId);
    await until(() => b.replaced, 'replaced');
  });

  test('late-join games seat newcomers mid-match; endable games end on the host', async () => {
    const { code, a, b } = await twoPlayers('late');
    await call(a, 'start');
    await until(() => a.state?.room.status === 'playing');
    const c = await client(code);
    await until(() => c.state, 'state');
    assert.equal(c.state.room.canJoin, true);
    assert.equal((await call(c, 'join', { name: 'Cy' })).ok, true);
    assert.equal((await call(b, 'end')).code, 'not-host');
    assert.equal((await call(a, 'end')).ok, true);
  });

  test('rooms never see each other', async () => {
    const one = await twoPlayers();
    const other = await api('POST', '/rooms', { game: 'tap', name: 'Zed' });
    const z = await client(other.body.code, other.body.token);
    let leaked = 0;
    z.on('state', (st) => {
      if (st.room.code !== other.body.code) leaked++;
    });
    await call(one.a, 'start');
    await call(one.a, 'act', { type: 'tap' });
    await tick();
    assert.equal(leaked, 0);
    assert.equal(z.state.room.seats.length, 1);
    assert.equal(z.state.room.seats[0].name, 'Zed');
  });

  test('a room with nobody connected closes after 10 minutes', async () => {
    const { code, a, b } = await twoPlayers();
    a.close();
    b.close();
    await tick();
    ctx.rooms.sweep();
    ctx.clock.advance(EMPTY_ROOM_MS);
    ctx.rooms.sweep();
    assert.equal(ctx.rooms.rooms.has(code), false);
    assert.equal((await client(code)).gone, true);
  });

  test('nobody receives an update their view did not change (no timing side channel)', async () => {
    const { a, b } = await twoPlayers();
    await call(b, 'ready', { ready: true });
    await until(() => a.state.room.seats[1].ready, 'ready');
    let got = 0;
    a.on('state', () => got++);
    b.on('state', () => got++);
    await call(b, 'ready', { ready: true }); // no change at all
    await call(b, 'settings', {}); // not the host: refused
    await tick();
    assert.equal(got, 0);
    await call(b, 'ready', { ready: false });
    await until(() => got === 2, 'one update each');
  });

  test('games where leaving is a move hide who is connected during play', async () => {
    const { a, b } = await twoPlayers('hidden');
    await call(a, 'settings', { laps: 5 });
    await call(a, 'start');
    await until(() => a.state?.room.status === 'playing');
    b.close();
    await tick();
    ctx.clock.advance(REJOIN_MS);
    await tick();
    assert.equal(a.state.room.status, 'playing');
    const bo = a.state.room.seats[1];
    assert.equal(bo.connected, true);
    assert.equal(bo.away, false);
  });

  test('health counts connected players per game', async () => {
    await twoPlayers();
    const h = ctx.rooms.health();
    assert.equal(h.games.tap.players, 2);
    assert.equal(h.games.tap.summary, '2 playing in 1 room');
    assert.equal(h.games.late.summary, 'Nobody playing right now');
  });
});
