// Browser helpers for checking the site by hand or from an agent: one browser context per player,
// a room opened from a game's intro, everyone else joining by code. Uses playwright-core with the
// system's Google Chrome (no browser download).
//
//   import { launch, players, openRoom, measure } from './tools/browser.mjs';
//   const browser = await launch();
//   const [host, ...rest] = await players(browser, ['Ana', 'Bo', 'Cy'], { width: 1440, height: 900 });
//   const code = await openRoom(host, rest, 'overload');   // waiting room, everyone seated
//   await host.click('[data-do="start"]');
//   console.log(await measure(host));                        // { scrollHeight, innerHeight, scrolls }

import { chromium } from 'playwright-core';

export const BASE = process.env.BASE || 'http://localhost:3000';
export const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export function launch(opts = {}) {
  return chromium.launch({ executablePath: CHROME, headless: true, ...opts });
}

/** One page per name, each in its own context with that name saved; page errors are collected. */
export async function players(browser, names, { width = 1440, height = 900 } = {}) {
  const pages = [];
  for (const name of names) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/favicon|fonts\.g/.test(m.text()) && page.errors.push(`${name}: ${m.text()}`));
    await page.addInitScript((n) => localStorage.setItem('hub.username', n), name);
    pages.push(page);
  }
  return pages;
}

/** The host opens a new room for `game`; the others join by its code. Returns the code. */
export async function openRoom(host, others, game) {
  await host.goto(`${BASE}/games/${game}`, { waitUntil: 'load' });
  await host.click('[data-do="new"]');
  await host.waitForURL(/\/room\/[A-Z]{4}$/);
  const code = host.url().slice(-4);
  for (const p of others) await p.goto(`${BASE}/room/${code}`, { waitUntil: 'load' });
  await host.waitForFunction((n) => document.querySelectorAll('.seats .seat:not(.empty)').length === n, others.length + 1);
  return code;
}

/** Does the page scroll? (During play nothing may: scrollHeight must equal innerHeight.) */
export function measure(page) {
  return page.evaluate(() => {
    const scrollHeight = document.scrollingElement.scrollHeight;
    return { scrollHeight, innerHeight, scrolls: scrollHeight > innerHeight };
  });
}
