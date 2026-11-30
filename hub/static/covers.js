// Box covers for the game plaques and intro pages: each game's own pieces on black, lit from above.
// Only markup lives here. How each cover looks (house tint, material, display face) comes from the
// game's identity file, games/<id>/public/identity.css, scoped to [data-game="<id>"].
// A game without a cover gets its title's initials in its display face.

import { h, raw } from './dom.js';

const SHAPES = {
  circle: '<circle cx="12" cy="12" r="9"/>',
  square: '<rect x="4" y="4" width="16" height="16"/>',
  triangle: '<polygon points="12,3 22,21 2,21"/>',
  diamond: '<polygon points="12,2 22,12 12,22 2,12"/>',
};

const COVERS = {
  // One brass balance, one pan lower than the other.
  'heavy-13': () =>
    h`<div class="cv cv-h13">${raw(`<svg viewBox="0 0 220 150" aria-hidden="true">
      <path class="post" d="M110 26V132M86 132h48"/>
      <g class="beam"><path d="M42 46L178 26"/><circle cx="110" cy="36" r="4"/></g>
      <path class="chain" d="M42 46l-18 46M42 46l18 46M178 26l-18 46M178 26l18 46"/>
      <path class="pan" d="M14 92h56l-6 8H20zM150 72h56l-6 8h-44z"/>
      <rect class="weight" x="28" y="76" width="16" height="16"/><rect class="weight" x="46" y="82" width="12" height="10"/>
    </svg>`)}</div>`,

  // Four index cards fanned out, one covered by a redaction bar.
  'secret-code': () => {
    const cards = [
      ['A', 1, 'yellow', 'circle'],
      ['G', 7, 'green', 'square'],
      ['T', 20, 'blue', 'triangle'],
      ['U', 21, 'purple', 'diamond'],
    ];
    return h`<div class="cv cv-sc">${cards.map(
      ([l, n, c, sh], i) =>
        h`<span class="cv-sc-card c-${c}" style="--i:${i}"><b>${l}</b><small>${n}</small>${raw(`<svg viewBox="0 0 24 24">${SHAPES[sh]}</svg>`)}${
          i === 2 ? h`<i class="cv-sc-redact"></i>` : ''
        }</span>`,
    )}</div>`;
  },

  // Four slate tiles and three chalk operators: an unfinished equation.
  'twenty-or-one': () => {
    const tiles = [
      ['7', 'gold'],
      ['3', 'silver'],
      ['2', 'bronze'],
      ['9', 'dirt'],
    ];
    const ops = ['×', '−', '÷'];
    const seq = [];
    tiles.forEach(([v, suit], i) => {
      seq.push(h`<span class="cv-t1-tile s-${suit}"><b>${v}</b><i></i></span>`);
      if (ops[i]) seq.push(h`<span class="cv-t1-op">${ops[i]}</span>`);
    });
    return h`<div class="cv cv-t1">${seq}<span class="cv-t1-res">= ?</span></div>`;
  },

  // Two steel plates face down inside a crosshair.
  'called-shot': () =>
    h`<div class="cv cv-cs"><span class="cv-cs-plate"></span><span class="cv-cs-plate"></span>
      ${raw(`<svg class="cv-cs-sight" viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="62"/>
        <path d="M80 4v34M80 122v34M4 80h34M122 80h34M74 80h12M80 74v12"/></svg>`)}</div>`,

  // A thin ring with a red dot at twelve o'clock.
  'hold-out': () =>
    h`<div class="cv cv-ho">${raw(`<svg viewBox="0 0 140 140" aria-hidden="true"><circle class="ring" cx="70" cy="70" r="56"/>
      <circle class="dot" cx="70" cy="14" r="4"/></svg>`)}</div>`,

  // Two slips on the table: one struck out, one ringed.
  'lowest-alone': () =>
    h`<div class="cv cv-la"><span class="cv-la-slip struck"><b>2</b></span><span class="cv-la-slip ringed"><b>3</b></span></div>`,
};

const initials = (t) =>
  t
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 3);

/** The cover for a game, as markup. */
export function cover(game) {
  const art = COVERS[game.id] ? COVERS[game.id]() : h`<div class="cv cv-plain"><span>${initials(game.title)}</span></div>`;
  return h`<div class="art" data-game="${game.id}" aria-hidden="true">${art}</div>`;
}
