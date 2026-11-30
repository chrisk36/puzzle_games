// Twenty or One: the shared equation module (public/equation.js), used by the engine to judge
// equations and by the play screen for the live result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeDeck,
  isNumber,
  isTimes,
  isRoot,
  cardRank,
  highestCard,
  lowestCard,
  checkEquation,
  defaultEquation,
  distance,
  compareDist,
  formatValue,
  formatDist,
  equationText,
  equationsFor,
  toFloat,
  frac,
} from '../public/equation.js';

const hand = (numbers, ops = ['+', '-', '/'], roots = 0) => ({ numbers, ops, roots });
const value = (h, nums, ops, sqrt = []) => {
  const c = checkEquation(h, { nums, ops, sqrt });
  assert.ok(c.ok, c.error);
  return c.value;
};
const asText = (v) => formatValue(v).text;

test('the deck: 44 numbers 0-10 in four suits, 4 multiply, 4 square root, all unique', () => {
  const deck = makeDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck).size, 52);
  assert.equal(deck.filter(isNumber).length, 44);
  assert.equal(deck.filter(isTimes).length, 4);
  assert.equal(deck.filter(isRoot).length, 4);
  for (let v = 0; v <= 10; v++) for (const s of 'GSBD') assert.ok(deck.includes(`${v}${s}`));
});

test('card order: value first, then Gold > Silver > Bronze > Dirt', () => {
  assert.ok(cardRank('7G') > cardRank('7S'));
  assert.ok(cardRank('7S') > cardRank('7B'));
  assert.ok(cardRank('7B') > cardRank('7D'));
  assert.ok(cardRank('8D') > cardRank('7G'));
  assert.ok(cardRank('10D') > cardRank('9G'));
  assert.equal(highestCard(['3G', '10D', '10S', '0G']), '10S');
  assert.equal(lowestCard(['3G', '0S', '0D', '10G']), '0D');
});

test('× and ÷ first, left to right, then + and −, left to right', () => {
  // 2 + 3 × 4 ÷ 6  ->  2 + (12 ÷ 6) = 4, not (2 + 3) × 4 ÷ 6
  assert.equal(asText(value(hand(['2G', '3G', '4G', '6G'], ['+', 'x', '/']), ['2G', '3G', '4G', '6G'], ['+', 'x', '/'])), '4');
  const h = hand(['2G', '3G', '4G', '6G'], ['+', '-', 'x']);
  assert.equal(asText(value(h, ['2G', '3G', '4G', '6G'], ['+', 'x', '-'])), '8'); // 2 + 12 − 6
  // left to right: 8 ÷ 4 × 2 = 4, not 1
  const h2 = hand(['8G', '4G', '2G', '0G'], ['/', 'x', '+']);
  assert.equal(asText(value(h2, ['8G', '4G', '2G', '0G'], ['/', 'x', '+'])), '4');
  // 9 − 3 − 2 is (9 − 3) − 2
  const h3 = hand(['9G', '3G', '2G', '1G'], ['-', '-', '/']);
  assert.equal(asText(value(h3, ['9G', '3G', '2G', '1G'], ['-', '-', '/'])), '4');
});

test('results can be fractions or negative, and stay exact', () => {
  const h = hand(['1G', '3G', '2G', '9G']);
  const v = value(h, ['1G', '3G', '2G', '9G'], ['/', '+', '-']); // 1/3 + 2 − 9
  assert.equal(asText(v), '−20/3');
  assert.equal(formatValue(v).approx, '−6.667');
  // short decimals read as decimals
  assert.deepEqual(formatValue(frac(75, 8)), { text: '9.375', approx: null });
  assert.deepEqual(formatValue(frac(-1, 2)), { text: '−0.5', approx: null });
  assert.deepEqual(formatValue(frac(1, 16)), { text: '1/16', approx: '0.063' });
  // 7 ÷ 3 × 3 is exactly 7 (no float drift)
  const h2 = hand(['7G', '3G', '3S', '0G'], ['/', 'x', '+']);
  const v2 = value(h2, ['7G', '3G', '3S', '0G'], ['/', 'x', '+']);
  assert.deepEqual([v2.exact, v2.n, v2.d], [true, 7n, 1n]);
});

test('a square root applies to its number only; perfect squares stay exact', () => {
  const h = hand(['9G', '6G', '4G', '2G'], ['+', '/', 'x'], 1);
  // √9 × 6 + 4 ÷ 2 = 3 × 6 + 2 = 20
  const v = value(h, ['9G', '6G', '4G', '2G'], ['x', '+', '/'], ['9G']);
  assert.deepEqual([v.exact, v.n, v.d], [true, 20n, 1n]);
  // √0 = 0 and √1 = 1 stay exact too
  const h0 = hand(['0G', '1G', '4G', '2G'], ['+', '-', '/'], 2);
  assert.equal(value(h0, ['0G', '1G', '4G', '2G'], ['+', '-', '/'], ['0G', '4G']).exact, true);
  // √2 is irrational: floats from then on
  const h2 = hand(['2G', '1G', '0G', '3G'], ['+', '-', '/'], 1);
  const v2 = value(h2, ['2G', '1G', '0G', '3G'], ['+', '-', '/'], ['2G']); // √2 + 1 − 0 ÷ 3
  assert.equal(v2.exact, false);
  assert.ok(Math.abs(toFloat(v2) - (Math.SQRT2 + 1)) < 1e-12);
  assert.equal(asText(v2), '≈2.414');
});

