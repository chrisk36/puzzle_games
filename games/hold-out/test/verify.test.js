// Hold Out: an independent check of every rule in the spec, the hidden information, the timers
// and act()'s robustness. Each test names the rule it proves. Times are server ms; "T0" is the
// auction's start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32, randInt } from '../../../lib/random.js';
import { createMatch, START_BANK, ROUNDS, READY_MS, COUNTDOWN_MS, PAUSE_MS, TICK_MS, fmtTenths } from '../engine.js';
import rules from '../rules.js';

const NAMES = ['Ana', 'Bo', 'Cy', 'Di', 'Eli', 'Fay', 'Gus', 'Hal'];
const seatsOf = (n) => NAMES.slice(0, n).map((name, i) => ({ id: `s${i}`, name }));

function make(n = 3, clock = new FakeClock()) {
  let changes = 0;
  const seats = seatsOf(n);
  const m = createMatch({ seats, settings: {}, clock, rng: mulberry32(1), onChange: () => changes++ });
  const g = {
    m,
    clock,
    seats,
    ids: seats.map((s) => s.id),
    changes: () => changes,
    dbg: () => m._debug(),
    bank: (id) => m._debug().players[id].bank,
    tokens: (id) => m._debug().players[id].tokens,
    phase: () => m.view(null).phase,
    ok(id, type) {
      const r = m.act(id, { type });
      assert.equal(r.ok, true, `${id} ${type}: ${r.error}`);
    },
    to: (t) => clock.advance(t - clock.now()),
  };
  return g;
}

/** From Ready: `holders` press, Ready ends (early or on time), the countdown runs. Returns T0. */
function toAuction(g, holders, { optOut = [] } = {}) {
  assert.equal(g.phase(), 'ready');
  for (const id of holders) g.ok(id, 'press');
  if (g.phase() === 'ready') g.to(g.m.view(null).hud.deadline);
  assert.equal(g.phase(), 'countdown');
  for (const id of optOut) g.ok(id, 'release');
  g.to(g.m.view(null).hud.deadline);
  return g.dbg().auctionAt;
}
const toNext = (g) => {
  assert.equal(g.phase(), 'result');
  g.to(g.m.view(null).hud.deadline);
};

// ================================================================================================
// SETUP
// ================================================================================================

test('spec: every bank starts at 600.0 s, kept in tenths', () => {
  const g = make(5);
  assert.equal(START_BANK, 6000);
  for (const id of g.ids) assert.equal(g.bank(id), 6000);
  g.m.presence('s0', 'away');
  while (!g.m.over) g.clock.advance(1000);
  for (const r of g.m.results().rows) assert.equal(r.timeLeft, '600.0 s');
});

test('spec: 19 rounds, then the Main Match is over', () => {
  const g = make(3);
  const rounds = new Set();
  while (!g.m.over) {
    rounds.add(g.m.view(null).round);
    g.clock.advance(250);
  }
  assert.equal(ROUNDS, 19);
  assert.deepEqual([...rounds], Array.from({ length: 19 }, (_, i) => i + 1));
  assert.equal(g.m.view(null).hud.phase, 'over');
});

test('spec: the public scoreboard is only tokens per player and the round number', () => {
  const g = make(4);
  const v = g.m.view(null);
  assert.deepEqual(Object.keys(v).sort(), ['announcement', 'auctionAt', 'countdownEndsAt', 'hud', 'nextAt', 'phase', 'players', 'readyEndsAt', 'round', 'rounds', 'you']);
  for (const p of v.players) assert.deepEqual(Object.keys(p).sort(), ['id', 'name', 'tokens']);
});

// ================================================================================================
// ROUND FLOW 1: READY
// ================================================================================================

test('spec Ready: lasts up to 15 s; anyone not holding then sits the round out', () => {
  const g = make(4);
  const start = g.clock.now();
  assert.equal(g.m.view('s0').hud.deadline, start + READY_MS);
  g.ok('s0', 'press');
  g.ok('s1', 'press');
  g.clock.advance(READY_MS - 1);
  assert.equal(g.phase(), 'ready');
  g.clock.advance(1);
  assert.equal(g.phase(), 'countdown');
  assert.equal(g.m.view('s2').you.state, 'out');
  assert.equal(g.m.view('s3').you.state, 'out');
  assert.equal(g.m.view('s0').you.state, 'holding');
  // A sitter-out can't get back in this round.
  assert.equal(g.m.act('s2', { type: 'press' }).ok, false);
  g.clock.advance(COUNTDOWN_MS);
  assert.equal(g.phase(), 'auction');
  assert.equal(g.m.act('s3', { type: 'press' }).ok, false);
  const d = g.dbg();
  assert.equal(d.players.s2.bidder, false);
  assert.equal(d.players.s0.bidder, true);
});

test('spec Ready: ends the moment every player is holding', () => {
  const g = make(5);
  for (const id of ['s0', 's1', 's2', 's3']) g.ok(id, 'press');
  g.clock.advance(4321);
  assert.equal(g.phase(), 'ready');
  g.ok('s4', 'press');
  assert.equal(g.phase(), 'countdown');
  assert.equal(g.m.view(null).hud.deadline, g.clock.now() + COUNTDOWN_MS);
});

