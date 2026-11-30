// Randomness for game engines. Engines take an `rng` (a function returning a float in [0, 1)),
// so tests can pass a seeded one. The server passes cryptoRandom.

import crypto from 'node:crypto';

/** Uniform float in [0, 1) from the OS's secure generator. */
export const cryptoRandom = () => crypto.randomBytes(6).readUIntBE(0, 6) / 2 ** 48;

/** Small seeded generator for reproducible tests. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [0, n). */
export const randInt = (rng, n) => Math.floor(rng() * n);

/** Shuffle in place (Fisher–Yates) and return the array. */
export function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
