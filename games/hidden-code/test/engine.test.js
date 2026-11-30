// Hidden Code through the room system's engine interface (engine.js around src/room.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../engine.js';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32 } from '../../../lib/random.js';
import { LETTERS, generatePuzzle } from '../src/puzzle.js';
import { GUESS_WINDOW_MS } from '../src/room.js';

function setup(names = ['Ana', 'Bo', 'Cy']) {
  const clock = new FakeClock();
  let changes = 0;
  const seats = names.map((name, i) => ({ id: `s${i}`, name }));
  const m = createMatch({ seats, settings: {}, clock, rng: mulberry32(11), onChange: () => changes++ });
  return { m, clock, seats, changes: () => changes };
}
// The first puzzle comes from the match's rng; the same seed rebuilds it, so tests know the answer.
const firstAnswer = (seed = 11) => generatePuzzle({ rng: mulberry32(seed) }).solution.map((i) => LETTERS[i]);
const wrongFor = (sol) => [sol[0], sol[1], sol[2], LETTERS.find((l) => !sol.includes(l))];

test('the Main Match starts at round 1 with everyone playing; hud says so', () => {
  const { m } = setup();
  const v = m.view('s1');
  assert.equal(v.phase, 'round');
  assert.equal(v.round.number, 1);
  assert.equal(v.you.status, 'playing');
  assert.equal(v.you.id, 's1');
  assert.deepEqual(v.players.map((p) => p.id), ['s0', 's1', 's2']);
  assert.equal(v.hud.phase, 'round');
  assert.equal(v.hud.deadline, null);
  assert.equal(v.hud.yourTurn, true);
  assert.equal(m.view(null).hud.yourTurn, false);
});

test('no view ever contains the answer during a round', () => {
  const { m } = setup();
  for (const id of ['s0', 's1', 's2', null]) {
    const v = m.view(id);
    assert.equal(v.lastResult, null);
    assert.ok(!('solution' in v.round));
    assert.ok(!JSON.stringify(v).includes('"solution"'));
  }
});

test('a wrong guess locks you out, starts the countdown, and is shown only to you', () => {
  const { m, clock } = setup();
  const w = wrongFor(firstAnswer());
  const res = m.act('s1', { type: 'submit', cards: w });
  assert.deepEqual(res, { ok: true, correct: false });
  const mine = m.view('s1');
  assert.equal(mine.you.status, 'out');
  assert.deepEqual(mine.you.guess.cards, [...w].sort());
  assert.equal(mine.hud.phase, 'countdown');
  assert.equal(mine.hud.deadline, clock.now() + GUESS_WINDOW_MS);
  assert.equal(mine.hud.yourTurn, false);
  const other = m.view('s0');
  assert.equal(other.you.guess, null);
  assert.equal(other.players.find((p) => p.id === 's1').status, 'out');
  assert.ok(!JSON.stringify(other).includes('"guess":{'));
  assert.equal(m.act('s1', { type: 'submit', cards: ['E', 'F', 'G', 'H'] }).ok, false);
});

test('the countdown ends the round on time with no winner, revealing the answer', () => {
  const { m, clock } = setup();
  m.act('s0', { type: 'submit', cards: wrongFor(firstAnswer()) });
  clock.advance(GUESS_WINDOW_MS + 20);
  const v = m.view('s2');
  assert.equal(v.phase, 'lobby');
  assert.equal(v.lastResult.outcome, 'timeout');
  assert.equal(v.lastResult.solution.length, 4);
  assert.equal(v.hud.phase, 'between');
});

