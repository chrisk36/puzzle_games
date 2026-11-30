// The site as a whole: pages, redirects for old links, static files, health, branding.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHub, isHubRoute } from '../server.js';
import { GAMES, SITE } from '../games/registry.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

async function startHub() {
  const hub = await createHub();
  await new Promise((r) => hub.server.listen(0, r));
  hub.url = `http://localhost:${hub.server.address().port}`;
  return hub;
}
const get = (hub, p, opts = {}) => fetch(hub.url + p, { redirect: 'manual', ...opts });

describe('site', () => {
  let hub;
  before(async () => (hub = await startHub()));
  after(() => hub.close());

  test('every page answers with the shell, which carries the footer line', async () => {
    const pages = ['/', '/room/ABCD', ...GAMES.flatMap((g) => [`/games/${g.id}`, `/games/${g.id}/rules`])];
    for (const p of pages) {
      const r = await get(hub, p);
      assert.equal(r.status, 200, p);
      const html = await r.text();
      assert.match(html, /<title>Parlor<\/title>/, p);
      assert.ok(html.includes(SITE.footer), `${p}: footer line`);
      assert.ok(html.includes('/static/app.js'), p);
    }
  });

  test('unknown URLs get the shell with a 404 status', async () => {
    for (const p of ['/nope', '/games/nope', '/games/overload/nope', '/room/ABC', '/room/AB12', '/static/nope.js']) {
      const r = await get(hub, p);
      assert.equal(r.status, 404, p);
    }
    assert.equal((await get(hub, '/api/nope')).status, 404);
    assert.equal((await fetch(hub.url + '/', { method: 'POST' })).status, 404);
  });

  test('canonical URLs: no trailing slash, room codes in capitals', async () => {
    const cases = [
      ['/games/overload/', '/games/overload'],
      ['/games/overload/rules/', '/games/overload/rules'],
      ['/room/abcd', '/room/ABCD'],
      ['/room/abcd/', '/room/ABCD'],
      ['/index.html', '/'],
    ];
    for (const [from, to] of cases) {
      const r = await get(hub, from);
      assert.equal(r.status, 301, from);
      assert.equal(r.headers.get('location'), to, from);
    }
  });

  test('old links redirect: game pages to their intros, retired pages home, queries kept', async () => {
    const cases = [
      ['/games/heavy-13', '/games/overload'],
      ['/games/heavy-13/rules', '/games/overload/rules'],
      ['/games/secret-code/', '/games/hidden-code'],
      ['/devils-plan/season-3/heavy-13', '/games/overload'],
      ['/devils-plan/season-3/secret-code/', '/games/hidden-code'],
      ['/heavy-13', '/games/overload'],
      ['/heavy13?x=1', '/games/overload?x=1'],
      ['/secretcode', '/games/hidden-code'],
      ['/secret-code/', '/games/hidden-code'],
      ['/devils-plan', '/'],
      ['/devils-plan/season-3', '/'],
      ['/christians-games', '/'],
      ['/about', '/'],
    ];
    for (const [from, to] of cases) {
      const r = await get(hub, from);
      assert.equal(r.status, 301, from);
      assert.equal(r.headers.get('location'), to, from);
    }
  });

  test('static files: the app, the registry, game files, and the Socket.IO client', async () => {
    for (const p of ['/static/app.js', '/static/ui.css', '/static/hub.css', '/static/kit.js', '/static/registry.js', '/socket.io/socket.io.min.js']) {
      assert.equal((await get(hub, p)).status, 200, p);
    }
    const reg = await (await get(hub, '/static/registry.js')).text();
    assert.match(reg, /export const GAMES/);
    for (const g of GAMES) {
      if (!fs.existsSync(path.join(ROOT, 'games', g.id, 'engine.js'))) continue;
      for (const f of ['rules.js', 'client.js', 'client.css']) {
        assert.equal((await get(hub, `/static/games/${g.id}/${f}`)).status, 200, `${g.id}/${f}`);
      }
    }
    // The engine itself is never served.
    assert.equal((await get(hub, '/static/games/overload/engine.js')).status, 404);
  });

  test('/healthz lists every game that has an engine', async () => {
    const r = await (await get(hub, '/healthz')).json();
    assert.equal(r.ok, true);
    for (const id of hub.engines.keys()) assert.equal(r.games[id].summary, 'Nobody playing right now');
  });

  test('isHubRoute', () => {
    assert.equal(isHubRoute('/'), true);
    assert.equal(isHubRoute('/games/overload'), true);
    assert.equal(isHubRoute('/games/overload/rules'), true);
    assert.equal(isHubRoute('/games/nope'), false);
    assert.equal(isHubRoute('/room/ABCD'), true);
    assert.equal(isHubRoute('/room/abcd'), false);
  });
});

test('no owner branding; the show is credited only on its fan versions', () => {
  const files = [
    'hub/index.html',
    ...fs.readdirSync(path.join(ROOT, 'hub/static')).map((f) => `hub/static/${f}`),
    ...GAMES.flatMap((g) => ['rules.js', 'public/client.js', 'public/client.css'].map((f) => `games/${g.id}/${f}`)),
  ].filter((f) => fs.existsSync(path.join(ROOT, f)));
  for (const f of files) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const bad of [/christian/i, /devil'?s plan/i, /\bTEO\b/]) {
      assert.ok(!bad.test(text), `${f} mentions ${bad}`);
    }
  }
  const registry = fs.readFileSync(path.join(ROOT, 'games/registry.js'), 'utf8');
  assert.ok(!/christian/i.test(registry));
  // Credit lines only on the two fan versions; never on the original games.
  const credited = GAMES.filter((g) => g.credit).map((g) => g.id);
  assert.deepEqual(credited, ['overload', 'hidden-code']);
  for (const line of registry.split('\n')) {
    if (/devil'?s plan/i.test(line)) assert.match(line, /^\s*credit:/, `registry mentions the show outside a credit: ${line.trim()}`);
  }
});

test('theme: colours are defined only in the theme file and each game identity file', () => {
  const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi;
  const files = [
    ...fs.readdirSync(path.join(ROOT, 'hub/static')).map((f) => `hub/static/${f}`),
    ...GAMES.flatMap((g) => {
      const dir = path.join(ROOT, 'games', g.id, 'public');
      return fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => `games/${g.id}/public/${f}`) : [];
    }),
  ].filter((f) => /\.(css|js)$/.test(f) && !/(^|\/)(theme|identity)\.css$/.test(f));
  for (const f of files) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const hits = (text.match(HEX) || []).filter((h) => !/^#[0-9a-f]{3,4}$/i.test(h) || /\.css$/.test(f));
    assert.deepEqual(hits, [], `${f} has hard-coded colours`);
  }
  // Identity files only set variables and draw covers; they never restyle shared components.
  for (const g of GAMES) {
    const file = path.join(ROOT, 'games', g.id, 'public', 'identity.css');
    if (!fs.existsSync(file)) continue;
    const css = fs.readFileSync(file, 'utf8');
    assert.match(css, new RegExp(`\\[data-game='${g.id}'\\]`), `${g.id}: identity scoped to its [data-game]`);
    for (const shared of ['.btn', '.hud', '.drawer', '.ledger', '.results', '.rb-', '.timer', '.input']) {
      assert.ok(!css.includes(shared), `${g.id}/identity.css must not style ${shared}`);
    }
  }
});
