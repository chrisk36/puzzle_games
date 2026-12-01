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

test('the ledger is the shared ledger in a shared panel, with the shared column heads', () => {
  assert.match(js, /<section class="panel la-side"/);
  assert.match(js, /<div class="ledger-head la-lhead"/);
  assert.match(js, /<ul class="ledger la-ledger">/);
  assert.ok(!/\.la-lhead\s*\{[^}]*(letter-spacing|font|color)/.test(css), 'the ledger head restyles the shared head');
  assert.ok(!/>#</.test(js), 'a column head reads "#"');
});

test('ledger names use the shared name, "(you)" and sub-line styles, untouched', () => {
  // the name in .nm, "(you)" on your own row only, lines under a name in .sub
  assert.match(js, /<span class="who-name" title="\$\{p\.name\}"><span class="nm">\$\{p\.name\}<\/span>\$\{mine \? h`<span class="you">\(you\)<\/span>` : ''\}/);
  assert.match(js, /<span class="sub">\$\{sub\}<\/span>/);
  // the won amount under the winner's name in mono
  assert.match(js, /Wins <span class="num la-gain">\+\$\{res\.number\}<\/span>/);
  // no restyling of the shared name, "(you)" or score
  for (const sel of ['.who-name', '.nm', '.you', '.score']) {
    const re = new RegExp(`\\${sel}\\s*[,{][^}]*\\b(font|color|font-size|font-weight)\\b`);
    assert.ok(!re.test(css), `client.css restyles the shared ${sel}`);
  }
  assert.ok(!/la-ledger > li\.me\s*\{/.test(css), 'your own row has a style of its own');
  assert.ok(!/la-ledger > li\s*\{[^}]*padding/.test(css), 'the ledger rows add padding of their own');
});

test('result headings in display caps have no full stop', () => {
  assert.match(js, /`\$\{nameOf\(res\.winner\)\} \$\{res\.winner === ctx\.you \? 'win' : 'wins'\}`/);
  assert.match(js, /: 'No winner';/);
});

test('names under the count fall back to seat numbers instead of being cut short', () => {
  // every name in the count carries the seat number that stands in for it
  assert.match(js, /<span class="la-nm">\$\{nameOf\(id\)\}<\/span><span class="la-sn">\$\{pad2\(seatNo\.get\(id\)\)\}<\/span>/);
  assert.match(js, /classList\.toggle\('by-seat', over\)/);
  assert.match(css, /\.la-line\.by-seat \.la-nm\s*\{\s*display: none;/);
  assert.match(css, /\.la-line\.by-seat \.la-sn\s*\{\s*display: inline;/);
  // measured at the weight the names end on, so a name bolded by the stamp never overflows
  assert.match(css, /\.la-line\.la-measure \.la-names li\s*\{\s*font-weight: 600 !important;/);
});

test('the hand sits on the same eight columns as the count', () => {
  const grid = (sel) => new RegExp(`${sel.replace(/\./g, '\\.')} \\{[^}]*grid-template-columns: repeat\\(8, minmax\\(0, 1fr\\)\\)`);
  assert.match(css, grid('.g-lowest-alone .la-hand'));
  assert.match(css, grid('.g-lowest-alone .la-line'));
});
