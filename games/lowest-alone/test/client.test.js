// Lowest Alone play screen: static checks on its styles and script. The theme's old alias names
// are never used, nothing outside the identity file sets a colour or a gradient, and every
// variable the play screen reads is defined (theme, shared components, identity, or inline).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = read('games/lowest-alone/public/client.css');
const js = read('games/lowest-alone/public/client.js');
const identity = read('games/lowest-alone/public/identity.css');
const shared = read('hub/static/theme.css') + read('hub/static/ui.css') + read('hub/static/hub.css');

const ALIASES = ['ink', 'raised', 'raised-2', 'line', 'text', 'muted', 'amber', 'on-amber', 'blue', 'good', 'bad', 'head', 'body', 'mono', 'r-sm', 'r', 'r-lg'];
const used = (text) => new Set([...text.matchAll(/var\(\s*--([\w-]+)/g)].map((m) => m[1]));
const defined = (text) => new Set([...text.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]));

test('no old alias tokens in the play screen', () => {
  for (const [name, text] of [['client.css', css], ['client.js', js]]) {
    for (const v of used(text)) assert.ok(!ALIASES.includes(v), `${name} uses the alias --${v}`);
  }
});

test('every variable the play screen reads is defined', () => {
  const known = new Set([...defined(shared), ...defined(identity), ...defined(css), ...defined(js)]);
  for (const v of used(css)) assert.ok(known.has(v), `client.css reads --${v}, which is never defined`);
});

test('no gradients and no colour functions outside the identity file', () => {
  assert.ok(!/gradient\(/.test(css), 'client.css has a gradient');
  assert.ok(!/\b(rgba?|hsla?|color-mix)\(/.test(css), 'client.css builds a colour of its own');
  assert.ok(!/\b(rgba?|hsla?|color-mix)\(/.test(js), 'client.js builds a colour of its own');
});

test('no emoji in the play screen', () => {
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  assert.ok(!EMOJI.test(css) && !EMOJI.test(js));
});
