// Builds a screenshot gallery page: <dir>/index.html from <dir>/<area>/*.png and each area's
// captions.json ([{ file, caption }]), in site order. The workflows in .claude/workflows/ capture
// into .scratch/gallery/<area>/.
//
//   node tools/gallery.mjs [.scratch/gallery] && open .scratch/gallery/index.html

import fs from 'node:fs';
import path from 'node:path';

const here = path.resolve(process.argv[2] || '.scratch/gallery');
const ORDER = [
  ['site', 'The site'],
  ['overload', 'Overload'],
  ['hidden-code', 'Hidden Code'],
  ['twenty-or-one', 'Twenty or One'],
  ['called-shot', 'Called Shot'],
  ['hold-out', 'Hold Out'],
  ['lowest-alone', 'Lowest Alone'],
];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Any other area folders (a new game) come after the known ones.
const extra = fs.existsSync(here)
  ? fs
      .readdirSync(here)
      .filter((d) => fs.statSync(path.join(here, d)).isDirectory() && !ORDER.some(([id]) => id === d))
      .sort()
      .map((d) => [d, d.replace(/-/g, ' ')])
  : [];
const sections = [];
for (const [id, title] of [...ORDER, ...extra]) {
  const dir = path.join(here, id);
  if (!fs.existsSync(dir)) continue;
  let caps = [];
  try {
    caps = JSON.parse(fs.readFileSync(path.join(dir, 'captions.json'), 'utf8'));
  } catch {
    /* no captions */
  }
  const byFile = new Map(caps.map((c) => [c.file, c.caption]));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  const shots = files.map((f) => {
    const label = f.replace(/\.png$/, '').replace(/^\d+-/, '').replace(/-/g, ' ');
    return `<figure id="${id}-${esc(f)}"><a href="${id}/${esc(f)}" target="_blank"><img src="${id}/${esc(f)}" loading="lazy" alt="${esc(label)}"></a>
      <figcaption><b>${esc(label)}</b>${byFile.get(f) ? ` ${esc(byFile.get(f))}` : ''}</figcaption></figure>`;
  });
  sections.push({ id, title, count: files.length, html: shots.join('\n') });
}

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Parlor screenshots</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0a0a0b; color: #e6e6ea; font: 15px/1.5 Inter, system-ui, sans-serif; }
  header { position: sticky; top: 0; z-index: 2; background: #131315; border-bottom: 1px solid #34343a; padding: 12px 24px; display: flex; gap: 18px; flex-wrap: wrap; align-items: baseline; }
  header h1 { margin: 0 12px 0 0; font-size: 16px; letter-spacing: .14em; text-transform: uppercase; }
  header a { color: #c9c9cf; text-decoration: none; } header a:hover { color: #fff; }
  section { padding: 28px 24px 8px; max-width: 1500px; margin: 0 auto; }
  h2 { font-size: 22px; letter-spacing: .08em; text-transform: uppercase; margin: 0 0 16px; border-bottom: 1px solid #34343a; padding-bottom: 8px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(560px, 1fr)); gap: 22px; }
  figure { margin: 0; } img { width: 100%; display: block; border: 1px solid #34343a; border-radius: 4px; }
  figcaption { margin-top: 6px; color: #a6a6ae; font-size: 14px; } figcaption b { color: #f5f4f2; text-transform: capitalize; margin-right: 6px; }
</style></head><body>
<header><h1>Parlor screenshots</h1>${sections.map((s) => `<a href="#${s.id}">${esc(s.title)} (${s.count})</a>`).join('')}</header>
${sections.map((s) => `<section id="${s.id}"><h2>${esc(s.title)}</h2><div class="grid">${s.html}</div></section>`).join('\n')}
</body></html>`;
fs.writeFileSync(path.join(here, 'index.html'), html);
console.log(`${path.join(here, 'index.html')}: ${sections.map((s) => `${s.id} ${s.count}`).join(', ')}`);
