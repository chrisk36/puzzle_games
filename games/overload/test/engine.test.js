// Overload engine: every rule, timer, default and view check, driven with a fake clock.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32 } from '../../../lib/random.js';
import { createMatch, timersFromEnv, standingsOf, FINAL_MS } from '../engine.js';
import rules from '../rules.js';

const CHOOSE = 150_000;
const REVEAL = 10_000;
const STUDY = 90_000;
const TURN = 30_000;
const SHORT_TURN = 5_000;

/** An rng that returns `values` first, then a seeded stream. */
function scripted(values, seed = 7) {
  const rest = mulberry32(seed);
  let i = 0;
  return () => (i < values.length ? values[i++] : rest());
}
/** rng value that makes randInt(rng, n) return k. */
const pick = (k, n) => (k + 0.5) / n;

function setup(n = 3, { priority = 0, seed = 1, rng, env = {}, timers = {} } = {}) {
  const clock = new FakeClock();
  const seats = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `P${i}` }));
  let changes = 0;
  const m = createMatch(
    { seats, settings: {}, clock, rng: rng || scripted([pick(priority, n)], seed), onChange: () => changes++ },
    { env, timers },
  );
  return { m, clock, seats, ids: seats.map((s) => s.id), changes: () => changes };
}

const ok = (res) => assert.deepEqual(res, { ok: true });
const v = (t, id = null) => t.m.view(id);
const P = (view, id) => view.players.find((p) => p.id === id);
const lastLog = (t) => v(t).log.at(-1).t;
const logs = (t) => v(t).log.map((l) => l.t);

function lockAll(t, plays) {
  for (const [id, [token, card]] of Object.entries(plays)) ok(t.m.act(id, { type: 'play', token, card }));
}
function toTurns(t) {
  assert.equal(v(t).phase, 'reveal');
  t.clock.advance(REVEAL);
  assert.equal(v(t).phase, 'study');
  t.clock.advance(STUDY);
  assert.equal(v(t).phase, 'resolve');
}
/** Lock in `plays`, run reveal and study, then drop in turn order (or let listed turns time out). */
function playRound(t, plays, { drop = {}, timeout = [] } = {}) {
  lockAll(t, plays);
  toTurns(t);
  while (v(t).phase === 'resolve') {
    const cur = v(t).current;
    if (timeout.includes(cur)) t.clock.advance(v(t).deadline - t.clock.now());
    else ok(t.m.act(cur, { type: 'place', v: drop[cur] || plays[cur][0] }));
  }
}

describe('timers', () => {
  test('timersFromEnv reads the same variables and defaults as before', () => {
    assert.deepEqual(timersFromEnv({}), {
      CHOOSE_MS: 150_000,
      REVEAL_MS: 10_000,
      STUDY_MS: 90_000,
      HURRY_FLOOR_MS: 15_000,
      TURN_MS: 30_000,
      NO_PASS_TURN_MS: 5_000,
    });
    const t = timersFromEnv({ CHOOSE_SECONDS: '60', TURN_SECONDS: '20', STUDY_SECONDS: '0.5', HURRY_FLOOR_SECONDS: '2.5' });
    assert.equal(t.CHOOSE_MS, 60_000);
    assert.equal(t.TURN_MS, 20_000);
    assert.equal(t.STUDY_MS, 500);
    assert.equal(t.HURRY_FLOOR_MS, 2_500);
    assert.equal(t.REVEAL_MS, 10_000);
  });

  test('the match reads its timers from the environment it is given', () => {
    const t = setup(2, { env: { CHOOSE_SECONDS: '42' } });
    assert.equal(v(t).deadline, t.clock.now() + 42_000);
  });

  test('a game with nobody connected still reaches the end on timers (fractional seconds)', () => {
    const t = setup(2, {
      seed: 3,
      env: { CHOOSE_SECONDS: '0.15', REVEAL_SECONDS: '0.05', STUDY_SECONDS: '0.05', TURN_SECONDS: '0.05', NO_PASS_TURN_SECONDS: '0.05' },
    });
    for (const id of t.ids) t.m.presence(id, 'away');
    for (let i = 0; i < 1000 && !t.m.over; i++) t.clock.advance(50);
    assert.equal(t.m.over, true);
    const end = v(t);
    assert.equal(end.phase, 'over');
    assert.equal(end.round, 14);
    assert.equal(end.standings.length, 2);
    assert.equal(t.clock.pending, 0, 'no timers left once it is over');
    assert.ok(t.changes() > 50, 'every timer reports a change');
    assert.equal(t.m.results().rows.length, 2);
  });
});

