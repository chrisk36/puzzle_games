// The hand evaluator shared by the engine and the play screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, bestHand, compareHands, CALLABLE, isCallable, hits, handLabel, TYPES, RANK } from '../public/hands.js';

const H = (type, number) => ({ type, number });

test('ranking order, high to low', () => {
  assert.deepEqual([...TYPES].reverse(), ['quads', 'full-house', 'straight', 'trips', 'two-pair', 'pair', 'high']);
  for (let i = 1; i < TYPES.length; i++) assert.ok(RANK[TYPES[i]] > RANK[TYPES[i - 1]]);
});

test('every type and its name number (5 cards)', () => {
  assert.deepEqual(evaluate([7, 7, 7, 7, 2]), H('quads', 7));
  assert.deepEqual(evaluate([3, 3, 3, 9, 9]), H('full-house', 3), 'full house: the triple value');
  assert.deepEqual(evaluate([4, 5, 6, 7, 8]), H('straight', 8), 'straight: its highest card');
  assert.deepEqual(evaluate([6, 6, 6, 1, 9]), H('trips', 6));
  assert.deepEqual(evaluate([8, 8, 2, 2, 5]), H('two-pair', 8), 'two pair: the higher pair');
  assert.deepEqual(evaluate([10, 10, 3, 5, 7]), H('pair', 10));
  assert.deepEqual(evaluate([9, 7, 5, 3, 2]), H('high', 9), 'high card: the highest card');
});

test('straights: 1 is low, no wrap-around', () => {
  assert.deepEqual(evaluate([1, 2, 3, 4, 5]), H('straight', 5));
  assert.deepEqual(evaluate([6, 7, 8, 9, 10]), H('straight', 10));
  assert.deepEqual(evaluate([10, 1, 2, 3, 4]), H('high', 10), '10 1 2 3 4 is not a straight');
  assert.deepEqual(bestHand([9, 10, 1, 2, 3, 6]), H('high', 10));
});

test('best 5 of 6: the best type wins, then the highest name number of that type', () => {
  assert.deepEqual(bestHand([2, 3, 4, 5, 6, 7]), H('straight', 7));
  assert.deepEqual(bestHand([3, 3, 7, 7, 9, 9]), H('two-pair', 9), 'three pairs: the two highest');
  assert.deepEqual(bestHand([4, 4, 4, 8, 8, 8]), H('full-house', 8), 'two triples: the higher triple');
  assert.deepEqual(bestHand([5, 5, 5, 5, 9, 9]), H('quads', 5), 'quads beat the full house in the same cards');
  assert.deepEqual(bestHand([3, 4, 5, 6, 7, 7]), H('straight', 7), 'a straight beats the pair beside it');
  assert.deepEqual(bestHand([2, 2, 2, 9, 9, 10]), H('full-house', 2));
  assert.deepEqual(bestHand([1, 1, 4, 6, 8, 10]), H('pair', 1));
});

test('fewer than 6 cards (the live label before the board is complete)', () => {
  assert.deepEqual(bestHand([8, 9]), H('high', 9));
  assert.deepEqual(bestHand([8, 8]), H('pair', 8));
  assert.deepEqual(bestHand([8, 8, 3, 3]), H('two-pair', 8));
  assert.deepEqual(bestHand([8, 8, 8, 8]), H('quads', 8));
  assert.deepEqual(bestHand([2, 3, 4, 5]), H('high', 5), 'no straight from 4 cards');
});

test('no kickers: same type and name number compare equal', () => {
  assert.equal(compareHands(bestHand([9, 9, 1, 2, 4, 6]), bestHand([9, 9, 10, 8, 6, 3])), 0);
  assert.ok(compareHands(H('straight', 6), H('trips', 10)) > 0);
  assert.ok(compareHands(H('pair', 10), H('pair', 9)) > 0);
});

test('callable hands are exactly the ones 6 cards from this deck can make', () => {
  const r = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  assert.deepEqual(CALLABLE, {
    high: r(7, 10), // high card starts at 7 (the owner's fix)
    pair: r(1, 10),
    'two-pair': r(2, 10),
    trips: r(1, 10),
    straight: r(5, 10),
    'full-house': r(1, 10),
    quads: r(1, 10),
  });
  assert.ok(isCallable('high', 7));
  assert.ok(!isCallable('high', 6));
  assert.ok(!isCallable('straight', 4));
  assert.ok(!isCallable('two-pair', 1));
  for (const bad of [['pair', 0], ['pair', 11], ['pair', 2.5], ['pair', '2'], ['flush', 5], ['__proto__', 1], ['constructor', 1], [null, 1], [5, 5]]) {
    assert.ok(!isCallable(...bad), `rejects ${JSON.stringify(bad)}`);
  }
});

test('hits(): type and number must both match; a pass hits nothing', () => {
  assert.ok(hits({ type: 'straight', number: 8 }, H('straight', 8)));
  assert.ok(!hits({ type: 'straight', number: 9 }, H('straight', 8)));
  assert.ok(!hits({ type: 'trips', number: 8 }, H('straight', 8)));
  assert.ok(!hits({ pass: true }, H('straight', 8)));
  assert.equal(handLabel(H('full-house', 3)), '3 full house');
  assert.equal(handLabel(H('high', 7)), '7 high card');
});
