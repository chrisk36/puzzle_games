// Hold Out engine: every rule, driven with FakeClock. Times below are relative to the auction's
// start (T0) unless they say otherwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock } from '../../../lib/clock.js';
import { createMatch, START_BANK, ROUNDS, READY_MS, COUNTDOWN_MS, PAUSE_MS, TICK_MS } from '../engine.js';
import rules from '../rules.js';

const SEATS = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Bo' },
  { id: 'c', name: 'Cy' },
];

function setup(seats = SEATS) {
  const clock = new FakeClock();
  let changes = 0;
  const m = createMatch({ seats, settings: {}, clock, rng: () => 0.5, onChange: () => changes++ });
  const ok = (id, type) => {
    const r = m.act(id, { type });
    assert.equal(r.ok, true, `${id} ${type}: ${r.error}`);
    return r;
  };
  return {
    clock,
    m,
    ok,
    get changes() {
      return changes;
    },
    st: () => m._debug(),
    bank: (id) => m._debug().players[id].bank,
    tokens: (id) => m._debug().players[id].tokens,
    lastLog: () => m._debug().log.at(-1),
  };
}

/** Press for `holders`, end Ready (early if everyone connected is holding, else by timeout), run the countdown. Returns T0. */
function toAuction(g, holders) {
  for (const id of holders) g.ok(id, 'press');
  if (g.m.view(null).phase === 'ready') g.clock.advance(g.m.view(null).hud.deadline - g.clock.now());
  assert.equal(g.m.view(null).phase, 'countdown');
  g.clock.advance(COUNTDOWN_MS);
  return g.st().auctionAt ?? g.clock.now();
}

/** Move the clock to T0 + ms. */
const at = (g, t0, ms) => g.clock.advance(t0 + ms - g.clock.now());

/** Finish the result pause and land in the next round's Ready. */
function nextRound(g) {
  assert.equal(g.m.view(null).phase, 'result');
  g.clock.advance(g.m.view(null).hud.deadline - g.clock.now());
}

// ---- setup and Ready ---------------------------------------------------------------------------

test('starts in round 1 Ready, 15 s, banks of 600.0 s, no tokens', () => {
  const g = setup();
  const v = g.m.view('a');
  assert.equal(v.round, 1);
  assert.equal(v.rounds, 19);
  assert.equal(ROUNDS, 19);
  assert.equal(v.phase, 'ready');
  assert.equal(v.hud.phase, 'ready');
  assert.equal(v.hud.label, 'Ready');
  assert.equal(v.hud.round, 'Round 1 of 19');
  assert.equal(v.hud.deadline, g.clock.now() + READY_MS);
  assert.equal(v.readyEndsAt, g.clock.now() + READY_MS);
  assert.equal(v.hud.actor, null);
  assert.equal(v.hud.waiting, null);
  assert.equal(v.hud.yourTurn, true);
  assert.deepEqual(v.you, { state: 'idle', releasedIn: null });
  assert.deepEqual(v.players, [
    { id: 'a', name: 'Ana', tokens: 0 },
    { id: 'b', name: 'Bo', tokens: 0 },
    { id: 'c', name: 'Cy', tokens: 0 },
  ]);
  assert.equal(v.announcement, null);
  assert.equal(START_BANK, 6000);
  for (const s of SEATS) assert.equal(g.bank(s.id), 6000);
});

test('Ready times out after 15 s; anyone not holding sits the round out', () => {
  const g = setup();
  g.ok('a', 'press');
  g.ok('b', 'press');
  g.clock.advance(READY_MS - 1);
  assert.equal(g.m.view(null).phase, 'ready');
  const before = g.changes;
  g.clock.advance(1);
  const v = g.m.view('c');
  assert.equal(v.phase, 'countdown');
  assert.ok(g.changes > before, 'onChange after a timer');
  assert.equal(v.you.state, 'out');
  assert.equal(g.m.view('a').you.state, 'holding');
  assert.equal(v.hud.deadline, g.clock.now() + COUNTDOWN_MS);
  assert.equal(v.countdownEndsAt, g.clock.now() + COUNTDOWN_MS);
  const r = g.m.act('c', { type: 'press' });
  assert.equal(r.ok, false);
  assert.match(r.error, /started without you/);
});