describe('start', () => {
  test('round 1 starts at once with every seat in seat order, fresh hands and a random priority marker', () => {
    const t = setup(4, { priority: 2 });
    const s = v(t, 's0');
    assert.equal(s.phase, 'choose');
    assert.equal(s.round, 1);
    assert.equal(s.totalRounds, 14);
    assert.deepEqual(
      s.players.map((p) => p.id),
      ['s0', 's1', 's2', 's3'],
    );
    assert.equal(s.priority, 's2');
    assert.deepEqual(P(s, 's0').tokens, { red: 2, blue: 2, green: 2, rainbow: 1 });
    assert.deepEqual(P(s, 's0').cards, [0, 1, 2, 3, 4, 5, 6]);
    for (const p of s.players) {
      assert.equal(p.score, 0);
      assert.equal(p.passes, 1);
    }
    assert.deepEqual(s.scales, { red: [], blue: [], green: [] });
    assert.deepEqual(logs(t), ['The game begins. P2 holds the Priority marker.', 'Round 1']);
    assert.equal(s.deadline, t.clock.now() + CHOOSE);
  });

  test('seats that are not connected at the start still play', () => {
    const t = setup(3);
    t.m.presence('s2', 'gone');
    assert.equal(v(t).players.length, 3);
    assert.equal(P(v(t), 's2').connected, false);
    lockAll(t, { s0: ['red', 1], s1: ['blue', 1] });
    assert.equal(v(t).phase, 'choose', 'still waiting on the disconnected seat');
    t.clock.advance(CHOOSE);
    assert.equal(v(t).phase, 'reveal');
    assert.ok(P(v(t), 's2').play, 'played for by the timeout');
    t.m.presence('s2', 'here');
    assert.equal(P(v(t), 's2').connected, true);
  });
});

describe('choosing', () => {
  test('locking in, changing, and the reveal when everyone is in', () => {
    const t = setup(3);
    ok(t.m.act('s0', { type: 'play', token: 'red', card: 3 }));
    assert.equal(P(v(t), 's0').locked, true);
    ok(t.m.act('s0', { type: 'unplay' }));
    assert.equal(P(v(t), 's0').locked, false);
    assert.equal(P(v(t, 's0'), 's0').play, null);
    ok(t.m.act('s0', { type: 'play', token: 'blue', card: '4' }));
    ok(t.m.act('s0', { type: 'play', token: 'green', card: 5 })); // a second lock in replaces the first
    ok(t.m.act('s1', { type: 'play', token: 'rainbow', card: 0 }));
    assert.equal(v(t).phase, 'choose');
    ok(t.m.act('s2', { type: 'play', token: 'red', card: 6 }));
    const s = v(t, 's0');
    assert.equal(s.phase, 'reveal');
    assert.equal(s.deadline, t.clock.now() + REVEAL);
    assert.deepEqual(P(s, 's0').play, { token: 'green', card: 5 });
    assert.deepEqual(P(s, 's0').tokens, { red: 2, blue: 2, green: 1, rainbow: 1 });
    assert.deepEqual(P(s, 's0').cards, [0, 1, 2, 3, 4, 6]);
    assert.deepEqual(t.m.act('s0', { type: 'unplay' }), { ok: false, error: 'Too late to change.' });
  });

  test('bad input is refused with a sentence and never throws', () => {
    const t = setup(2);
    const no = (id, a, error) => assert.deepEqual(t.m.act(id, a), { ok: false, error });
    no('s0', { type: 'play', token: 'purple', card: 1 }, 'You do not have that token.');
    no('s0', { type: 'play', token: '__proto__', card: 1 }, 'You do not have that token.');
    no('s0', { type: 'play', token: 'toString', card: 1 }, 'You do not have that token.');
    no('s0', { type: 'play', token: 'red', card: 7 }, 'You do not have that card.');
    no('s0', { type: 'play', token: 'red', card: null }, 'You do not have that card.');
    no('s0', { type: 'play', token: 'red', card: '' }, 'You do not have that card.');
    no('s0', { type: 'play', token: 'red', card: true }, 'You do not have that card.');
    no('s0', { type: 'play', token: 'red', card: 1.5 }, 'You do not have that card.');
    no('s0', { type: 'place', v: 'red' }, 'Not your turn.');
    no('s0', { type: 'pass' }, 'Not your turn.');
    no('s0', { type: 'hurry' }, 'Nothing to hurry.');
    no('s0', { type: 'start' }, 'Unknown action.');
    no('s0', { type: 'lobby' }, 'Unknown action.');
    no('s0', {}, 'Unknown action.');
    no('s0', null, 'Unknown action.');
    no('s0', 'play', 'Unknown action.');
    no('nobody', { type: 'play', token: 'red', card: 1 }, "You're watching this Main Match.");
    no(null, { type: 'play', token: 'red', card: 1 }, "You're watching this Main Match.");
    // A used token or card can't be played again.
    lockAll(t, { s0: ['rainbow', 6], s1: ['red', 6] });
    toTurns(t);
    ok(t.m.act('s0', { type: 'place', v: 'blue' }));
    ok(t.m.act('s1', { type: 'place', v: 'green' })); // a red token goes on red whatever the choice
    assert.deepEqual(
      v(t).scales.red.map((w) => w.v),
      [6],
    );
    no('s0', { type: 'play', token: 'rainbow', card: 1 }, 'You do not have that token.');
    no('s0', { type: 'play', token: 'red', card: 6 }, 'You do not have that card.');
  });

  test('out of time: a random token and card from what is left', () => {
    const t = setup(2, { rng: scripted([pick(0, 2), pick(3, 4), pick(2, 7)]) });
    ok(t.m.act('s1', { type: 'play', token: 'red', card: 0 }));
    t.clock.advance(CHOOSE - 1);
    assert.equal(v(t).phase, 'choose');
    t.clock.advance(1);
    const s = v(t, 's0');
    assert.equal(s.phase, 'reveal');
    // tokens with any left: red, blue, green, rainbow -> index 3; cards [0..6] -> index 2
    assert.deepEqual(P(s, 's0').play, { token: 'rainbow', card: 2 });
    assert.ok(logs(t).includes('P0 is out of time: a random token and weight are played.'));
    assert.ok(!logs(t).includes('P1 is out of time: a random token and weight are played.'));
  });
});