test('spec Ready: a press is accepted only in Ready', () => {
  const g = make(3);
  g.ok('s0', 'press');
  g.ok('s1', 'press');
  g.to(g.m.view(null).hud.deadline);
  for (const ph of ['countdown', 'auction']) {
    assert.equal(g.phase(), ph);
    const r = g.m.act('s2', { type: 'press' });
    assert.equal(r.ok, false);
    assert.equal(g.m.view('s2').you.state, 'out');
    g.to(g.m.view(null).hud.deadline ?? g.clock.now() + 1000);
    if (ph === 'auction') break;
  }
  g.ok('s0', 'release');
  g.clock.advance(TICK_MS);
  assert.equal(g.phase(), 'result');
  assert.equal(g.m.act('s2', { type: 'press' }).ok, false);
});

// ================================================================================================
// ROUND FLOW 2: COUNTDOWN
// ================================================================================================

test('spec Countdown: 5 s; a holder letting go opts out and pays nothing', () => {
  const g = make(4);
  for (const id of g.ids) g.ok(id, 'press');
  const cdStart = g.clock.now();
  assert.equal(g.m.view('s0').countdownEndsAt, cdStart + COUNTDOWN_MS);
  g.clock.advance(4999);
  g.ok('s3', 'release');
  assert.deepEqual(g.m.view('s3').you, { state: 'released', releasedIn: 'countdown' });
  g.clock.advance(1);
  assert.equal(g.phase(), 'auction');
  const t0 = g.dbg().auctionAt;
  assert.equal(t0, cdStart + COUNTDOWN_MS);
  assert.equal(g.dbg().players.s3.bidder, false);
  g.to(t0 + 3000);
  g.ok('s0', 'release');
  g.ok('s1', 'release');
  g.to(t0 + 3100);
  assert.equal(g.m.view(null).announcement.winnerId, 's2');
  assert.equal(g.bank('s3'), 6000, 'opting out is free');
});

// ================================================================================================
// ROUND FLOW 3: AUCTION
// ================================================================================================

test('spec Auction: everyone holding when the countdown ends is a bidder; the round clock starts at 0.0', () => {
  const g = make(5);
  const t0 = toAuction(g, ['s0', 's1', 's3']);
  const v = g.m.view('s4');
  assert.equal(v.phase, 'auction');
  assert.equal(v.auctionAt, t0);
  assert.equal(t0, g.clock.now());
  const d = g.dbg();
  assert.deepEqual(
    g.ids.filter((id) => d.players[id].bidder),
    ['s0', 's1', 's3'],
  );
});

test('spec Auction: a bid is the server-measured hold time floored to 0.1 s, deducted from the bank, win or lose', () => {
  const g = make(4);
  const t0 = toAuction(g, g.ids);
  g.to(t0 + 99);
  g.ok('s0', 'release'); // 0.099 s -> 0.0
  g.to(t0 + 100);
  g.ok('s1', 'release'); // 0.100 s -> 0.1
  g.to(t0 + 12_389);
  g.ok('s2', 'release'); // 12.389 -> 12.3; s3 alone
  g.to(t0 + 12_400);
  assert.equal(g.bank('s0'), 6000);
  assert.equal(g.bank('s1'), 5999);
  assert.equal(g.bank('s2'), 6000 - 123);
  assert.equal(g.bank('s3'), 6000 - 123);
  assert.equal(g.tokens('s3'), 1);
});

test('spec Auction: banks drain only while a bidder holds during the auction (not in Ready or the countdown)', () => {
  const g = make(3);
  g.ok('s0', 'press');
  g.clock.advance(14_000);
  g.ok('s1', 'press');
  g.ok('s2', 'press'); // Ready ends early
  g.clock.advance(COUNTDOWN_MS);
  const t0 = g.dbg().auctionAt;
  g.to(t0 + 1000);
  g.ok('s0', 'release');
  g.ok('s1', 'release');
  g.to(t0 + 1100);
  assert.equal(g.bank('s0'), 5990);
  assert.equal(g.bank('s2'), 5990);
});

test('spec Auction: a bank reaching 0.0 lets go at that instant', () => {
  const g = make(3);
  // Round 1: s0 wins at 599.0 s (bank 10 = 1.0 s left), s1 pays 599.0 s.
  let t0 = toAuction(g, ['s0', 's1']);
  g.to(t0 + 599_050);
  g.ok('s1', 'release');
  g.to(t0 + 599_100);
  assert.equal(g.bank('s0'), 10);
  toNext(g);
  t0 = toAuction(g, ['s0', 's2']);
  g.to(t0 + 999);
  assert.equal(g.dbg().players.s0.state, 'holding');
  const before = g.changes();
  g.to(t0 + 1000);
  const p = g.dbg().players.s0;
  assert.equal(p.state, 'released');
  assert.equal(p.releaseAt, t0 + 1000);
  assert.equal(p.bank, 0);
  assert.ok(g.changes() > before, 'onChange from the timer');
  assert.deepEqual(g.m.view('s0').you, { state: 'released', releasedIn: 'auction' });
  // s2 is now alone: wins with the clock at that moment, 1.0 s.
  g.to(t0 + 1100);
  assert.deepEqual(g.m.view(null).announcement, { round: 2, winnerId: 's2', time: 10 });
});

test('approved: a bidder with 0.0 left lets go the instant the auction starts (bid 0.0)', () => {
  const g = make(3);
  let t0 = toAuction(g, ['s0', 's1']);
  g.to(t0 + 600_000); // both run out together: tie
  g.to(t0 + 600_100);
  assert.equal(g.bank('s0'), 0);
  toNext(g);
  t0 = toAuction(g, ['s0', 's1', 's2']);
  const d = g.dbg().players;
  assert.equal(d.s0.state, 'released');
  assert.equal(d.s0.releaseAt, t0);
  assert.equal(d.s1.state, 'released');
  assert.equal(d.s2.state, 'holding');
  g.to(t0 + 100);
  assert.deepEqual(g.m.view(null).announcement, { round: 2, winnerId: 's2', time: 0 });
  assert.equal(g.bank('s2'), 6000);
});