test('Ready ends early once every connected player is holding', () => {
  const g = setup();
  g.ok('a', 'press');
  g.ok('b', 'press');
  assert.equal(g.m.view(null).phase, 'ready');
  g.clock.advance(3000);
  g.ok('c', 'press');
  const v = g.m.view(null);
  assert.equal(v.phase, 'countdown');
  assert.equal(v.hud.deadline, g.clock.now() + COUNTDOWN_MS);
});

test('Ready does not wait for disconnected players, or for anyone who already let go', () => {
  const g = setup();
  g.m.presence('c', 'gone');
  g.ok('a', 'press');
  g.ok('b', 'press');
  assert.equal(g.m.view(null).phase, 'countdown');
  assert.equal(g.m.view('c').you.state, 'out');

  const g2 = setup();
  g2.ok('a', 'press');
  g2.ok('a', 'release'); // a lets go during Ready: final
  g2.ok('b', 'press');
  g2.ok('c', 'press');
  assert.equal(g2.m.view(null).phase, 'countdown');
  assert.deepEqual(g2.m.view('a').you, { state: 'released', releasedIn: 'ready' });
});

test('Ready with nobody connected waits out the full 15 s', () => {
  const g = setup();
  for (const s of SEATS) g.m.presence(s.id, 'away');
  assert.equal(g.m.view(null).phase, 'ready');
  g.clock.advance(READY_MS);
  assert.equal(g.m.view(null).phase, 'countdown');
});

test('letting go during Ready is final for the round; pressing twice is harmless', () => {
  const g = setup();
  g.ok('a', 'press');
  g.ok('a', 'press');
  assert.equal(g.m.view('a').you.state, 'holding');
  g.ok('a', 'release');
  const r = g.m.act('a', { type: 'press' });
  assert.equal(r.ok, false);
  assert.match(r.error, /already let go/);
  assert.equal(g.m.view('a').hud.yourTurn, false);
  g.clock.advance(READY_MS + COUNTDOWN_MS);
  assert.equal(g.lastLog().winnerId, null);
  assert.equal(g.bank('a'), 6000);
});

// ---- Countdown -----------------------------------------------------------------------------------

test('opting out in the countdown costs nothing', () => {
  const g = setup();
  g.ok('a', 'press');
  g.ok('b', 'press');
  g.ok('c', 'press');
  g.clock.advance(2000);
  g.ok('c', 'release');
  assert.deepEqual(g.m.view('c').you, { state: 'released', releasedIn: 'countdown' });
  // The countdown always runs its full 5 s (ending it early would say who let go).
  assert.equal(g.m.view(null).phase, 'countdown');
  g.clock.advance(COUNTDOWN_MS - 2000);
  assert.equal(g.m.view(null).phase, 'auction');
  const t0 = g.st().auctionAt;
  at(g, t0, 1234);
  g.ok('a', 'release');
  at(g, t0, 1400);
  assert.equal(g.m.view(null).phase, 'result');
  assert.equal(g.bank('c'), 6000);
  assert.equal(g.bank('a'), 6000 - 12);
  assert.equal(g.bank('b'), 6000 - 12);
  assert.equal(g.tokens('b'), 1);
});

test('nobody can press during the countdown or the auction', () => {
  const g = setup();
  g.ok('a', 'press');
  g.ok('b', 'press');
  g.clock.advance(READY_MS);
  assert.equal(g.m.act('c', { type: 'press' }).ok, false);
  g.clock.advance(COUNTDOWN_MS);
  assert.equal(g.m.view(null).phase, 'auction');
  const r = g.m.act('c', { type: 'press' });
  assert.equal(r.ok, false);
  assert.equal(g.m.view('c').you.state, 'out');
});

// ---- The auction -----------------------------------------------------------------------------------