describe('hidden information', () => {
  test('hands, choices and the turn queue are only shown to who may see them', () => {
    const t = setup(3);
    ok(t.m.act('s0', { type: 'play', token: 'blue', card: 4 }));
    const mine = v(t, 's0');
    const theirs = v(t, 's1');
    const watcher = v(t, null);
    assert.deepEqual(P(mine, 's0').play, { token: 'blue', card: 4 });
    assert.deepEqual(P(mine, 's0').tokens, { red: 2, blue: 2, green: 2, rainbow: 1 });
    for (const view of [theirs, watcher]) {
      assert.equal(P(view, 's0').play, null, 'a locked choice is secret until the reveal');
      assert.equal(P(view, 's0').locked, true, 'but that you locked in is public');
      assert.equal(P(view, 's0').tokens, null);
      assert.equal(P(view, 's0').cards, null);
      assert.deepEqual(view.queue, []);
      assert.deepEqual(view.done, []);
    }
    for (const p of watcher.players) {
      assert.equal(p.tokens, null);
      assert.equal(p.cards, null);
    }
    assert.equal(watcher.you, null);
    assert.equal(watcher.hud.yourTurn, false);
    assert.ok(!JSON.stringify(theirs).includes('"card":4'), 'nothing in the view gives the card away');

    lockAll(t, { s1: ['red', 2], s2: ['green', 6] });
    const up = v(t, 's1');
    assert.equal(up.phase, 'reveal');
    for (const p of up.players) assert.ok(p.play, 'everything is face-up after the reveal');
    assert.equal(P(up, 's0').tokens, null, 'what is left in hand stays hidden');
    assert.equal(P(up, 's0').cards, null);
    assert.deepEqual(up.queue, ['s2', 's0', 's1']);
  });

  test('a view is a copy: changing it changes nothing', () => {
    const t = setup(2);
    const s = v(t, 's0');
    P(s, 's0').tokens.red = 99;
    P(s, 's0').cards.length = 0;
    s.scales.red.push({ v: 12, by: 's0' });
    assert.deepEqual(P(v(t, 's0'), 's0').tokens, { red: 2, blue: 2, green: 2, rainbow: 1 });
    assert.equal(v(t).scales.red.length, 0);
  });
});