test('approved: hold time is measured when the server receives press and release (network delay counts)', () => {
  const g = make(3);
  const t0 = toAuction(g, ['s0', 's1', 's2']);
  // The server's own time when act() runs is what counts; nothing in the action can claim a time.
  g.to(t0 + 5555);
  assert.equal(g.m.act('s0', { type: 'release', at: t0 + 10, time: 1 }).ok, true);
  assert.equal(g.dbg().players.s0.releaseAt, t0 + 5555);
  assert.equal(g.bank('s0'), 6000 - 55);
});

// ================================================================================================
// ROUND FLOW 4: ROUND END
// ================================================================================================

test('spec Round end: the moment only one bidder holds, they win; bid = round clock then, floored', () => {
  const g = make(4);
  const t0 = toAuction(g, g.ids);
  g.to(t0 + 2000);
  g.ok('s0', 'release');
  g.to(t0 + 7777);
  g.ok('s1', 'release');
  assert.equal(g.phase(), 'auction');
  g.to(t0 + 31_234);
  g.ok('s2', 'release'); // s3 now alone at 31.2
  g.to(t0 + 31_300);
  const v = g.m.view('s3');
  assert.equal(v.phase, 'result');
  assert.deepEqual(v.announcement, { round: 1, winnerId: 's3', time: 312 });
  assert.equal(v.you.state, 'won');
  assert.equal(g.bank('s3'), 6000 - 312, 'winner pays only the clock at that moment');
  // The winner keeps holding a while: nothing more is deducted.
  g.clock.advance(4000);
  g.ok('s3', 'release');
  assert.equal(g.bank('s3'), 6000 - 312);
});

test('approved: releases in the same 0.1 s tick are simultaneous (tick boundaries from T0)', () => {
  // 12.300 and 12.399 are the same tenth; 12.400 is the next one.
  const g = make(3);
  let t0 = toAuction(g, ['s0', 's1', 's2']);
  g.to(t0 + 12_300);
  g.ok('s0', 'release');
  g.to(t0 + 12_350);
  g.ok('s1', 'release');
  g.to(t0 + 12_399);
  g.ok('s2', 'release');
  g.to(t0 + 12_400);
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: null, time: null });
  for (const id of g.ids) assert.equal(g.bank(id), 6000 - 123);
  toNext(g);
  t0 = toAuction(g, ['s0', 's1']);
  g.to(t0 + 12_399);
  g.ok('s0', 'release');
  g.to(t0 + 12_400);
  assert.equal(g.phase(), 'result', 'the decision for tenth 123 runs at 12.4');
  g.ok('s1', 'release');
  assert.deepEqual(g.m.view(null).announcement, { round: 2, winnerId: 's1', time: 123 });
});

// ================================================================================================
// OUTCOMES AND EDGE CASES
// ================================================================================================

test('spec: exactly one bidder after the countdown wins at once with 0.0 s', () => {
  const g = make(4);
  g.ok('s2', 'press');
  g.ok('s3', 'press');
  g.to(g.m.view(null).hud.deadline);
  g.ok('s3', 'release'); // opts out in the countdown: s2 is the only bidder
  const end = g.m.view(null).hud.deadline;
  g.to(end);
  const v = g.m.view('s2');
  assert.equal(v.phase, 'result', 'no auction phase at all');
  assert.deepEqual(v.announcement, { round: 1, winnerId: 's2', time: 0 });
  assert.equal(v.hud.deadline, end + PAUSE_MS);
  assert.equal(g.tokens('s2'), 1);
  assert.equal(g.bank('s2'), 6000);
});

test('spec: no bidders, no token', () => {
  const g = make(3);
  g.to(g.m.view(null).hud.deadline);
  g.to(g.m.view(null).hud.deadline);
  assert.equal(g.phase(), 'result');
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: null, time: null });
  for (const id of g.ids) assert.equal(g.tokens(id), 0);
});

test('spec: the last two bidders letting go in the same tick tie: no token, both pay', () => {
  const g = make(4);
  const t0 = toAuction(g, g.ids);
  g.to(t0 + 1500);
  g.ok('s0', 'release');
  g.ok('s1', 'release');
  g.to(t0 + 6610);
  g.ok('s2', 'release');
  g.to(t0 + 6690);
  g.ok('s3', 'release');
  g.to(t0 + 6700);
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: null, time: null });
  assert.deepEqual(
    g.ids.map((id) => g.bank(id)),
    [5985, 5985, 5934, 5934],
  );
  assert.deepEqual(
    g.ids.map((id) => g.tokens(id)),
    [0, 0, 0, 0],
  );
});

test('spec: the winner gets exactly 1 victory token per round won', () => {
  const g = make(3);
  for (let r = 0; r < 4; r++) {
    const t0 = toAuction(g, ['s0', 's1']);
    g.to(t0 + 200);
    g.ok('s1', 'release');
    g.to(t0 + 300);
    toNext(g);
  }
  assert.equal(g.tokens('s0'), 4);
  assert.equal(g.tokens('s1'), 0);
  assert.deepEqual(
    g.m.view('s2').players.map((p) => p.tokens),
    [4, 0, 0],
  );
});

