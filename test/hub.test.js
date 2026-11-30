// The hub as a whole: routing, path prefixes, both games mounted at once on one server.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { createHub, hubRoutes } from '../server.js';
import { GAMES, SECTIONS } from '../games/registry.js';

const H13 = '/devils-plan/season-3/heavy-13';
const SC = '/devils-plan/season-3/secret-code';

async function startHub(env = {}) {
  const hub = await createHub({ env });
  await new Promise((r) => hub.server.listen(0, r));
  hub.url = `http://localhost:${hub.server.address().port}`;
  return hub;
}

const get = (hub, p, opts = {}) => fetch(hub.url + p, { redirect: 'manual', ...opts });
const post = async (hub, p, body) => {
  const r = await fetch(hub.url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

async function until(pred, label = 'condition', ms = 3000) {
  const start = Date.now();
  while (!(await pred())) {
    if (Date.now() - start > ms) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}

/** Open a Heavy 13 event stream the way the browser's EventSource does. */
function stream(hub, code, pid) {
  const ctrl = new AbortController();
  const s = { messages: [], status: null, last: null, close: () => ctrl.abort() };
  s.ready = fetch(`${hub.url}${H13}/api/events?code=${code}&pid=${pid}`, { signal: ctrl.signal })
    .then(async (res) => {
      s.status = res.status;
      if (res.status !== 200) return;
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = chunk.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n');
          if (data) s.messages.push((s.last = JSON.parse(data)));
        }
      }
    })
    .catch(() => {});
  return s;
}

const scClient = (hub, opts = {}) =>
  connect(hub.url, { path: `${SC}/socket.io`, transports: ['websocket'], forceNew: true, reconnection: false, ...opts });
const call = (s, event, payload = {}) => new Promise((resolve) => s.emit(event, payload, resolve));

describe('hub routing', () => {
  let hub;
  before(async () => (hub = await startHub()));
  after(() => hub.close());

  test('every hub route answers with the hub page', async () => {
    for (const p of hubRoutes()) {
      const r = await get(hub, p);
      assert.equal(r.status, 200, p);
      assert.match(await r.text(), /<title>Puzzle Games<\/title>/, p);
    }
    assert.ok(hubRoutes().has('/devils-plan/season-3'));
    assert.ok(hubRoutes().has('/christians-games'));
  });

  test('unknown URLs get the in-theme 404 page with a 404 status', async () => {
    for (const p of ['/nope', '/devils-plan/season-9', `${H13}/nope`, `${SC}/nope.js`, '/static/nope.js']) {
      const r = await get(hub, p);
      assert.equal(r.status, 404, p);
      if (!p.startsWith('/static')) assert.match(await r.text(), /hub\.js/, p);
    }
  });

  test('trailing slashes and old paths redirect, keeping the query string', async () => {
    const cases = [
      ['/devils-plan/', '/devils-plan'],
      [`${H13}/`, H13],
      ['/heavy-13', H13],
      ['/heavy13', H13],
      ['/secret-code?x=1', `${SC}?x=1`],
      ['/index.html', '/'],
    ];
    for (const [from, to] of cases) {
      const r = await get(hub, from);
      assert.equal(r.status, 301, from);
      assert.equal(r.headers.get('location'), to, from);
    }
  });

  test('/healthz reports every live game', async () => {
    const j = await (await get(hub, '/healthz')).json();
    assert.equal(j.ok, true);
    for (const g of GAMES.filter((x) => x.status === 'live')) assert.ok(j.games[g.id], g.id);
  });

  test('game pages point every URL under their prefix and carry the credit and hub link', async () => {
    for (const p of [H13, SC]) {
      const html = await (await get(hub, p)).text();
      assert.ok(!html.includes('%BASE_PATH%'), `${p}: placeholder left`);
      assert.match(html, new RegExp(`<meta name="base-path" content="${p}"`));
      assert.match(html, /<hub-back><\/hub-back>/);
      assert.match(html, /fan-made recreation of a game from The Devil's Plan Season 3/);
      assert.match(html, /not affiliated with or endorsed by Netflix or TEO/i);
      // No root-relative game URLs left (only hub-level ones: the kit and /about).
      const abs = [...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((m) => m[1]);
      for (const u of abs) assert.ok(u.startsWith(p) || u === '/static/kit.js' || u === '/about', `${p}: ${u}`);
    }
    const sc = await (await get(hub, SC)).text();
    assert.match(sc, new RegExp(`src="${SC}/socket.io/socket.io.js"`));
    assert.equal((await get(hub, `${SC}/socket.io/socket.io.js`)).status, 200);
    assert.equal((await get(hub, `${SC}/style.css`)).status, 200);
    assert.equal((await get(hub, '/socket.io/socket.io.js')).status, 404, 'no Socket.IO at the root');
  });

  test('the registry is served to the browser and agrees with itself', async () => {
    const r = await get(hub, '/static/registry.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /javascript/);
    for (const g of GAMES) {
      const s = SECTIONS.find((x) => x.id === g.section);
      assert.ok(s, g.id);
      assert.ok(g.path.startsWith(s.path + '/'), g.id);
    }
  });
});

describe('two games, one server', () => {
  let hub;
  before(async () => (hub = await startHub()));
  after(() => hub.close());

  test('Socket.IO only answers on Secret Code\'s path', async () => {
    const ok = scClient(hub);
    await new Promise((res, rej) => (ok.on('connect', res), ok.on('connect_error', rej)));
    ok.disconnect();

    const wrong = connect(hub.url, { transports: ['websocket'], forceNew: true, reconnection: false, timeout: 1500 });
    const err = await new Promise((res) => (wrong.on('connect', () => res(null)), wrong.on('connect_error', res)));
    wrong.disconnect();
    assert.ok(err, 'a socket on /socket.io must not connect');
  });

  test('both games at once; the same person (same name) in both; no crossed messages', async () => {
    // Heavy 13 room with Alice and Bob
    const a = (await post(hub, `${H13}/api/create`, { name: 'Alice' })).body;
    const b = (await post(hub, `${H13}/api/join`, { name: 'Bob', code: a.code })).body;
    const sa = stream(hub, a.code, a.pid);
    const sb = stream(hub, a.code, b.pid);
    await until(() => sa.last?.players.every((p) => p.connected) && sa.last.players.length === 2, 'heavy lobby');

    // Secret Code with Alice (the same person, other tab) and Carol
    const ca = scClient(hub);
    const cc = scClient(hub);
    const scMsgs = [];
    for (const s of [ca, cc]) s.onAny((ev, payload) => scMsgs.push([ev, payload]));
    await call(ca, 'hello', {});
    await call(cc, 'hello', {});
    assert.equal((await call(ca, 'join', { name: 'Alice' })).ok, true, 'Alice can use her name in both games');
    assert.equal((await call(cc, 'join', { name: 'Carol' })).ok, true);
    assert.equal((await call(ca, 'start')).ok, true);

    // Play in Heavy 13 while Secret Code runs.
    assert.equal((await post(hub, `${H13}/api/action`, { code: a.code, pid: a.pid, type: 'start' })).status, 200);
    await until(() => sb.last?.phase === 'choose', 'heavy choose');
    await until(() => ca.connected && scMsgs.some(([, st]) => st?.phase === 'round'), 'secret code round');

    // Nothing from one game shows up in the other.
    for (const m of [...sa.messages, ...sb.messages]) {
      assert.ok(m.code && Array.isArray(m.players) && !('round' in m && typeof m.round === 'object'));
      assert.ok(!m.players.some((p) => p.name === 'Carol'), 'Carol is only in Secret Code');
    }
    for (const [ev, st] of scMsgs) {
      assert.equal(ev, 'state');
      assert.ok(!('scales' in st) && !('code' in st));
      assert.ok(!st.players.some((p) => p.name === 'Bob'), 'Bob is only in Heavy 13');
    }
    const health = await (await get(hub, '/healthz')).json();
    assert.equal(health.games['heavy-13'].rooms, 1);
    assert.equal(health.games['heavy-13'].summary, '2 playing in 1 room');
    assert.equal(health.games['secret-code'].rooms.main.phase, 'round');
    assert.equal(health.games['secret-code'].summary, '2 in the room · round in progress');

    sa.close();
    sb.close();
    ca.disconnect();
    cc.disconnect();
  });
});

describe('Heavy 13 through the hub', () => {
  let hub;
  before(async () => (hub = await startHub()));
  after(() => hub.close());
  const create = (name) => post(hub, `${H13}/api/create`, { name });
  const join = (code, name) => post(hub, `${H13}/api/join`, { code, name });

  test('names: trimmed, 1–16 characters, unique per room case-insensitively, rendered as data', async () => {
    const host = await create('  Alice   Liddell ');
    assert.equal(host.status, 200);
    const s = stream(hub, host.body.code, host.body.pid);
    await until(() => s.last, 'state');
    assert.equal(s.last.players[0].name, 'Alice Liddell');

    for (const bad of ['', '   ', 'x'.repeat(17), 'a‮b', 42, null]) {
      const r = await join(host.body.code, bad);
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.ok(r.body.error, JSON.stringify(bad));
    }
    assert.match((await join(host.body.code, 'x'.repeat(17))).body.error, /at most 16/);
    assert.match((await join(host.body.code, '   ')).body.error, /enter a username/i);

    const taken = await join(host.body.code, 'ALICE LIDDELL');
    assert.equal(taken.status, 400);
    assert.match(taken.body.error, /taken/);

    assert.equal((await join(host.body.code, 'y'.repeat(16))).status, 200);
    assert.equal((await join(host.body.code, '🎲 Zoë 🎲')).status, 200);
    const html = (await join(host.body.code, '<b>x</b>')).status;
    assert.equal(html, 200, 'HTML-looking names are allowed; the client escapes them');
    // The same name in a different room is fine.
    assert.equal((await create('Alice Liddell')).status, 200);
    s.close();
  });

  test('invalid room code, full room, game already started', async () => {
    const r = await join('ZZZZ', 'Bob');
    assert.equal(r.status, 400);
    assert.match(r.body.error, /room does not exist/i);

    const host = (await create('Host')).body;
    for (let i = 1; i < 12; i++) assert.equal((await join(host.code, `P${i}`)).status, 200);
    const full = await join(host.code, 'Thirteenth');
    assert.match(full.body.error, /full/i);

    const g2 = (await create('H2')).body;
    await join(g2.code, 'Guest');
    const streams = [stream(hub, g2.code, g2.pid)];
    const guest = (await join(g2.code, 'Guest')).body; // reclaim: same seat, nobody connected
    streams.push(stream(hub, g2.code, guest.pid));
    await until(() => streams[0].last?.players.filter((p) => p.connected).length === 2, 'two connected');
    await post(hub, `${H13}/api/action`, { code: g2.code, pid: g2.pid, type: 'start' });
    const late = await join(g2.code, 'Latecomer');
    assert.match(late.body.error, /already started/);
    streams.forEach((s) => s.close());
  });

  test('refresh or lost connection: the player gets their seat back', async () => {
    const host = (await create('Ann')).body;
    const guest = (await join(host.code, 'Ben')).body;
    const sa = stream(hub, host.code, host.pid);
    let sb = stream(hub, host.code, guest.pid);
    await until(() => sa.last?.players.filter((p) => p.connected).length === 2, 'both here');
    await post(hub, `${H13}/api/action`, { code: host.code, pid: host.pid, type: 'start' });
    await until(() => sa.last?.phase === 'choose', 'choose');

    sb.close(); // tab closed / network dropped
    await until(() => sa.last.players.find((p) => p.name === 'Ben').connected === false, 'Ben away');

    // While Ben is away his name can't be stolen by a *connected* player, but Ben can come back.
    sb = stream(hub, host.code, guest.pid); // what EventSource's retry does with the saved session
    await until(() => sb.last?.you === guest.pid && sb.last.phase === 'choose', 'Ben back in his seat');
    assert.equal(sb.last.players.find((p) => p.name === 'Ben').connected, true);
    // Mid-game join by name also reclaims an empty seat (e.g. from another device).
    sb.close();
    await until(() => sa.last.players.find((p) => p.name === 'Ben').connected === false, 'Ben away again');
    assert.equal((await join(host.code, 'ben')).body.pid, guest.pid);
    sa.close();
  });

  test('a room that no longer exists answers the event stream with 404', async () => {
    const s = stream(hub, 'QQQQ', 'nobody');
    await s.ready;
    assert.equal(s.status, 404);
  });
});

describe('Heavy 13 timers keep the game moving', () => {
  let hub;
  before(
    async () =>
      (hub = await startHub({
        CHOOSE_SECONDS: '0.15',
        REVEAL_SECONDS: '0.05',
        STUDY_SECONDS: '0.05',
        TURN_SECONDS: '0.05',
        NO_PASS_TURN_SECONDS: '0.05',
      })),
  );
  after(() => hub.close());

  test('players who leave mid-round are played for; the game reaches the end', async () => {
    const host = (await post(hub, `${H13}/api/create`, { name: 'A' })).body;
    const guest = (await post(hub, `${H13}/api/join`, { code: host.code, name: 'B' })).body;
    const sa = stream(hub, host.code, host.pid);
    const sb = stream(hub, host.code, guest.pid);
    await until(() => sa.last?.players.filter((p) => p.connected).length === 2, 'both here');
    await post(hub, `${H13}/api/action`, { code: host.code, pid: host.pid, type: 'start' });
    await until(() => sa.last?.phase === 'choose', 'started');
    sa.close();
    sb.close(); // everyone gone

    const state = async () =>
      (await fetch(`${hub.url}${H13}/api/state?code=${host.code}&pid=${host.pid}`)).json();
    await until(async () => (await state()).phase === 'over', 'game over with nobody connected', 15000);
    const end = await state();
    assert.equal(end.round, 14);
    assert.equal(end.standings.length, 2);
  });
});

test('the timer env vars are read the same way as before', async () => {
  const { timersFromEnv } = await import('../games/heavy-13/server.js');
  assert.deepEqual(timersFromEnv({}), {
    CHOOSE_MS: 150_000,
    REVEAL_MS: 10_000,
    STUDY_MS: 90_000,
    HURRY_FLOOR_MS: 15_000,
    TURN_MS: 30_000,
    NO_PASS_TURN_MS: 5_000,
  });
  assert.equal(timersFromEnv({ CHOOSE_SECONDS: '60', TURN_SECONDS: '20' }).CHOOSE_MS, 60_000);
  assert.equal(timersFromEnv({ CHOOSE_SECONDS: '60', TURN_SECONDS: '20' }).TURN_MS, 20_000);
});