describe('turn order', () => {
  test('rainbows first, then heavier weights, ties clockwise from the priority marker', () => {
    const t = setup(4, { priority: 2 });
    lockAll(t, { s0: ['red', 4], s1: ['rainbow', 2], s2: ['blue', 4], s3: ['green', 6] });
    assert.deepEqual(v(t).queue, ['s1', 's3', 's2', 's0']);
  });

  test('two rainbows: the heavier one first; equal weights wrap round from the marker', () => {
    const t = setup(4, { priority: 3 });
    lockAll(t, { s0: ['rainbow', 3], s1: ['rainbow', 5], s2: ['red', 6], s3: ['blue', 6] });
    assert.deepEqual(v(t).queue, ['s1', 's0', 's3', 's2']);
  });

  test('reveal 10 s, study 90 s, then turns of 30 s each', () => {
    const t = setup(2, { priority: 0 });
    lockAll(t, { s0: ['red', 2], s1: ['blue', 1] });
    t.clock.advance(REVEAL - 1);
    assert.equal(v(t).phase, 'reveal');
    t.clock.advance(1);
    assert.equal(v(t).phase, 'study');
    assert.equal(v(t).deadline, t.clock.now() + STUDY);
    t.clock.advance(STUDY);
    const s = v(t, 's0');
    assert.equal(s.phase, 'resolve');
    assert.equal(s.current, 's0');
    assert.equal(s.deadline, t.clock.now() + TURN);
    assert.deepEqual(s.queue, ['s1']);
  });

  test('passers go after everyone; the first to pass goes last and gets a 5 s turn', () => {
    const t = setup(3, { priority: 0 });
    lockAll(t, { s0: ['red', 6], s1: ['blue', 5], s2: ['green', 4] });
    toTurns(t);
    assert.equal(v(t).current, 's0');
    ok(t.m.act('s0', { type: 'pass' }));
    assert.equal(lastLog(t), 'P0 passes.');
    assert.equal(v(t).current, 's1');
    ok(t.m.act('s1', { type: 'pass' }));
    assert.deepEqual(v(t).passStack, ['s0', 's1']);
    assert.equal(v(t).current, 's2');
    assert.equal(v(t).deadline, t.clock.now() + TURN);
    ok(t.m.act('s2', { type: 'place', v: 'green' }));
    // Most recent passer first.
    assert.equal(v(t).current, 's1');
    assert.equal(v(t).deadline, t.clock.now() + SHORT_TURN);
    assert.equal(P(v(t), 's1').passes, 0);
    assert.deepEqual(t.m.act('s1', { type: 'pass' }), { ok: false, error: 'You already passed this round.' });
    ok(t.m.act('s1', { type: 'place', v: 'blue' }));
    assert.equal(v(t).current, 's0');
    ok(t.m.act('s0', { type: 'place', v: 'red' }));
    assert.equal(v(t).phase, 'choose');
    assert.equal(v(t).round, 2);
    // Round 2: no pass left until the fresh hand, and turns are 5 s.
    lockAll(t, { s0: ['red', 5], s1: ['blue', 1], s2: ['green', 0] });
    toTurns(t);
    assert.equal(v(t).current, 's0');
    assert.equal(v(t).deadline, t.clock.now() + SHORT_TURN);
    assert.deepEqual(t.m.act('s0', { type: 'pass' }), { ok: false, error: 'No pass left until round 8.' });
  });

  test('the priority marker moves to whoever was docked most recently, and only then', () => {
    const t = setup(2, { priority: 1 });
    playRound(t, { s0: ['red', 6], s1: ['red', 5] });
    assert.equal(v(t).priority, 's1');
    playRound(t, { s0: ['red', 2], s1: ['blue', 0] });
    assert.equal(P(v(t), 's0').score, -2);
    assert.equal(v(t).priority, 's0');
    assert.ok(logs(t).includes('P0 was docked most recently and takes the Priority marker.'));
    const before = logs(t).length;
    playRound(t, { s0: ['blue', 1], s1: ['green', 1] });
    assert.equal(v(t).priority, 's0', 'nobody docked this round: it stays');
    assert.ok(!logs(t).slice(before).some((l) => /Priority marker/.test(l)));
    playRound(t, { s0: ['green', 5], s1: ['green', 6] });
    playRound(t, { s0: ['rainbow', 0], s1: ['red', 4] }, { drop: { s0: 'blue' } });
    assert.equal(v(t).priority, 's0');
    playRound(t, { s0: ['blue', 3], s1: ['rainbow', 2] }, { drop: { s1: 'green' } });
    assert.equal(P(v(t), 's1').score, -3);
    assert.equal(v(t).priority, 's1');
    assert.ok(logs(t).includes('P1 was docked most recently and takes the Priority marker.'));
  });
});