test('spec: the announcement is the winner and winning time only, or no winner', () => {
  const g = make(4);
  const t0 = toAuction(g, g.ids);
  g.to(t0 + 1000);
  g.ok('s0', 'release');
  g.to(t0 + 2000);
  g.ok('s1', 'release');
  g.to(t0 + 3000);
  g.ok('s2', 'release');
  g.to(t0 + 3100);
  for (const id of [null, ...g.ids]) assert.deepEqual(g.m.view(id).announcement, { round: 1, winnerId: 's3', time: 30 });
});

test('spec: a 5 s pause between rounds', () => {
  const g = make(3);
  g.ok('s0', 'press');
  g.to(g.m.view(null).hud.deadline);
  g.to(g.m.view(null).hud.deadline);
  const resultAt = g.clock.now();
  assert.equal(g.phase(), 'result');
  assert.equal(g.m.view(null).nextAt, resultAt + PAUSE_MS);
  g.clock.advance(PAUSE_MS - 1);
  assert.equal(g.phase(), 'result');
  g.clock.advance(1);
  assert.equal(g.phase(), 'ready');
  assert.equal(g.m.view(null).round, 2);
  assert.equal(g.m.view(null).hud.deadline, resultAt + PAUSE_MS + READY_MS);
});

// ================================================================================================
// END OF GAME
// ================================================================================================

test('spec End: every remaining bank is revealed; rank by tokens, then time left, then shared place', () => {
  const g = make(5);
  // Round 1: s0 and s1 bid; s1 lets go at 3.05 -> s0 wins at 3.0 (both pay 3.0).
  let t0 = toAuction(g, ['s0', 's1']);
  g.to(t0 + 3050);
  g.ok('s1', 'release');
  g.to(t0 + 3100);
  toNext(g);
  // Round 2: s2 alone: wins at 0.0.
  g.ok('s2', 'press');
  g.to(g.m.view(null).hud.deadline);
  g.to(g.m.view(null).hud.deadline);
  toNext(g);
  // Round 3: s3 and s4 tie at 1.0 (no token, both pay 1.0).
  t0 = toAuction(g, ['s3', 's4']);
  g.to(t0 + 1000);
  g.ok('s3', 'release');
  g.ok('s4', 'release');
  g.to(t0 + 1100);
  while (!g.m.over) g.clock.advance(1000);
  const res = g.m.results();
  assert.deepEqual(
    res.rows.map((r) => [r.id, r.place, r.tokens, r.timeLeft]),
    [
      ['s2', 1, 1, '600.0 s'],
      ['s0', 2, 1, '597.0 s'],
      ['s3', 3, 0, '599.0 s'],
      ['s4', 3, 0, '599.0 s'],
      ['s1', 5, 0, '597.0 s'],
    ],
  );
});

test('spec End: ranking checks tokens first, time second (more time never beats more tokens)', () => {
  const g = make(3);
  // s0 wins once but spends 500 s doing it; s1 and s2 spend nothing.
  const t0 = toAuction(g, ['s0', 's1']);
  g.to(t0 + 500_010);
  g.ok('s1', 'release');
  g.to(t0 + 500_100);
  while (!g.m.over) g.clock.advance(5000);
  const rows = g.m.results().rows;
  assert.deepEqual(
    rows.map((r) => [r.id, r.place, r.timeLeft]),
    [
      ['s0', 1, '100.0 s'],
      ['s2', 2, '600.0 s'],
      ['s1', 3, '100.0 s'],
    ],
  );
});

test('global: results columns, places 1-based, and the results never appear in a view', () => {
  const g = make(3);
  while (!g.m.over) g.clock.advance(5000);
  const res = g.m.results();
  assert.deepEqual(
    res.columns.map((c) => c.key),
    ['tokens', 'timeLeft'],
  );
  assert.deepEqual(
    res.rows.map((r) => r.place),
    [1, 1, 1],
  );
  assert.equal(fmtTenths(5), '0.5 s');
  assert.equal(fmtTenths(0), '0.0 s');
  assert.equal(fmtTenths(6000), '600.0 s');
  assert.equal(fmtTenths(1234), '123.4 s');
});

// ================================================================================================
// DISCONNECTS (presence)
// ================================================================================================

test('approved: disconnecting ("gone") lets go immediately, not after 30 s', () => {
  const g = make(4);
  const t0 = toAuction(g, g.ids);
  g.to(t0 + 4444);
  g.m.presence('s0', 'gone');
  const p = g.dbg().players.s0;
  assert.equal(p.state, 'released');
  assert.equal(p.releaseAt, t0 + 4444);
  assert.equal(p.bank, 6000 - 44);
  // Coming back mid-auction doesn't put them back in.
  g.m.presence('s0', 'here');
  assert.equal(g.dbg().players.s0.state, 'released');
  assert.equal(g.m.act('s0', { type: 'press' }).ok, false);
});

test('presence away: a leaver lets go at once and every later Ready goes on without them', () => {
  const g = make(3);
  g.ok('s0', 'press');
  g.m.presence('s0', 'away');
  assert.deepEqual(g.m.view('s0').you, { state: 'released', releasedIn: 'ready' });
  assert.equal(g.m.view('s0').hud.yourTurn, false);
  g.ok('s1', 'press');
  g.ok('s2', 'press');
  assert.equal(g.phase(), 'countdown', 'Ready ended without waiting for the away player');
  g.clock.advance(COUNTDOWN_MS);
  const t0 = g.dbg().auctionAt;
  g.to(t0 + 100);
  g.ok('s1', 'release');
  g.to(t0 + 200);
  toNext(g);
  assert.equal(g.m.view('s0').hud.yourTurn, false);
  g.ok('s1', 'press');
  g.ok('s2', 'press');
  assert.equal(g.phase(), 'countdown');
  assert.equal(g.m.view('s0').you.state, 'out');
});