test('a won round: bids floor to 0.1 s, every bidder pays, the winner pays the clock when they became the last', () => {
  const g = setup();
  const t0 = toAuction(g, ['a', 'b', 'c']);
  const v = g.m.view('a');
  assert.equal(v.phase, 'auction');
  assert.equal(v.auctionAt, t0);
  assert.equal(v.hud.deadline, null);
  assert.equal(v.hud.label, 'Auction');
  assert.equal(v.hud.yourTurn, false);
  assert.equal(t0, g.clock.now());

  at(g, t0, 4270);
  g.ok('a', 'release');
  at(g, t0, 9810);
  g.ok('b', 'release');
  // Only Cy holds, but the round waits for the end of this tenth (9.9 s).
  assert.equal(g.m.view(null).phase, 'auction');
  at(g, t0, 9899);
  assert.equal(g.m.view(null).phase, 'auction');
  const before = g.changes;
  at(g, t0, 9900);
  assert.ok(g.changes > before);
  const v2 = g.m.view('c');
  assert.equal(v2.phase, 'result');
  assert.deepEqual(v2.announcement, { round: 1, winnerId: 'c', time: 98 });
  assert.deepEqual(v2.you, { state: 'won', releasedIn: null });
  assert.equal(v2.hud.deadline, g.clock.now() + PAUSE_MS);
  assert.equal(v2.nextAt, g.clock.now() + PAUSE_MS);
  assert.equal(g.bank('a'), 6000 - 42);
  assert.equal(g.bank('b'), 6000 - 98);
  assert.equal(g.bank('c'), 6000 - 98);
  assert.equal(g.tokens('c'), 1);
  assert.equal(g.tokens('a'), 0);
  assert.deepEqual(
    v2.players.map((p) => p.tokens),
    [0, 0, 1],
  );
  // Cy letting go after winning changes nothing.
  at(g, t0, 12_000);
  g.ok('c', 'release');
  assert.equal(g.bank('c'), 6000 - 98);
  assert.equal(g.m.view('c').you.state, 'won');
});

test('the last bidders letting go in the same tenth tie: no token, everyone pays', () => {
  const g = setup();
  const t0 = toAuction(g, ['a', 'b', 'c']);
  at(g, t0, 8460);
  g.ok('a', 'release');
  at(g, t0, 15_020);
  g.ok('b', 'release');
  at(g, t0, 15_070);
  g.ok('c', 'release');
  assert.equal(g.m.view(null).phase, 'auction');
  at(g, t0, 15_100);
  const v = g.m.view('c');
  assert.equal(v.phase, 'result');
  assert.deepEqual(v.announcement, { round: 1, winnerId: null, time: null });
  assert.equal(g.bank('a'), 6000 - 84);
  assert.equal(g.bank('b'), 6000 - 150);
  assert.equal(g.bank('c'), 6000 - 150);
  for (const s of SEATS) assert.equal(g.tokens(s.id), 0);
});

test('three bidders letting go in the same tenth all tie', () => {
  const g = setup();
  const t0 = toAuction(g, ['a', 'b', 'c']);
  at(g, t0, 3000);
  g.ok('a', 'release');
  at(g, t0, 3050);
  g.ok('b', 'release');
  at(g, t0, 3099);
  g.ok('c', 'release');
  at(g, t0, 3100);
  assert.equal(g.lastLog().winnerId, null);
  for (const s of SEATS) assert.equal(g.bank(s.id), 6000 - 30);
});

test('a release in the next tenth is not simultaneous', () => {
  const g = setup();
  const t0 = toAuction(g, ['a', 'b']);
  at(g, t0, 5090);
  g.ok('a', 'release');
  at(g, t0, 5100); // the decision for tenth 50 runs before b's release at 5.100
  g.ok('b', 'release');
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: 'b', time: 50 });
  assert.equal(g.bank('b'), 6000 - 50);
  assert.equal(g.bank('a'), 6000 - 50);
});

