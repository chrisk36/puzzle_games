// Quick look at a game: opens a room with N players, starts the Main Match, opens the rules
// drawer, and saves screenshots to .scratch/flow/. Prints whether the play screen scrolls and any
// page errors.
//
//   npm start                          (or: ONLY_GAMES=overload PORT=3000 node server.js)
//   node tools/flow.mjs overload 4 1440 900

import fs from 'node:fs';
import { launch, players, openRoom, measure } from './browser.mjs';

const [game = 'hidden-code', n = '3', w = '1440', h = '900'] = process.argv.slice(2);
const out = '.scratch/flow';
fs.mkdirSync(out, { recursive: true });

const names = ['Ana', 'Bo', 'Cy', 'Di', 'Ed', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kai', 'Lu'].slice(0, Number(n));
const browser = await launch();
const [host, ...rest] = await players(browser, names, { width: Number(w), height: Number(h) });
const code = await openRoom(host, rest, game);
console.log(`room ${code}`);
await host.screenshot({ path: `${out}/${game}-1-waiting-room.png` });
await host.click('[data-do="start"]');
await host.waitForSelector('.hud');
await host.waitForTimeout(600);
await host.screenshot({ path: `${out}/${game}-2-play.png` });
console.log('play screen', await measure(host));
await host.click('.hud [data-open-rules]');
await host.waitForSelector('#rules-drawer:not([hidden])');
await host.waitForTimeout(300);
await host.screenshot({ path: `${out}/${game}-3-rules.png` });
console.log('with rules open', await measure(host));
const errors = [host, ...rest].flatMap((p) => p.errors);
console.log(errors.length ? errors.join('\n') : 'no page errors');
console.log(`screenshots in ${out}/`);
await browser.close();