describe('hurry', () => {
  function toStudy(n, opts) {
    const t = setup(n, opts);
    lockAll(t, Object.fromEntries(t.ids.map((id, i) => [id, ['red', i]])));
    t.clock.advance(REVEAL);
    assert.equal(v(t).phase, 'study');
    return t;
  }

  test('study time shrinks by the share hurrying; a press never lengthens it; everyone hurrying starts turns', () => {
    const t = toStudy(4);
    const start = t.clock.now();
    t.clock.advance(10_000);
    ok(t.m.act('s0', { type: 'hurry' }));
    assert.equal(lastLog(t), 'P0 hurries (1/4).');
    assert.equal(v(t).deadline, start + 67_500);
    assert.deepEqual(v(t).hurryCount, { hurried: 1, of: 4 });
    t.clock.advance(10_000);
    ok(t.m.act('s1', { type: 'hurry' }));
    assert.equal(v(t).deadline, start + 45_000);
    t.clock.advance(20_000);
    ok(t.m.act('s2', { type: 'hurry' }));
    assert.equal(v(t).deadline, start + 45_000, 'the floor would be later, so nothing changes');
    assert.deepEqual(t.m.act('s2', { type: 'hurry' }), { ok: false, error: 'You already hurried.' });
    ok(t.m.act('s3', { type: 'hurry' }));
    assert.equal(lastLog(t), 'Everyone hurried. Turns begin.');
    assert.equal(v(t).phase, 'resolve');
    assert.equal(v(t).current, 's3');
  });

  test('anyone who has not hurried keeps at least 15 s after the latest press', () => {
    const t = toStudy(4);
    const start = t.clock.now();
    t.clock.advance(10_000);
    ok(t.m.act('s0', { type: 'hurry' }));
    t.clock.advance(1_000);
    ok(t.m.act('s1', { type: 'hurry' }));
    assert.equal(v(t).deadline, start + 45_000);
    t.clock.advance(1_000);
    ok(t.m.act('s2', { type: 'hurry' }));
    assert.equal(v(t).deadline, start + 12_000 + 15_000, 'share says 22.5 s; the floor says 27 s');
    t.clock.advance(15_000 - 1);
    assert.equal(v(t).phase, 'study');
    t.clock.advance(1);
    assert.equal(v(t).phase, 'resolve');
  });

  test('only connected players count', () => {
    const t = toStudy(4);
    const start = t.clock.now();
    t.m.presence('s2', 'gone');
    t.m.presence('s3', 'away');
    ok(t.m.act('s0', { type: 'hurry' }));
    assert.equal(lastLog(t), 'P0 hurries (1/2).');
    assert.equal(v(t).deadline, start + 45_000);
    assert.deepEqual(v(t).hurryCount, { hurried: 1, of: 2 });
    ok(t.m.act('s1', { type: 'hurry' }));
    assert.equal(v(t).phase, 'resolve');
  });
});