test('two bidders letting go together within a tenth, with a third still holding: the third wins', () => {
  const g = setup();
  const t0 = toAuction(g, ['a', 'b', 'c']);
  at(g, t0, 2210);
  g.ok('a', 'release');
  at(g, t0, 2250);
  g.ok('b', 'release');
  at(g, t0, 2300);
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: 'c', time: 22 });
});

test('exactly one bidder after the countdown wins at once with 0.0', () => {
  const g = setup();
  g.ok('b', 'press');
  g.clock.advance(READY_MS + COUNTDOWN_MS);
  const v = g.m.view('b');
  assert.equal(v.phase, 'result');
  assert.deepEqual(v.announcement, { round: 1, winnerId: 'b', time: 0 });
  assert.equal(v.you.state, 'won');
  assert.equal(g.bank('b'), 6000);
  assert.equal(g.tokens('b'), 1);
});

test('no bidders: no token', () => {
  const g = setup();
  g.ok('a', 'press');
  g.ok('b', 'press');
  g.ok('c', 'press');
  g.ok('a', 'release');
  g.ok('b', 'release');
  g.ok('c', 'release');
  g.clock.advance(COUNTDOWN_MS);
  const v = g.m.view(null);
  assert.equal(v.phase, 'result');
  assert.deepEqual(v.announcement, { round: 1, winnerId: null, time: null });
  for (const s of SEATS) assert.equal(g.tokens(s.id), 0);
  for (const s of SEATS) assert.equal(g.bank(s.id), 6000);
});

test('5 s pause between rounds, then the next Ready', () => {
  const g = setup();
  g.ok('a', 'press');
  g.clock.advance(READY_MS + COUNTDOWN_MS);
  assert.equal(g.m.view(null).phase, 'result');
  g.clock.advance(PAUSE_MS - 1);
  assert.equal(g.m.view(null).phase, 'result');
  g.clock.advance(1);
  const v = g.m.view('a');
  assert.equal(v.phase, 'ready');
  assert.equal(v.round, 2);
  assert.equal(v.you.state, 'idle');
  // The last announcement stays visible.
  assert.deepEqual(v.announcement, { round: 1, winnerId: 'a', time: 0 });
});

// ---- Banks running out ----------------------------------------------------------------------------

test('a bank reaching 0.0 lets go at that instant; two running out together tie', () => {
  const g = setup();
  const t0 = toAuction(g, ['a', 'b']);
  at(g, t0, 599_999);
  assert.equal(g.m.view(null).phase, 'auction');
  at(g, t0, 600_000); // both banks hit 0.0 at 600.0 s: same tenth
  assert.equal(g.st().players.a.state, 'released');
  at(g, t0, 600_100);
  assert.equal(g.lastLog().winnerId, null);
  assert.equal(g.bank('a'), 0);
  assert.equal(g.bank('b'), 0);

  // Round 2: Ana (0.0 left) and Cy bid. Ana lets go the instant the auction starts, bid 0.0.
  nextRound(g);
  const t1 = toAuction(g, ['a', 'c']);
  assert.equal(g.m.view('a').you.state, 'released');
  assert.equal(g.m.view('a').you.releasedIn, 'auction');
  assert.equal(g.m.view('c').you.state, 'holding');
  at(g, t1, 100);
  assert.deepEqual(g.m.view(null).announcement, { round: 2, winnerId: 'c', time: 0 });
  assert.equal(g.bank('c'), 6000);
  assert.equal(g.bank('a'), 0);
});

test('a bank running out mid-auction hands the round to the last holder at that time', () => {
  const g = setup();
  let t0 = toAuction(g, ['a', 'b']);
  at(g, t0, 100_000);
  g.ok('b', 'release');
  at(g, t0, 100_100);
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: 'a', time: 1000 });
  assert.equal(g.bank('a'), 5000);
  nextRound(g);
  t0 = toAuction(g, ['a', 'c']);
  at(g, t0, 500_000); // Ana's 500.0 s runs out
  assert.equal(g.m.view('a').you.state, 'released');
  at(g, t0, 500_100);
  assert.deepEqual(g.m.view(null).announcement, { round: 2, winnerId: 'c', time: 5000 });
  assert.equal(g.bank('a'), 0);
  assert.equal(g.bank('c'), 1000);
});

