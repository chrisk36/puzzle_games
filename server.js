// The hub: one Node process, one HTTP server. Serves the hub pages and mounts every live game
// from games/registry.js under its own path prefix. Each game owns its routes and its real-time
// channel under that prefix (Heavy 13: Server-Sent Events, Secret Code: Socket.IO), so games
// never see each other's traffic and each keeps its own in-memory state.
//
// Run: npm start   (then open http://localhost:3000)

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { SECTIONS, GAMES } from './games/registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HUB = path.join(__dirname, 'hub');
const REGISTRY_DIR = path.join(__dirname, 'games');

/** Every URL the hub page itself answers (the browser renders the right view). */
export function hubRoutes() {
  const routes = new Set(['/', '/about']);
  for (const s of SECTIONS) {
    routes.add(s.path);
    for (const sub of s.subsections) routes.add(sub.path);
  }
  return routes;
}

/** Catch registry mistakes at startup instead of as broken links. */
export function checkRegistry() {
  const problems = [];
  const sections = new Map(SECTIONS.map((s) => [s.id, s]));
  const seen = new Set();
  for (const g of GAMES) {
    if (seen.has(g.id)) problems.push(`duplicate game id "${g.id}"`);
    seen.add(g.id);
    const s = sections.get(g.section);
    if (!s) {
      problems.push(`${g.id}: unknown section "${g.section}"`);
      continue;
    }
    const sub = g.subsection ? s.subsections.find((x) => x.id === g.subsection) : null;
    if (g.subsection && !sub) problems.push(`${g.id}: unknown subsection "${g.subsection}"`);
    const expected = `${sub ? sub.path : s.path}/${g.id}`;
    if (g.path !== expected) problems.push(`${g.id}: path should be "${expected}"`);
    if (!['live', 'coming-soon'].includes(g.status)) problems.push(`${g.id}: unknown status "${g.status}"`);
  }
  if (problems.length) throw new Error(`games/registry.js: ${problems.join('; ')}`);
}

export async function createHub({ env = process.env } = {}) {
  checkRegistry();
  const app = express();
  app.disable('x-powered-by');
  app.set('strict routing', true);
  const server = http.createServer(app);
  const started = Date.now();

  // ---- games ----------------------------------------------------------------
  const mounted = [];
  for (const g of GAMES.filter((x) => x.status === 'live')) {
    const mod = await import(pathToFileURL(path.join(REGISTRY_DIR, g.entry)).href);
    const game = mod.attach(server, g.path, { env });
    mounted.push({ entry: g, game });
  }

  app.get('/healthz', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      uptimeSeconds: Math.round((Date.now() - started) / 1000),
      games: Object.fromEntries(mounted.map(({ entry, game }) => [entry.id, game.health ? game.health() : {}])),
    });
  });

  // ---- hub assets -------------------------------------------------------------
  const noCache = {
    setHeaders(res, file) {
      if (/\.(html|js|css)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
    },
  };
  app.get('/static/registry.js', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/javascript').sendFile(path.join(REGISTRY_DIR, 'registry.js'));
  });
  app.use('/static', express.static(path.join(HUB, 'static'), { ...noCache, index: false, fallthrough: true }));

  // ---- old links ------------------------------------------------------------------
  // Paths people may have bookmarked before the hub; the browser keeps any #ROOM on redirect.
  for (const g of GAMES) {
    for (const alias of g.aliases || []) {
      app.get([alias, `${alias}/`], (req, res) => res.redirect(301, g.path + queryOf(req)));
    }
  }
  app.get('/index.html', (_req, res) => res.redirect(301, '/'));
  app.get('/favicon.ico', (_req, res) => res.status(204).end()); // pages declare their own icons

  for (const { entry, game } of mounted) {
    // Canonical game URL has no trailing slash (matches invite links like /…/heavy-13#ABCD).
    app.get(`${entry.path}/`, (req, res) => res.redirect(301, entry.path + queryOf(req)));
    app.use(entry.path, game.handle);
  }

  // ---- hub pages --------------------------------------------------------------------
  const routes = hubRoutes();
  const shell = path.join(HUB, 'index.html');
  app.use((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).type('text').send('Not found');
    const p = req.path;
    if (p.length > 1 && p.endsWith('/') && routes.has(p.replace(/\/+$/, ''))) {
      return res.redirect(301, p.replace(/\/+$/, '') + queryOf(req));
    }
    res.setHeader('Cache-Control', 'no-cache');
    // Unknown URLs get the same page with a 404 status; the page shows the in-theme 404.
    res.status(routes.has(p) ? 200 : 404).sendFile(shell);
  });

  return {
    app,
    server,
    games: Object.fromEntries(mounted.map(({ entry, game }) => [entry.id, game])),
    async close() {
      for (const { game } of mounted) await game.close?.();
      await new Promise((resolve) => (server.listening ? server.close(() => resolve()) : resolve()));
    },
  };
}

function queryOf(req) {
  const i = req.originalUrl.indexOf('?');
  return i === -1 ? '' : req.originalUrl.slice(i);
}

// Run directly: `node server.js`
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT) || 3000;
  const hub = await createHub();
  hub.server.listen(port, '0.0.0.0', () => console.log(`Game hub listening on http://localhost:${port}`));
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, async () => {
      await hub.close();
      process.exit(0);
    });
  }
}