describe('dropping and breaking', () => {
  test('breaking a scale clears the other weights, costs -1 each, and leaves your weight', () => {
    const t = setup(2, { priority: 1 });
    playRound(t, { s0: ['red', 6], s1: ['red', 5] });
    assert.deepEqual(v(t).scales.red, [
      { v: 6, by: 's0' },
      { v: 5, by: 's1' },
    ]);
    assert.ok(logs(t).includes('P1 drops 5 on red → 11.'));
    playRound(t, { s0: ['red', 2], s1: ['blue', 0] });
    const s = v(t);
    assert.ok(logs(t).includes('P0 drops 2 on red → 13. The scale breaks: 2 weights cleared, P0 takes −2.'));
    assert.equal(s.log.find((l) => /scale breaks/.test(l.t)).k, 'break');
    assert.deepEqual(s.scales.red, [{ v: 2, by: 's0' }]);
    assert.deepEqual(s.scales.blue, [{ v: 0, by: 's1' }]);
    assert.equal(P(s, 's0').score, -2);
    assert.equal(P(s, 's1').score, 0);
    assert.deepEqual(s.lastBreak, { seq: 1, scale: 'red', by: 's0', n: 2, round: 2 });
  });

  test('a rainbow drops on the chosen scale; any other token on its own', () => {
    const t = setup(2, { priority: 0 });
    lockAll(t, { s0: ['rainbow', 3], s1: ['green', 2] });
    toTurns(t);
    assert.deepEqual(t.m.act('s0', { type: 'place', v: 'purple' }), { ok: false, error: 'Pick a scale.' });
    assert.deepEqual(t.m.act('s0', { type: 'place' }), { ok: false, error: 'Pick a scale.' });
    assert.equal(v(t).current, 's0');
    ok(t.m.act('s0', { type: 'place', v: 'blue' }));
    ok(t.m.act('s1', { type: 'place', v: 'red' }));
    assert.deepEqual(v(t).scales, { red: [], blue: [{ v: 3, by: 's0' }], green: [{ v: 2, by: 's1' }] });
  });

  test('out of time on your turn: a rainbow goes to a scale it does not break, red then blue then green', () => {
    const t = setup(2, { priority: 0 });
    playRound(t, { s0: ['red', 6], s1: ['red', 5] });
    playRound(t, { s0: ['rainbow', 3], s1: ['green', 0] }, { timeout: ['s0', 's1'] });
    const s = v(t);
    assert.deepEqual(s.scales.blue, [{ v: 3, by: 's0' }], 'red would break (cost 2); blue costs nothing and comes first');
    assert.deepEqual(s.scales.green, [{ v: 0, by: 's1' }]);
    assert.ok(logs(t).includes('P0 is out of time.'));
    assert.equal(P(s, 's0').score, 0);
  });

  test('out of time when every scale would break: the fewest weights to clear', () => {
    const t = setup(3, { priority: 0 });
    playRound(t, { s0: ['red', 6], s1: ['blue', 6], s2: ['green', 4] });
    playRound(t, { s0: ['blue', 5], s1: ['red', 5], s2: ['green', 3] });
    playRound(t, { s0: ['red', 0], s1: ['green', 4], s2: ['red', 0] });
    const sums = Object.fromEntries(Object.entries(v(t).scales).map(([c, p]) => [c, [p.reduce((a, w) => a + w.v, 0), p.length]]));
    assert.deepEqual(sums, { red: [11, 4], blue: [11, 2], green: [11, 3] });
    playRound(t, { s0: ['rainbow', 2], s1: ['green', 0], s2: ['blue', 1] }, { timeout: ['s0'] });
    assert.equal(P(v(t), 's0').score, -2, 'blue: only 2 weights to clear');
    assert.deepEqual(
      v(t).scales.blue.map((w) => w.v),
      [2, 1],
    );
  });

  test('a 0 never breaks a scale but still counts as a weight when cleared', () => {
    const t = setup(3, { priority: 0 });
    playRound(t, { s0: ['red', 6], s1: ['red', 0], s2: ['red', 5] });
    assert.equal(v(t).scales.red.length, 3);
    playRound(t, { s0: ['blue', 0], s1: ['red', 2], s2: ['green', 0] });
    assert.equal(P(v(t), 's1').score, -3);
  });
});

