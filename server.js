// The hub: one Node process, one HTTP server, one Socket.IO endpoint.
//
//   /                      home: name, join by code, game cards, open rooms
//   /games/<id>            a game's intro (New game, Join game, Full rules)
//   /games/<id>/rules      the game's full rulebook (#<tab> or #<tab>/<section> deep links)
//   /room/<CODE>           a room: waiting room, then the Main Match, then results
//   /api/rooms…            create a room, look one up, list open rooms (lib/rooms.js)
//   /socket.io             real-time channel for every room
//   /healthz               status and live player counts
//
// Every page is the same shell (hub/index.html); hub/static/app.js renders the route. Unknown
// URLs get the shell with a 404 status. Games plug in through games/registry.js and
// games/<id>/engine.js; see README.md.
//
// Run: npm start   (then open http://localhost:3000)

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { GAMES, TAB_ORDER } from './games/registry.js';
import { createRooms } from './lib/rooms.js';
import { realClock } from './lib/clock.js';
import { cryptoRandom } from './lib/random.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HUB = path.join(__dirname, 'hub');
const GAMES_DIR = path.join(__dirname, 'games');

/** Paths that used to be pages before the rework; they now land on the home page. */
const RETIRED = ['/devils-plan', '/devils-plan/season-3', '/christians-games', '/about'];

/** Is `pathname` one of the hub's own pages? (`ids`: the games that exist.) */
export function isHubRoute(pathname, ids = new Set(GAMES.map((g) => g.id))) {
  if (pathname === '/') return true;
  let m = pathname.match(/^\/games\/([a-z0-9-]+)(\/rules)?$/);
  if (m) return ids.has(m[1]);
  m = pathname.match(/^\/room\/([A-Z]{4})$/);
  return !!m;
}

/** Catch registry mistakes at startup instead of as broken pages. */
export function checkRegistry() {
  const problems = [];
  const seen = new Set();
  for (const g of GAMES) {
    if (!/^[a-z0-9-]+$/.test(g.id)) problems.push(`"${g.id}": ids are lowercase letters, digits and dashes`);
    if (seen.has(g.id)) problems.push(`duplicate game id "${g.id}"`);
    seen.add(g.id);
    if (!(g.minPlayers >= 1 && g.maxPlayers >= g.minPlayers)) problems.push(`${g.id}: bad player counts`);
    for (const s of g.settings || []) {
      if (!(s.min <= s.default && s.default <= s.max)) problems.push(`${g.id}: setting "${s.id}" default out of range`);
    }
  }
  if (problems.length) throw new Error(`games/registry.js: ${problems.join('; ')}`);
}

/**
 * Load every game that has an engine. Games without one show as "Coming soon".
 * ONLY_GAMES=overload,hidden-code (development) loads just those.
 */
async function loadEngines(only = process.env.ONLY_GAMES) {
  const pick = only ? new Set(only.split(',').map((s) => s.trim())) : null;
  const engines = new Map();
  for (const meta of GAMES) {
    if (pick && !pick.has(meta.id)) continue;
    const file = path.join(GAMES_DIR, meta.id, 'engine.js');
    if (!fs.existsSync(file)) continue;
    const mod = await import(pathToFileURL(file).href);
    if (typeof mod.createMatch !== 'function') throw new Error(`games/${meta.id}/engine.js must export createMatch()`);
    engines.set(meta.id, { meta, createMatch: mod.createMatch });
  }
  return engines;
}

export async function createHub({ clock = realClock, rng = cryptoRandom, timing } = {}) {
  checkRegistry();
  const app = express();
  app.disable('x-powered-by');
  app.set('strict routing', true);
  const server = http.createServer(app);
  const started = Date.now();
  const engines = await loadEngines();
  const rooms = createRooms({ server, games: engines, clock, rng, timing });

  app.get('/healthz', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const h = rooms.health();
    res.json({ ok: true, uptimeSeconds: Math.round((Date.now() - started) / 1000), rooms: h.rooms, games: h.games });
  });
  app.use('/api', rooms.api);

  // ---- static files --------------------------------------------------------------------------
  const noCache = {
    index: false,
    setHeaders(res, file) {
      if (/\.(html|js|css|svg)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
    },
  };
  const sendModule = (file) => (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/javascript').sendFile(file);
  };
  app.get('/static/registry.js', sendModule(path.join(GAMES_DIR, 'registry.js')));
  for (const g of GAMES) {
    const dir = path.join(GAMES_DIR, g.id);
    if (fs.existsSync(path.join(dir, 'rules.js'))) app.get(`/static/games/${g.id}/rules.js`, sendModule(path.join(dir, 'rules.js')));
    app.use(`/static/games/${g.id}`, express.static(path.join(dir, 'public'), noCache));
  }
  app.use('/static', express.static(path.join(HUB, 'static'), noCache));
  app.use('/static', (_req, res) => res.status(404).type('text').send('Not found'));

  // ---- old links ------------------------------------------------------------------------------
  // The browser keeps any #ABCD on a redirect, and the intro page forwards it to that room.
  for (const g of GAMES) {
    for (const alias of g.aliases || []) {
      app.get([alias, `${alias}/`], (req, res) => res.redirect(301, `/games/${g.id}${queryOf(req)}`));
      app.get([`${alias}/rules`, `${alias}/rules/`], (req, res) => res.redirect(301, `/games/${g.id}/rules${queryOf(req)}`));
    }
  }
  for (const p of RETIRED) app.get([p, `${p}/`], (req, res) => res.redirect(301, `/${queryOf(req)}`));
  app.get('/index.html', (_req, res) => res.redirect(301, '/'));
  app.get('/favicon.ico', (_req, res) => res.status(204).end()); // the page declares its own icon

  // ---- pages ------------------------------------------------------------------------------------
  const ids = new Set(GAMES.map((g) => g.id));
  const shell = path.join(HUB, 'index.html');
  app.use((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).type('text').send('Not found');
    const p = req.path;
    // Canonical forms: no trailing slash, room codes in capitals.
    const canon = p.replace(/(.)\/+$/, '$1').replace(/^\/room\/([A-Za-z]{4})$/, (_m, c) => `/room/${c.toUpperCase()}`);
    if (canon !== p && isHubRoute(canon, ids)) return res.redirect(301, canon + queryOf(req));
    res.setHeader('Cache-Control', 'no-cache');
    res.status(isHubRoute(p, ids) ? 200 : 404).sendFile(shell);
  });

  return {
    app,
    server,
    rooms,
    engines,
    async close() {
      await rooms.close();
      await new Promise((resolve) => (server.listening ? server.close(() => resolve()) : resolve()));
    },
  };
}

function queryOf(req) {
  const i = req.originalUrl.indexOf('?');
  return i === -1 ? '' : req.originalUrl.slice(i);
}

export { TAB_ORDER };

// Run directly: `node server.js`
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT) || 3000;
  const hub = await createHub();
  hub.server.listen(port, '0.0.0.0', () => console.log(`Parlor listening on http://localhost:${port}`));
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, async () => {
      await hub.close();
      process.exit(0);
    });
  }
}