test('the last holder running out of bank in the same tenth as the release ties', () => {
  const g = setup();
  let t0 = toAuction(g, ['a', 'b']);
  at(g, t0, 100_000);
  g.ok('b', 'release');
  at(g, t0, 100_100); // Ana wins, 5000 left
  nextRound(g);
  t0 = toAuction(g, ['a', 'c']);
  at(g, t0, 499_950);
  g.ok('c', 'release'); // tenth 4999: Ana alone; her bank runs out at 500.0 s, the next tenth
  at(g, t0, 500_000);
  assert.deepEqual(g.m.view(null).announcement, { round: 2, winnerId: 'a', time: 4999 });
  assert.equal(g.bank('a'), 1);
  nextRound(g);
  t0 = toAuction(g, ['a', 'c']);
  at(g, t0, 50);
  g.ok('c', 'release'); // tenth 0; Ana's 0.1 s runs out at 0.1, the next tenth: she wins at 0.0
  at(g, t0, 100);
  assert.deepEqual(g.m.view(null).announcement, { round: 3, winnerId: 'a', time: 0 });
  assert.equal(g.bank('a'), 1);
  nextRound(g);
  t0 = toAuction(g, ['a', 'c']);
  at(g, t0, 120);
  g.ok('c', 'release'); // tenth 1, the same tenth Ana's bank ran out in (0.1 s): tie
  at(g, t0, 200);
  assert.equal(g.lastLog().winnerId, null);
  assert.equal(g.bank('a'), 0);
});

test('a late timer still runs events in order at their own times', () => {
  const g = setup();
  const t0 = toAuction(g, ['a', 'b', 'c']);
  at(g, t0, 1000);
  g.ok('a', 'release');
  at(g, t0, 1030);
  g.ok('b', 'release'); // decision due at 1.1 s
  // The real clock can run late: jump past the decision without firing timers.
  g.clock.t = t0 + 1250;
  g.ok('c', 'release'); // arrives after the decision was due: Cy already won at 1.0
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: 'c', time: 10 });
  assert.equal(g.bank('c'), 6000 - 10);
});

// ---- presence ---------------------------------------------------------------------------------------

test('disconnecting lets go at once: in the auction it sets the bid then', () => {
  const g = setup();
  const t0 = toAuction(g, ['a', 'b', 'c']);
  at(g, t0, 7777);
  g.m.presence('a', 'gone');
  assert.equal(g.st().players.a.state, 'released');
  assert.equal(g.bank('a'), 6000 - 77);
  at(g, t0, 9000);
  g.m.presence('b', 'away');
  at(g, t0, 9100);
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: 'c', time: 90 });
});

test('disconnecting while holding in Ready or the countdown lets go for free; coming back allows pressing next Ready', () => {
  const g = setup();
  g.ok('a', 'press');
  g.m.presence('a', 'gone');
  assert.deepEqual(g.m.view('a').you, { state: 'released', releasedIn: 'ready' });
  g.m.presence('a', 'here');
  assert.equal(g.m.act('a', { type: 'press' }).ok, false);
  g.ok('b', 'press');
  g.ok('c', 'press'); // a already let go: not waited for
  assert.equal(g.m.view(null).phase, 'countdown');
  g.m.presence('c', 'gone');
  assert.deepEqual(g.m.view('c').you, { state: 'released', releasedIn: 'countdown' });
  g.clock.advance(COUNTDOWN_MS);
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: 'b', time: 0 });
  assert.equal(g.bank('c'), 6000);
  nextRound(g);
  g.ok('a', 'press');
  assert.equal(g.m.view('a').you.state, 'holding');
});