test('presence gone during Ready while not holding: they can still press if they come back in time', () => {
  const g = make(3);
  g.m.presence('s0', 'gone');
  g.ok('s1', 'press');
  g.clock.advance(5000);
  assert.equal(g.phase(), 'ready');
  g.m.presence('s0', 'here');
  assert.equal(g.m.view('s0').hud.yourTurn, true);
  g.ok('s0', 'press');
  g.ok('s2', 'press');
  assert.equal(g.phase(), 'countdown');
  assert.equal(g.dbg().players.s0.state, 'holding');
});

test('presence: the countdown and the auction never wait for anyone; everybody away still reaches the end', () => {
  const g = make(6);
  for (const id of g.ids) g.ok(id, 'press');
  for (const id of g.ids) g.m.presence(id, 'away');
  assert.equal(g.phase(), 'countdown');
  const start = g.clock.now();
  let steps = 0;
  while (!g.m.over && steps++ < 10_000) g.clock.advance(500);
  assert.ok(g.m.over);
  assert.ok(g.clock.now() - start <= COUNTDOWN_MS + PAUSE_MS + 18 * (READY_MS + COUNTDOWN_MS + PAUSE_MS) + 500);
  assert.equal(g.clock.pending, 0);
});

// ================================================================================================
// HIDDEN INFORMATION: views must not change with anything another player does in secret
// ================================================================================================

const viewsOf = (g) => [null, ...g.ids].map((id) => JSON.stringify(g.m.view(id)));

function assertSameViews(a, b, where, except = []) {
  const va = viewsOf(a);
  const vb = viewsOf(b);
  for (let i = 0; i < va.length; i++) {
    const id = i === 0 ? null : a.ids[i - 1];
    if (except.includes(id)) continue;
    assert.equal(va[i], vb[i], `${where}: view(${id}) differs`);
  }
}

test('hidden: in Ready, nobody (watcher, other players) can tell who has pressed', () => {
  const a = make(4);
  const b = make(4);
  b.ok('s1', 'press');
  b.ok('s2', 'press');
  assertSameViews(a, b, 'ready', ['s1', 's2']);
  a.clock.advance(7000);
  b.clock.advance(7000);
  assertSameViews(a, b, 'ready later', ['s1', 's2']);
});

test('hidden: in the countdown, opting out is invisible to everyone else', () => {
  const a = make(4);
  const b = make(4);
  for (const g of [a, b]) for (const id of g.ids) g.ok(id, 'press');
  a.clock.advance(1000);
  b.clock.advance(1000);
  b.ok('s1', 'release');
  b.ok('s2', 'release');
  assertSameViews(a, b, 'countdown', ['s1', 's2']);
  a.clock.advance(COUNTDOWN_MS - 1000);
  b.clock.advance(COUNTDOWN_MS - 1000);
  assertSameViews(a, b, 'auction start', ['s1', 's2']);
});

test('hidden: during the auction, releases and bank run-outs are invisible to everyone else', () => {
  const a = make(5);
  const b = make(5);
  const ta = toAuction(a, a.ids);
  const tb = toAuction(b, b.ids);
  assert.equal(ta, tb);
  // b: s1 and s2 let go; a: nobody does. s0, s3, s4 can't tell (the round goes on in both).
  b.to(tb + 1234);
  b.ok('s1', 'release');
  b.to(tb + 2345);
  b.ok('s2', 'release');
  a.to(ta + 3000);
  b.to(tb + 3000);
  assertSameViews(a, b, 'auction', ['s1', 's2']);
  // The releasing players' own views say only "released".
  assert.deepEqual(b.m.view('s1').you, { state: 'released', releasedIn: 'auction' });
});

test('hidden: banks (even your own) never show: different spending, identical views', () => {
  // Round 1 in both: s0, s1, s2 bid. a: s1 lets go at 1.0 s; b: s1 lets go at 40.0 s. In both s2
  // lets go at 50.05 s and s0 wins at 50.0 s, so only s1's (hidden) bank differs.
  const a = make(3);
  const b = make(3);
  const ta = toAuction(a, a.ids);
  const tb = toAuction(b, b.ids);
  a.to(ta + 1000);
  a.ok('s1', 'release');
  b.to(tb + 40_000);
  b.ok('s1', 'release');
  a.to(ta + 50_050);
  b.to(tb + 50_050);
  a.ok('s2', 'release');
  b.ok('s2', 'release');
  a.to(ta + 50_100);
  b.to(tb + 50_100);
  assert.notEqual(a.bank('s1'), b.bank('s1'));
  assertSameViews(a, b, 'result');
  for (const g of [a, b]) toNext(g);
  assertSameViews(a, b, 'next ready');
  for (const g of [a, b]) g.ok('s1', 'press');
  assertSameViews(a, b, 'next ready, s1 holding');
  // Over: only the results differ.
  for (const g of [a, b]) while (!g.m.over) g.clock.advance(5000);
  assertSameViews(a, b, 'over');
  assert.notDeepEqual(a.m.results().rows, b.m.results().rows);
});