describe('the fresh hand and the end', () => {
  test('after round 7 everyone gets 7 fresh tokens, 7 fresh cards and a fresh pass', () => {
    const t = setup(3, { seed: 11 });
    for (const id of t.ids) t.m.presence(id, 'away');
    // Spend a pass in round 1 so the refill shows.
    lockAll(t, { s0: ['red', 0], s1: ['blue', 1], s2: ['green', 2] });
    toTurns(t);
    ok(t.m.act(v(t).current, { type: 'pass' }));
    assert.ok(v(t).players.some((p) => p.passes === 0));
    while (v(t).round < 8) t.clock.advance(1000);
    const s = v(t, 's1');
    assert.equal(s.phase, 'choose');
    assert.ok(logs(t).includes('Halfway. Everyone receives 7 fresh tokens, 7 fresh cards and a fresh pass.'));
    assert.deepEqual(P(s, 's1').tokens, { red: 2, blue: 2, green: 2, rainbow: 1 });
    assert.deepEqual(P(s, 's1').cards, [0, 1, 2, 3, 4, 5, 6]);
    for (const p of s.players) assert.equal(p.passes, 1);
  });

  test('the bottom third is crushed (at least 1); ties go against the most recent docking; 0 is safe', () => {
    const P_ = (id, score, lastHit) => ({ id, score, lastHit });
    // 2 players: 1 crushed.
    assert.deepEqual(standingsOf([P_('a', -2, 1), P_('b', -3, 2)]), { losers: ['b'], standings: ['a', 'b'] });
    // Tie on score: the more recently docked player is worse.
    assert.deepEqual(standingsOf([P_('a', -4, 5), P_('b', -4, 3), P_('c', 0, 0)]), { losers: ['a'], standings: ['c', 'b', 'a'] });
    // 6 players: 2 crushed.
    const six = [P_('a', 0, 0), P_('b', 0, 0), P_('c', -2, 1), P_('d', -4, 2), P_('e', -4, 4), P_('f', -7, 3)];
    // (Players tied at 0 come out in reverse seat order, as they always did; they share a place.)
    assert.deepEqual(standingsOf(six), { losers: ['f', 'e'], standings: ['b', 'a', 'c', 'd', 'e', 'f'] });
    // Players at 0 are never crushed, even in the bottom third.
    const twelve = Array.from({ length: 12 }, (_, i) => P_(`p${i}`, i === 3 ? -5 : 0, i === 3 ? 1 : 0));
    assert.deepEqual(standingsOf(twelve).losers, ['p3']);
    assert.deepEqual(standingsOf([P_('a', 0, 0), P_('b', 0, 0)]).losers, []);
    // 9 to 11 players: 3; 12 players: 4.
    const many = (n) => Array.from({ length: n }, (_, i) => P_(`p${i}`, -1 - i, i + 1));
    assert.equal(standingsOf(many(5)).losers.length, 1);
    assert.equal(standingsOf(many(8)).losers.length, 2);
    assert.equal(standingsOf(many(11)).losers.length, 3);
    assert.equal(standingsOf(many(12)).losers.length, 4);
  });

  for (const n of [2, 3, 6, 12]) {
    test(`a full Main Match on timeouts with ${n} players ends after round 14 with the right losers`, () => {
      const t = setup(n, { seed: 100 + n, timers: { CHOOSE_MS: 1000, REVEAL_MS: 100, STUDY_MS: 100, TURN_MS: 100, NO_PASS_TURN_MS: 100 } });
      while (v(t).phase !== 'over') t.clock.advance(100);
      const s = v(t);
      assert.equal(s.round, 14);
      assert.equal(lastLog(t), 'The game is over.');
      // Rebuild the docking order from the log and check the losers rule independently.
      const order = s.log.filter((l) => l.k === 'break').map((l) => l.t.match(/, (P\d+) takes −\d+\.$/)[1]);
      const lastHit = (name) => order.lastIndexOf(name) + 1;
      const rows = s.players.map((p) => ({ id: p.id, score: p.score, hit: lastHit(p.name) }));
      const worst = [...rows].sort((a, b) => a.score - b.score || b.hit - a.hit);
      const k = Math.max(1, Math.floor(n / 3));
      assert.deepEqual(s.losers, worst.slice(0, k).filter((r) => r.score < 0).map((r) => r.id));
      assert.deepEqual(s.standings, worst.reverse().map((r) => r.id));
    });
  }

  test('the final board stays up for a moment, then the Main Match is over', () => {
    const t = setup(2, { seed: 5, timers: { CHOOSE_MS: 1000, REVEAL_MS: 10, STUDY_MS: 10, TURN_MS: 10, NO_PASS_TURN_MS: 10 } });
    while (v(t).phase !== 'over') t.clock.advance(10);
    assert.equal(t.m.over, false);
    const s = v(t, 's0');
    assert.equal(s.hud.phase, 'over');
    assert.equal(s.hud.label, 'Main Match over');
    assert.equal(s.hud.yourTurn, false);
    assert.ok(s.deadline > t.clock.now() && s.deadline <= t.clock.now() + FINAL_MS);
    assert.deepEqual(t.m.act('s0', { type: 'hurry' }), { ok: false, error: 'The Main Match is over.' });
    const before = t.changes();
    t.clock.advance(FINAL_MS);
    assert.equal(t.m.over, true);
    assert.ok(t.changes() > before, 'the room hears about it');
    assert.equal(t.clock.pending, 0);
  });
});