test('away players sit out every round at once and are never waited for', () => {
  const g = setup();
  g.m.presence('c', 'gone');
  g.clock.advance(30_000); // the room says away after 30 s; here the round already moved on
  g.m.presence('c', 'away');
  for (let r = 0; r < 3; r++) {
    if (g.m.view(null).phase === 'result') nextRound(g);
    g.ok('a', 'press');
    g.ok('b', 'press');
    assert.equal(g.m.view(null).phase, 'countdown', 'Ready ends as soon as a and b hold');
    assert.equal(g.m.view('c').you.state, 'out');
    assert.equal(g.m.view('c').hud.yourTurn, false);
    const t0 = g.clock.now() + COUNTDOWN_MS;
    at(g, t0, 300);
    g.ok('a', 'release');
    at(g, t0, 400);
  }
  assert.equal(g.tokens('b'), 3);
  g.m.presence('c', 'here');
  nextRound(g);
  assert.equal(g.m.view('c').hud.yourTurn, true);
});

// ---- validation ---------------------------------------------------------------------------------------

test('act validates its input and never throws', () => {
  const g = setup();
  for (const bad of [null, undefined, 'press', 42, [], {}, { type: 'bid' }, { type: 'press', extra: 1, type2: 'x' }]) {
    const r = g.m.act('a', bad);
    assert.equal(typeof r.ok, 'boolean');
    if (!r.ok) assert.ok(r.error.length > 0 && r.error.length < 60);
  }
  assert.equal(g.m.act('zzz', { type: 'press' }).ok, false);
  assert.equal(g.m.act(null, { type: 'press' }).ok, false);
  // Releasing without holding is a harmless no-op.
  assert.deepEqual(g.m.act('b', { type: 'release' }), { ok: true });
  assert.equal(g.m.view('b').you.state, 'idle');
  // Pressing between rounds
  g.ok('a', 'press');
  g.clock.advance(READY_MS + COUNTDOWN_MS);
  const r = g.m.act('b', { type: 'press' });
  assert.equal(r.ok, false);
  assert.match(r.error, /next round/);
  g.m.presence('zzz', 'gone'); // unknown seat: ignored
});

// ---- hidden information ---------------------------------------------------------------------------------

function publicPart(v) {
  const { you, hud, ...rest } = v;
  const { yourTurn, ...h } = hud;
  return { ...rest, hud: h };
}

test('views never carry a bank, a bid, or anyone else’s holding state', () => {
  const g = setup();
  const views = () => [null, 'a', 'b', 'c'].map((id) => g.m.view(id));
  const check = (where) => {
    const vs = views();
    const pub = JSON.stringify(publicPart(vs[0]));
    for (const v of vs) {
      assert.equal(JSON.stringify(publicPart(v)), pub, `${where}: only "you" and yourTurn differ`);
      const text = JSON.stringify(v);
      assert.doesNotMatch(text, /bank|bid|hold(ers|ing)?Count|releaseAt/i, `${where}: ${text}`);
      for (const p of v.players) assert.deepEqual(Object.keys(p).sort(), ['id', 'name', 'tokens']);
      if (v.you) assert.deepEqual(Object.keys(v.you).sort(), ['releasedIn', 'state']);
    }
    assert.equal(vs[0].you, null);
    assert.equal(vs[0].hud.yourTurn, false);
  };
  check('ready');
  g.ok('a', 'press');
  check('ready, a holding');
  g.ok('b', 'press');
  g.clock.advance(READY_MS);
  check('countdown');
  g.clock.advance(COUNTDOWN_MS);
  const t0 = g.st().auctionAt;
  check('auction');
  at(g, t0, 4321);
  g.ok('a', 'release');
  check('auction, a released, decision pending');
  at(g, t0, 4400);
  check('result');
  const text = JSON.stringify(g.m.view('b'));
  assert.ok(!text.includes(String(6000 - 43)), 'no bank number');
  assert.ok(!text.includes('5957'), 'no bank number');
  nextRound(g);
  check('next ready');
});