test('hidden: a bank running out looks exactly like letting go by hand', () => {
  const run = (byHand) => {
    const g = make(3);
    let t0 = toAuction(g, ['s0', 's1']);
    g.to(t0 + 595_050);
    g.ok('s1', 'release');
    g.to(t0 + 595_100); // s0 wins, 5.0 s left
    toNext(g);
    t0 = toAuction(g, g.ids);
    if (byHand) {
      g.to(t0 + 5000);
      g.ok('s0', 'release');
    } else g.to(t0 + 5000); // runs out at 5.0
    g.to(t0 + 5050);
    return g;
  };
  const a = run(true);
  const b = run(false);
  assertSameViews(a, b, 'auction');
});

test('hidden: no view ever has a bank, a bid, a release time or a holder count', () => {
  const g = make(4);
  const scan = () => {
    for (const id of [null, ...g.ids]) {
      const v = g.m.view(id);
      const keys = [];
      const walk = (o) => {
        if (o && typeof o === 'object') for (const [k, x] of Object.entries(o)) keys.push(k), walk(x);
      };
      walk(v);
      for (const k of keys) assert.doesNotMatch(k, /^(bank|bids?|bidders?|holders?|holding|releaseAt|count|spent|log|timeLeft|left)$/i, `view(${id}) has ${k}`);
      if (id === null) assert.equal(v.you, null);
      else assert.deepEqual(Object.keys(v.you).sort(), ['releasedIn', 'state']);
    }
  };
  scan();
  const t0 = toAuction(g, g.ids);
  scan();
  g.to(t0 + 777);
  g.ok('s0', 'release');
  scan();
  g.to(t0 + 900);
  g.ok('s1', 'release');
  g.ok('s2', 'release');
  scan();
  g.to(t0 + 1000);
  scan();
  toNext(g);
  scan();
});

test('hidden: Your turn is only Ready, only for a connected player who has not pressed', () => {
  const g = make(3);
  assert.deepEqual(
    [null, ...g.ids].map((id) => g.m.view(id).hud.yourTurn),
    [false, true, true, true],
  );
  g.ok('s0', 'press');
  g.m.presence('s1', 'gone');
  assert.deepEqual(
    [null, ...g.ids].map((id) => g.m.view(id).hud.yourTurn),
    [false, false, false, true],
  );
  for (const id of [null, ...g.ids]) {
    assert.equal(g.m.view(id).hud.actor, null);
    assert.equal(g.m.view(id).hud.waiting, null);
  }
});

// ================================================================================================
// TIMERS
// ================================================================================================

test('timers: every deadline is an absolute server time; the auction has none', () => {
  const g = make(3);
  const t = g.clock.now();
  assert.equal(g.m.view('s0').hud.deadline, t + READY_MS);
  assert.equal(g.m.view('s0').readyEndsAt, t + READY_MS);
  g.ok('s0', 'press');
  g.ok('s1', 'press');
  g.clock.advance(READY_MS);
  assert.equal(g.m.view('s0').hud.deadline, t + READY_MS + COUNTDOWN_MS);
  g.clock.advance(COUNTDOWN_MS);
  assert.equal(g.m.view('s0').hud.deadline, null);
  assert.equal(g.m.view('s0').auctionAt, t + READY_MS + COUNTDOWN_MS);
});

test('timers: at most one timer is ever pending, and dispose clears it', () => {
  const g = make(4);
  const rng = mulberry32(7);
  for (let i = 0; i < 2000; i++) {
    const id = g.ids[randInt(rng, 4)];
    const r = rng();
    if (r < 0.3) g.m.act(id, { type: 'press' });
    else if (r < 0.55) g.m.act(id, { type: 'release' });
    else if (r < 0.6) g.m.presence(id, ['here', 'gone', 'away'][randInt(rng, 3)]);
    else g.clock.advance(randInt(rng, 2500));
    assert.ok(g.clock.pending <= 1, `pending ${g.clock.pending}`);
  }
  g.m.dispose();
  assert.equal(g.clock.pending, 0);
  const snap = JSON.stringify(g.m._debug());
  const ch = g.changes();
  g.clock.advance(120_000);
  assert.equal(JSON.stringify(g.m._debug()), snap, 'nothing runs after dispose');
  assert.equal(g.changes(), ch);
});

test('timers: a clock whose timers fire late gives exactly the same match as an exact one', () => {
  // The same script of acts at the same server times, against an exact clock and a clock whose
  // every timer fires late (up to 0.4 s, 7 s, 30 s). Every act result, every view right after an act, the round
  // log and the results must be identical.
  for (const [seed, maxLate] of [[1, 400], [2, 400], [3, 400], [4, 7000], [5, 7000], [6, 30_000]]) {
    const rng = mulberry32(seed);
    const n = 3 + randInt(rng, 6);
    const script = [];
    let t = 0;
    for (let i = 0; i < 1500; i++) {
      t += randInt(rng, 4) === 0 ? randInt(rng, 3000) : randInt(rng, 150);
      const r = rng();
      const seat = `s${randInt(rng, n)}`;
      if (r < 0.45) script.push({ t, seat, kind: 'act', type: 'press' });
      else if (r < 0.9) script.push({ t, seat, kind: 'act', type: 'release' });
      else script.push({ t, seat, kind: 'presence', state: ['here', 'here', 'gone', 'away'][randInt(rng, 4)] });
    }
    const late = new FakeClock();
    const base = late.setTimeout;
    const lr = mulberry32(seed * 31);
    late.setTimeout = (fn, ms) => base(fn, ms + randInt(lr, maxLate + 1));
    const A = make(n);
    const B = make(n, late);
    const start = A.clock.now();
    assert.equal(start, B.clock.now());
    for (const s of script) {
      for (const g of [A, B]) {
        g.to(start + s.t);
        const res = s.kind === 'act' ? g.m.act(s.seat, { type: s.type }) : (g.m.presence(s.seat, s.state), null);
        g.last = JSON.stringify([res, g.m.view(s.seat), g.m.view(null)]);
      }
      assert.equal(A.last, B.last, `seed ${seed} at +${s.t}`);
    }
    for (const g of [A, B]) {
      for (const id of g.ids) g.m.presence(id, 'away');
      g.to(start + t + 19 * 30_000);
      assert.ok(g.m.over);
    }
    assert.deepEqual(A.dbg().log, B.dbg().log, `seed ${seed}: round log`);
    assert.deepEqual(A.m.results(), B.m.results(), `seed ${seed}: results`);
  }
});