test('the correct guess wins a piece and ends the round for everyone', () => {
  const { m } = setup();
  const sol = firstAnswer();
  assert.equal(m.act('s1', { type: 'submit', cards: wrongFor(sol) }).correct, false);
  // Any order: cards are read alphabetically.
  const res = m.act('s2', { type: 'submit', cards: [...sol].reverse() });
  assert.deepEqual(res, { ok: true, correct: true });
  const v = m.view('s0');
  assert.equal(v.phase, 'lobby');
  assert.equal(v.lastResult.outcome, 'solved');
  assert.equal(v.lastResult.winnerId, 's2');
  assert.deepEqual(v.lastResult.solution, [...sol].sort());
  assert.equal(v.players.find((p) => p.id === 's2').score, 1);
  assert.equal(m.view('s1').you.lastGuess.cards.length, 4);
  assert.equal(m.view('s0').you.lastGuess, null);
  // Anyone starts the next round.
  assert.equal(m.act('s0', { type: 'start' }).ok, true);
  assert.equal(m.view('s0').round.number, 2);
});

test('ending a round reveals an answer that meets every clue', () => {
  const { m } = setup();
  m.act('s0', { type: 'endRound' });
  const r = m.view('s0').lastResult;
  assert.equal(r.outcome, 'ended');
  assert.deepEqual(r.solution, firstAnswer().sort());
  assert.ok(r.rules.every((x) => x.ok));
});

test('everyone wrong ends the round at once', () => {
  const { m } = setup(['Ana', 'Bo']);
  const w = wrongFor(firstAnswer());
  m.act('s0', { type: 'submit', cards: w });
  assert.equal(m.view('s0').phase, 'round');
  m.act('s1', { type: 'submit', cards: [...w.slice(0, 3), LETTERS.find((l) => !w.includes(l) && !firstAnswer().includes(l))] });
  assert.equal(m.view('s0').lastResult.outcome, 'all-wrong');
});

test('a player gone more than 10 s is not waited for', () => {
  const { m, clock } = setup(['Ana', 'Bo']);
  m.presence('s1', 'gone');
  clock.advance(10_000);
  m.act('s0', { type: 'submit', cards: wrongFor(firstAnswer()) });
  clock.advance(2_100); // the regular tick
  assert.equal(m.view('s0').lastResult.outcome, 'all-wrong');
});

test('newcomers join mid-round as watchers of that round and play the next', () => {
  const { m } = setup(['Ana', 'Bo']);
  assert.equal(m.canJoin(), true);
  m.join({ id: 's9', name: 'Di' });
  assert.equal(m.view('s9').you.status, 'spectating');
  assert.equal(m.act('s9', { type: 'submit', cards: wrongFor(firstAnswer()) }).ok, false);
  m.act('s0', { type: 'endRound' });
  m.act('s9', { type: 'start' });
  assert.equal(m.view('s9').you.status, 'playing');
});

test('leaving: freed between rounds, kept during a round', () => {
  const { m } = setup();
  assert.equal(m.leave('s2'), false);
  m.act('s0', { type: 'endRound' });
  assert.equal(m.leave('s2'), true);
  assert.equal(m.view('s0').players.length, 2);
});

test('the host ends the Main Match; ranking by pieces, ties share a place', () => {
  const { m, clock } = setup();
  assert.equal(m.over, false);
  m.end();
  assert.equal(m.over, true);
  assert.equal(m.view('s0').hud.phase, 'over');
  assert.equal(m.act('s0', { type: 'start' }).ok, false);
  const r = m.results();
  assert.deepEqual(r.columns, [{ key: 'pieces', label: 'Pieces' }]);
  assert.deepEqual(r.rows.map((x) => x.place), [1, 1, 1]);
  assert.equal(clock.pending, 0, 'no timers left running');
});

test('bad input never throws', () => {
  const { m } = setup();
  for (const a of [null, 7, 'x', {}, { type: 'nope' }, { type: 'submit' }, { type: 'submit', cards: 'ABCD' }, { type: 'submit', cards: ['A', 'A', 'B', 'C'] }, { type: 'submit', cards: [1, 2, 3, 4] }]) {
    const res = m.act('s0', a);
    assert.equal(typeof res.ok, 'boolean');
  }
  assert.equal(m.act('nobody', { type: 'start' }).ok, false);
  m.dispose();
});