test('“No winner” looks the same whether nobody bid or the round tied', () => {
  const g = setup();
  g.clock.advance(READY_MS + COUNTDOWN_MS); // no bidders
  const none = g.m.view(null).announcement;
  nextRound(g);
  const t0 = toAuction(g, ['a', 'b']);
  at(g, t0, 1010);
  g.ok('a', 'release');
  g.ok('b', 'release');
  at(g, t0, 1100);
  const tie = g.m.view(null).announcement;
  assert.deepEqual({ ...none, round: 0 }, { ...tie, round: 0 });
});

// ---- the end ------------------------------------------------------------------------------------------------

test('after round 19: over, banks revealed, ranked by tokens then time left, shared places', () => {
  const seats = [...SEATS, { id: 'd', name: 'Di' }];
  const g = setup(seats);
  // Round 1: a wins at 0.0. Round 2: b wins at 0.0. Round 3: a and c bid, c lets go at 2.05, a wins 2.0.
  g.ok('a', 'press');
  g.clock.advance(READY_MS + COUNTDOWN_MS);
  nextRound(g);
  g.ok('b', 'press');
  g.clock.advance(READY_MS + COUNTDOWN_MS);
  nextRound(g);
  const t0 = toAuction(g, ['a', 'c']);
  at(g, t0, 2050);
  g.ok('c', 'release');
  at(g, t0, 2100);
  assert.equal(g.tokens('a'), 2);
  // Rounds 4–19: nobody presses. d stays untouched: tied with nobody.
  while (!g.m.over) {
    assert.ok(g.st().round <= 19);
    g.clock.advance(1000);
  }
  assert.equal(g.st().round, 19);
  assert.equal(g.m.view(null).phase, 'over');
  assert.equal(g.m.view(null).hud.phase, 'over');
  assert.equal(g.m.view(null).hud.deadline, null);
  assert.equal(g.clock.pending, 0, 'no timers left');
  const res = g.m.results();
  assert.deepEqual(res.columns, [
    { key: 'tokens', label: 'Tokens' },
    { key: 'timeLeft', label: 'Time left' },
  ]);
  assert.deepEqual(
    res.rows.map((r) => [r.id, r.place, r.tokens, r.timeLeft]),
    [
      ['a', 1, 2, '598.0 s'],
      ['b', 2, 1, '600.0 s'],
      ['d', 3, 0, '600.0 s'],
      ['c', 4, 0, '598.0 s'],
    ],
  );
  assert.equal(g.m.act('a', { type: 'press' }).ok, false);
});

test('players tied on tokens and time share a place', () => {
  const g = setup();
  while (!g.m.over) g.clock.advance(5000);
  const res = g.m.results();
  assert.deepEqual(
    res.rows.map((r) => [r.id, r.place]),
    [
      ['a', 1],
      ['b', 1],
      ['c', 1],
    ],
  );
});

test('the full match takes 19 rounds of Ready, countdown and pause when nobody bids', () => {
  const g = setup();
  const start = g.clock.now();
  while (!g.m.over) g.clock.advance(100);
  assert.equal(g.clock.now() - start, 19 * (READY_MS + COUNTDOWN_MS + PAUSE_MS));
});

test('dispose clears every timer', () => {
  const g = setup();
  g.ok('a', 'press');
  g.ok('b', 'press');
  g.clock.advance(READY_MS + COUNTDOWN_MS + 500);
  assert.ok(g.clock.pending > 0);
  g.m.dispose();
  assert.equal(g.clock.pending, 0);
});

test('every phase the engine reports has a rulebook tab', () => {
  const g = setup();
  const seen = new Set();
  const note = () => seen.add(g.m.view(null).hud.phase);
  note();
  g.ok('a', 'press');
  g.ok('b', 'press');
  g.clock.advance(READY_MS);
  note();
  g.clock.advance(COUNTDOWN_MS);
  note();
  g.clock.advance(1000);
  g.ok('a', 'release');
  g.clock.advance(TICK_MS);
  note();
  while (!g.m.over) g.clock.advance(5000);
  note();
  assert.deepEqual([...seen].sort(), ['auction', 'countdown', 'over', 'ready', 'result']);
  for (const p of [...seen, 'lobby']) assert.ok(rules.phaseToTab[p], `phaseToTab.${p}`);
});