// ================================================================================================
// FUZZ: garbage and random play never throw, and every invariant holds
// ================================================================================================

const GARBAGE = [
  null,
  undefined,
  0,
  1,
  'press',
  'release',
  true,
  [],
  ['press'],
  {},
  { type: null },
  { type: 7 },
  { type: 'PRESS' },
  { type: 'bid', amount: 99 },
  { type: 'press ' },
  { type: ['press'] },
  { type: { toString: () => 'press' } },
  { type: '__proto__' },
  { type: 'constructor' },
  { type: 'toString' },
];

function checkInvariants(g, where) {
  const d = g.dbg();
  const now = g.clock.now();
  const spent = Object.fromEntries(g.ids.map((id) => [id, 0]));
  const wins = Object.fromEntries(g.ids.map((id) => [id, 0]));
  for (const r of d.log) {
    for (const b of r.bidders) spent[b.id] += b.bid;
    const bids = r.bidders.map((b) => b.bid).sort((x, y) => y - x);
    if (r.winnerId) {
      wins[r.winnerId]++;
      const w = r.bidders.find((b) => b.id === r.winnerId);
      assert.ok(w, `${where}: round ${r.round} winner was a bidder`);
      assert.equal(r.time, w.bid, `${where}: round ${r.round} time is the winner's bid`);
      const others = r.bidders.filter((b) => b.id !== r.winnerId).map((b) => b.bid);
      assert.equal(w.bid, others.length ? Math.max(...others) : 0, `${where}: round ${r.round}: winner pays the last other release`);
    } else {
      assert.notEqual(r.bidders.length, 1, `${where}: a lone bidder always wins`);
      if (r.bidders.length >= 2) assert.equal(bids[0], bids[1], `${where}: round ${r.round}: a tie means the last two let go in one tenth`);
      assert.equal(r.time, null);
    }
  }
  let holding = 0;
  let won = 0;
  for (const id of g.ids) {
    const p = d.players[id];
    if (d.phase === 'auction' && p.bidder && p.state === 'released') spent[id] += p.bid;
    assert.ok(Number.isInteger(p.bank) && p.bank >= 0 && p.bank <= START_BANK, `${where}: bank ${p.bank}`);
    assert.equal(START_BANK - p.bank, spent[id], `${where}: ${id} spent`);
    assert.equal(p.tokens, wins[id], `${where}: ${id} tokens`);
    if (p.state === 'holding') holding++;
    if (p.state === 'won') won++;
    if (d.phase === 'auction' && p.state === 'holding') assert.ok(p.bidder);
  }
  assert.ok(won <= 1);
  if (won) assert.ok(d.phase === 'result' || d.phase === 'over', `${where}: won outside a result`);
  if (d.phase === 'auction' && d.decideAt === null) assert.ok(holding >= 2, `${where}: an auction with ${holding} holders and no decision pending`);
  if (d.phase === 'result' || d.phase === 'over') assert.equal(holding, 0, `${where}: nobody holds after a round`);
  assert.ok(g.clock.pending <= 1);
  // Views: same public part for everyone, a known phase, a future deadline.
  let pub = null;
  for (const id of [null, ...g.ids]) {
    const v = g.m.view(id);
    assert.ok(Object.hasOwn(rules.phaseToTab, v.hud.phase), `${where}: phase ${v.hud.phase} has a tab`);
    assert.ok(v.hud.deadline === null || v.hud.deadline > now, `${where}: deadline in the past`);
    assert.ok(v.round >= 1 && v.round <= ROUNDS);
    const { you, hud, ...rest } = v;
    const { yourTurn, ...h } = hud;
    const p = JSON.stringify({ rest, h });
    if (pub === null) pub = p;
    assert.equal(p, pub, `${where}: view(${id}) public part differs`);
    assert.doesNotMatch(JSON.stringify(v), /"(bank|bid|releaseAt|bidder|holders?)"/);
  }
}