test('float results within 1e-9 count as equal; exact ones compare exactly', () => {
  // √2 × √2 is 2.0000000000000004 in floats: equal to an exact 2
  const h = hand(['2G', '2S', '0G', '1G'], ['x', '+', '/'], 2);
  const v = value(h, ['2G', '2S', '0G', '1G'], ['x', '+', '/'], ['2G', '2S']);
  assert.equal(v.exact, false);
  assert.equal(compareDist(distance(v, 20), distance(frac(2), 20)), 0);
  assert.equal(compareDist(distance(frac(19), 20), distance(frac(21), 20)), 0);
  assert.equal(compareDist(distance(frac(61, 3), 20), distance(frac(59, 3), 20)), 0);
  assert.equal(compareDist(distance(frac(20), 20), distance(frac(1, 1_000_000_000_000), 0)), -1);
  assert.equal(formatDist(distance(frac(61, 3), 20)), '≈0.333');
  assert.equal(formatDist(distance(frac(41, 2), 20)), '0.5');
  assert.equal(formatDist(distance(frac(20), 20)), '0');
});

test('dividing by zero is invalid, including by √0', () => {
  const h = hand(['5G', '0G', '3G', '2G']);
  const c = checkEquation(h, { nums: ['5G', '0G', '3G', '2G'], ops: ['/', '+', '-'], sqrt: [] });
  assert.equal(c.ok, false);
  assert.equal(c.reason, 'div0');
  assert.ok(!c.malformed);
  const h2 = hand(['5G', '0G', '3G', '2G'], ['+', '-', '/'], 1);
  const c2 = checkEquation(h2, { nums: ['5G', '0G', '3G', '2G'], ops: ['/', '+', '-'], sqrt: ['0G'] });
  assert.equal(c2.reason, 'div0');
  // 0 ÷ 5 is fine
  assert.equal(checkEquation(h, { nums: ['0G', '5G', '3G', '2G'], ops: ['/', '+', '-'], sqrt: [] }).ok, true);
});

test('every number, every operator and every √ exactly once', () => {
  const h = hand(['5G', '0G', '3G', '2G'], ['+', '-', '/'], 1);
  const ok = { nums: ['5G', '0G', '3G', '2G'], ops: ['+', '-', '/'], sqrt: ['3G'] };
  assert.equal(checkEquation(h, ok).ok, true);
  const bad = (eq) => checkEquation(h, { ...ok, ...eq });
  assert.ok(bad({ nums: ['5G', '0G', '3G'] }).malformed, 'three numbers');
  assert.ok(bad({ nums: ['5G', '0G', '3G', '3G'] }).malformed, 'a number twice');
  assert.ok(bad({ nums: ['5G', '0G', '3G', '9G'] }).malformed, 'someone else’s card');
  assert.ok(bad({ nums: ['5G', '0G', '3G', 'x1'] }).malformed, 'a special as a number');
  assert.ok(bad({ ops: ['+', '+', '/'] }).malformed, 'an operator twice');
  assert.ok(bad({ ops: ['+', 'x', '/'] }).malformed, 'an operator not held');
  assert.ok(bad({ ops: ['+', '-'] }).malformed, 'two operators');
  assert.ok(bad({ sqrt: ['3G', '3G'] }).malformed, 'two √ on one number');
  assert.ok(bad({ sqrt: ['3G', '5G'] }).malformed, 'more √ than held');
  assert.ok(bad({ sqrt: ['9G'] }).malformed, '√ on a card not in the equation');
  assert.ok(checkEquation(h, null).malformed);
  assert.ok(checkEquation(h, { nums: 'nope' }).malformed);
  const missing = bad({ sqrt: [] });
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'roots');
  assert.ok(!missing.malformed);
});

test('the default arrangement uses the cards in dealt order, √ on the first numbers', () => {
  const h = hand(['5G', '0G', '3G', '2G'], ['-', '/', 'x'], 2);
  assert.deepEqual(defaultEquation(h), { nums: ['5G', '0G', '3G', '2G'], ops: ['-', '/', 'x'], sqrt: ['5G', '0G'] });
  assert.equal(equationText({ nums: ['9G', '3G', '6G', '4G'], ops: ['/', 'x', '+'], sqrt: ['4G'] }), '9 ÷ 3 × 6 + √4');
});

test('declarations: High and Low one equation, Swing two', () => {
  const a = { nums: [], ops: [], sqrt: [] };
  const b = { nums: [], ops: [], sqrt: [] };
  assert.deepEqual(equationsFor('high', a, b), [{ side: 'high', eq: a }]);
  assert.deepEqual(equationsFor('low', a, b), [{ side: 'low', eq: a }]);
  assert.deepEqual(equationsFor('swing', a, b), [
    { side: 'high', eq: a },
    { side: 'low', eq: b },
  ]);
  assert.deepEqual(equationsFor(null, a, b), []);
});
