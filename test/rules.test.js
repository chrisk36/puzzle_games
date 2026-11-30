// Every game's rules file (games/<id>/rules.js) has the shape the shared intro and rulebook
// read: a short intro, tabs in the fixed order, and a phase -> tab map that points at real tabs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GAMES, TAB_ORDER } from '../games/registry.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const STANDARD = TAB_ORDER.map((t) => t.id);
const slug = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const words = (x) =>
  JSON.stringify(x ?? '')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;

for (const g of GAMES) {
  const file = path.join(ROOT, 'games', g.id, 'rules.js');
  if (!fs.existsSync(file)) continue;

  test(`${g.id}: rules file shape`, async () => {
    const rules = (await import(pathToFileURL(file).href)).default;

    // Intro: one sentence, 3–5 bullets, tags. Small enough for one phone screen.
    const { intro } = rules;
    assert.ok(intro && typeof intro.goal === 'string' && intro.goal.length > 10, 'intro.goal');
    assert.ok(intro.goal.length <= 170, `intro.goal is ${intro.goal.length} characters`);
    assert.ok(Array.isArray(intro.bullets) && intro.bullets.length >= 3 && intro.bullets.length <= 5, '3 to 5 bullets');
    for (const b of intro.bullets) assert.ok(typeof b === 'string' && b.length <= 150, `bullet too long: ${b}`);
    assert.ok(words([intro.goal, ...intro.bullets]) <= 110, 'intro too long for one phone screen');
    for (const k of ['players', 'length', 'type']) assert.equal(typeof intro.tags?.[k], 'string', `intro.tags.${k}`);

    // Tabs: the fixed order; game-specific tabs only between Round flow and Actions.
    const ids = rules.tabs.map((t) => t.id);
    assert.equal(new Set(ids).size, ids.length, 'tab ids unique');
    assert.equal(ids[0], 'overview', 'Overview comes first');
    const std = ids.filter((id) => STANDARD.includes(id));
    assert.deepEqual(std, STANDARD.filter((id) => std.includes(id)), 'standard tabs in the fixed order');
    const extra = ids.filter((id) => !STANDARD.includes(id));
    const rank = (x) => STANDARD.indexOf(x);
    for (const id of extra) {
      const i = ids.indexOf(id);
      const before = ids.slice(0, i).filter((x) => STANDARD.includes(x));
      const after = ids.slice(i + 1).filter((x) => STANDARD.includes(x));
      assert.ok(before.every((x) => rank(x) <= rank('round-flow')), `${id} must come after Round flow`);
      assert.ok(after.every((x) => rank(x) >= rank('actions')), `${id} must come before Actions`);
      assert.ok(rules.tabs[i].label, `game-specific tab ${id} needs a label`);
    }

    for (const tab of rules.tabs) {
      assert.ok(tab.sections?.length, `${tab.id} has sections`);
      const secIds = tab.sections.map((s) => s.id || slug(s.heading));
      assert.equal(new Set(secIds).size, secIds.length, `${tab.id}: section ids unique`);
      for (const s of tab.sections) {
        assert.ok(s.heading, `${tab.id}: every section has a heading`);
        assert.ok(s.body || s.steps || s.table || s.example, `${tab.id} / ${s.heading}: empty section`);
        if (s.table) {
          assert.ok(Array.isArray(s.table.rows) && s.table.rows.length, `${tab.id} / ${s.heading}: table rows`);
          if (s.table.head) for (const r of s.table.rows) assert.equal(r.length, s.table.head.length, `${tab.id} / ${s.heading}: row width`);
        }
      }
      assert.ok(words(tab) <= 750, `${tab.id} is ${words(tab)} words: about two phone screens at most`);
    }

    // phaseToTab points at real tabs (and real sections).
    for (const [phase, target] of Object.entries(rules.phaseToTab || {})) {
      const [tabId, secId] = target.split('/');
      const tab = rules.tabs.find((t) => t.id === tabId);
      assert.ok(tab, `phase ${phase} -> unknown tab ${tabId}`);
      if (secId) assert.ok(tab.sections.some((s) => (s.id || slug(s.heading)) === secId), `phase ${phase} -> unknown section ${target}`);
    }
  });
}

test('every game with an engine has its rules, play screen and styles', () => {
  for (const g of GAMES) {
    const dir = path.join(ROOT, 'games', g.id);
    if (!fs.existsSync(path.join(dir, 'engine.js'))) continue;
    for (const f of ['rules.js', 'public/client.js', 'public/client.css']) {
      assert.ok(fs.existsSync(path.join(dir, f)), `${g.id}: missing ${f}`);
    }
  }
});