test('fuzz: thousands of random and garbage steps never throw and keep every invariant', () => {
  for (const seed of [11, 22, 33, 44, 55, 66, 77, 88]) {
    const rng = mulberry32(seed);
    const n = 3 + randInt(rng, 6);
    const g = make(n);
    for (let step = 0; step < 2500; step++) {
      const r = rng();
      const id = randInt(rng, 10) === 0 ? ['zz', null, undefined, 's99', ''][randInt(rng, 5)] : g.ids[randInt(rng, n)];
      let res;
      if (r < 0.25) res = g.m.act(id, { type: 'press' });
      else if (r < 0.5) res = g.m.act(id, { type: 'release' });
      else if (r < 0.58) res = g.m.act(id, GARBAGE[randInt(rng, GARBAGE.length)]);
      else if (r < 0.64) g.m.presence(id, ['here', 'gone', 'away', 'here'][randInt(rng, 4)]);
      else {
        const k = randInt(rng, 5);
        const d = g.m.view(null).hud.deadline;
        if (k === 0 && d) g.to(d);
        else if (k === 1) g.clock.advance(TICK_MS * randInt(rng, 30));
        else if (k === 2) g.clock.advance(randInt(rng, 100));
        else g.clock.advance(randInt(rng, 4000));
      }
      if (res !== undefined) {
        assert.equal(typeof res.ok, 'boolean', `seed ${seed} step ${step}`);
        if (!res.ok) assert.ok(typeof res.error === 'string' && res.error.length > 3 && res.error.length < 80 && /[.!]$/.test(res.error), res.error);
      }
      checkInvariants(g, `seed ${seed} step ${step}`);
    }
    // Everyone goes away: the Main Match always reaches its end.
    for (const id of g.ids) g.m.presence(id, 'away');
    let guard = 0;
    while (!g.m.over && guard++ < 1000) {
      g.clock.advance(1000);
      checkInvariants(g, `seed ${seed} away`);
    }
    assert.ok(g.m.over, `seed ${seed}: over`);
    assert.equal(g.clock.pending, 0);
    // Ranking: tokens desc, then bank desc; equal on both = shared place.
    const res = g.m.results();
    const d = g.dbg();
    assert.equal(res.rows.length, n);
    for (let i = 0; i < res.rows.length; i++) {
      const row = res.rows[i];
      const p = d.players[row.id];
      assert.equal(row.tokens, p.tokens);
      assert.equal(row.timeLeft, fmtTenths(p.bank));
      const better = res.rows.filter((x) => x.tokens > row.tokens || (x.tokens === row.tokens && d.players[x.id].bank > p.bank)).length;
      assert.equal(row.place, better + 1, `seed ${seed}: place of ${row.id}`);
      if (i) {
        const prev = d.players[res.rows[i - 1].id];
        assert.ok(prev.tokens > p.tokens || (prev.tokens === p.tokens && prev.bank >= p.bank), 'rank order');
      }
    }
    assert.equal(g.m.act(g.ids[0], { type: 'press' }).ok, false);
    g.m.dispose();
    assert.equal(g.clock.pending, 0);
  }
});

test('fuzz: auction-heavy matches (long holds, clustered releases, banks running dry) keep every invariant', () => {
  let ties = 0;
  let dry = 0;
  for (const seed of [101, 202, 303, 404, 505, 606]) {
    const rng = mulberry32(seed);
    const n = 3 + randInt(rng, 6);
    const g = make(n);
    while (!g.m.over) {
      assert.equal(g.phase(), 'ready');
      const holders = g.ids.filter(() => rng() < 0.85);
      for (const id of holders) g.m.act(id, { type: 'press' });
      if (g.phase() === 'ready') g.to(g.m.view(null).hud.deadline);
      for (const id of holders) if (rng() < 0.1) g.m.act(id, { type: 'release' }); // opt out
      g.to(g.m.view(null).hud.deadline);
      checkInvariants(g, `seed ${seed} round ${g.m.view(null).round} start`);
      if (g.phase() === 'auction') {
        const t0 = g.dbg().auctionAt;
        // Release times: a few clustered tenths, up to 120 s, sometimes several in one tenth.
        const base = randInt(rng, 1200);
        const plan = holders
          .map((id) => ({ id, at: t0 + (base + randInt(rng, 3)) * 100 + randInt(rng, 100) }))
          .sort((x, y) => x.at - y.at);
        for (const { id, at } of plan) {
          // Step up to the release time, stopping if the round ends on its own first.
          while (g.phase() === 'auction' && g.clock.now() < at) g.clock.advance(Math.min(TICK_MS, at - g.clock.now()));
          if (g.phase() !== 'auction') break;
          g.m.act(id, { type: rng() < 0.15 ? 'press' : 'release' });
          checkInvariants(g, `seed ${seed} mid-auction`);
        }
        let guard = 0;
        while (g.phase() === 'auction' && guard++ < 10_000) g.clock.advance(TICK_MS);
      }
      const last = g.dbg().log.at(-1);
      if (last.bidders.length >= 2 && !last.winnerId) ties++;
      checkInvariants(g, `seed ${seed} result`);
      g.to(g.m.view(null).hud.deadline);
    }
    dry += g.ids.filter((id) => g.bank(id) === 0).length;
    checkInvariants(g, `seed ${seed} over`);
  }
  assert.ok(ties >= 5, `ties exercised: ${ties}`);
  assert.ok(dry >= 3, `empty banks exercised: ${dry}`);
});

test('act: a repeated press from someone already holding is harmless in every phase', () => {
  const g = make(3);
  g.ok('s0', 'press');
  g.ok('s1', 'press');
  g.ok('s0', 'press');
  g.to(g.m.view(null).hud.deadline);
  assert.equal(g.phase(), 'countdown');
  g.ok('s0', 'press');
  g.to(g.m.view(null).hud.deadline);
  assert.equal(g.phase(), 'auction');
  const t0 = g.dbg().auctionAt;
  g.to(t0 + 500);
  g.ok('s1', 'press');
  assert.equal(g.dbg().players.s1.state, 'holding');
  g.ok('s1', 'release');
  g.to(t0 + 600);
  assert.deepEqual(g.m.view(null).announcement, { round: 1, winnerId: 's0', time: 5 });
  // The sitter-out still gets the reason.
  assert.match(g.m.act('s2', { type: 'press' }).error, /next round/);
});