describe('results', () => {
  test('ranked by standings, with Score and Outcome; players at 0 share a place', () => {
    const t = setup(4, { priority: 0 });
    // Round 1: P1 then P2 build red to 11; round 2: P3 breaks it.
    playRound(t, { s0: ['blue', 0], s1: ['red', 6], s2: ['red', 5], s3: ['green', 0] });
    playRound(t, { s0: ['blue', 1], s1: ['green', 1], s2: ['green', 2], s3: ['red', 2] });
    assert.equal(P(v(t), 's3').score, -2);
    // From here everything runs on timeouts; the rest of the match is whatever it is.
    while (!t.m.over) t.clock.advance(1000);
    const r = t.m.results();
    assert.deepEqual(r.columns, [
      { key: 'score', label: 'Score' },
      { key: 'outcome', label: 'Outcome' },
    ]);
    const s = v(t);
    assert.deepEqual(
      r.rows.map((x) => x.id),
      s.standings,
    );
    for (const row of r.rows) {
      assert.equal(row.score, P(s, row.id).score);
      assert.equal(row.outcome, s.losers.includes(row.id) ? 'Crushed' : 'Safe');
    }
    r.rows.forEach((row, i) => {
      const prev = r.rows[i - 1];
      if (prev && prev.score === 0 && row.score === 0) assert.equal(row.place, prev.place);
      else assert.equal(row.place, i + 1);
    });
  });

  test('two players never docked share first place', () => {
    const t = setup(3, { priority: 0 });
    const results = t.m.results();
    assert.deepEqual(
      results.rows.map((r) => r.place),
      [1, 1, 1],
    );
  });
});

describe('hud', () => {
  test('phase, label, round, deadline, actor, waiting and yourTurn through a round', () => {
    const t = setup(3, { priority: 0 });
    let h = v(t, 's0').hud;
    assert.deepEqual(h, {
      phase: 'choose',
      label: 'Choosing',
      round: 'Round 1 of 14',
      deadline: t.clock.now() + CHOOSE,
      actor: null,
      waiting: ['s0', 's1', 's2'],
      yourTurn: true,
    });
    ok(t.m.act('s0', { type: 'play', token: 'red', card: 6 }));
    assert.equal(v(t, 's0').hud.yourTurn, false);
    assert.deepEqual(v(t, 's1').hud.waiting, ['s1', 's2']);
    assert.equal(v(t, null).hud.yourTurn, false);
    lockAll(t, { s1: ['blue', 5], s2: ['green', 4] });
    h = v(t, 's0').hud;
    assert.equal(h.phase, 'reveal');
    assert.equal(h.label, 'Revealing');
    assert.equal(h.waiting, null);
    assert.equal(h.yourTurn, false);
    t.clock.advance(REVEAL);
    h = v(t, 's0').hud;
    assert.equal(h.phase, 'study');
    assert.equal(h.label, 'Study time');
    assert.equal(h.deadline, t.clock.now() + STUDY);
    t.clock.advance(STUDY);
    h = v(t, 's0').hud;
    assert.equal(h.phase, 'resolve');
    assert.equal(h.label, 'Turns');
    assert.equal(h.actor, 's0');
    assert.equal(h.yourTurn, true);
    assert.equal(v(t, 's1').hud.yourTurn, false);
  });

  test('every phase has a rulebook tab', () => {
    for (const phase of ['choose', 'reveal', 'study', 'resolve', 'over']) assert.ok(rules.phaseToTab[phase], phase);
    assert.equal(rules.phaseToTab.lobby, 'overview');
  });
});

describe('housekeeping', () => {
  test('dispose clears every timer', () => {
    const t = setup(2);
    assert.ok(t.clock.pending > 0);
    t.m.dispose();
    assert.equal(t.clock.pending, 0);
  });

  test('timers report changes; presence only flips who is connected', () => {
    const t = setup(2);
    const before = t.changes();
    t.clock.advance(CHOOSE);
    assert.equal(t.changes(), before + 1);
    t.m.presence('s0', 'gone');
    assert.equal(P(v(t), 's0').connected, false);
    assert.equal(v(t).phase, 'reveal', 'a disconnect changes nothing else: timers run their full length');
    assert.equal(v(t).deadline, t.clock.now() + REVEAL);
    t.m.presence('s0', 'away');
    assert.equal(v(t).deadline, t.clock.now() + REVEAL);
    t.m.presence('nobody', 'here'); // unknown seats are ignored
  });

  test('the engine uses the clock and rng it is given, never the global ones', () => {
    const src = fs.readFileSync(new URL('../engine.js', import.meta.url), 'utf8');
    assert.ok(!/Date\.now|Math\.random|[^.]setTimeout\(|setInterval|crypto/.test(src));
  });
});
