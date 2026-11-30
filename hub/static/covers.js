// Box covers for the game plaques, intros and waiting rooms: each game's own pieces in its own room,
// lit from above. Only markup lives here. Colours, materials and type come from the game's identity
// file, games/<id>/public/identity.css, scoped to [data-game="<id>"] (the .art frame reads
// --cover-bg and --cover-pool from it). A game without a cover gets its initials in its own face.

import { h, raw } from './dom.js';

const SHAPES = {
  circle: '<circle cx="12" cy="12" r="9"/>',
  square: '<rect x="4" y="4" width="16" height="16"/>',
  triangle: '<polygon points="12,3 22,21 2,21"/>',
  diamond: '<polygon points="12,2 22,12 12,22 2,12"/>',
};

/** A graduated rule: a long tick every 5, a mid tick every other unit. */
function ruler(x0, y, n, step, up = true) {
  let d = '';
  for (let i = 0; i <= n; i++) {
    const len = i % 5 === 0 ? 12 : i % 1 === 0 && i % 2 === 0 ? 7 : 4;
    const x = x0 + i * step;
    d += `M${x} ${y}v${up ? -len : len}`;
  }
  return d;
}

const COVERS = {
  // The game's three scales (red, blue, green), each a pile of weights; the green one sits a point
  // under the 13 line. Brass posts and pans on a graduated bench.
  'heavy-13': () => {
    const scales = [
      ['red', [4, 1]],
      ['blue', [3]],
      ['green', [6, 5, 1]],
    ];
    const unit = 7; // px per point, so the 13 line is at the same height over every pan
    return h`<div class="cv cv-h13" style="--unit:${unit}px">
      <span class="cv-h13-line"><b>13</b></span>
      ${scales.map(
        ([c, ws]) => h`<span class="cv-h13-scale">
          <span class="cv-h13-pile">${ws.map((w) => h`<i class="${c}" style="height:${w * unit}px">${w > 1 ? w : ''}</i>`)}</span>
          <span class="cv-h13-pan"></span><span class="cv-h13-post"></span></span>`,
      )}
      ${raw(`<svg class="cv-h13-bench" viewBox="0 0 240 14" aria-hidden="true"><path d="M0 1.5H240${ruler(0, 1.5, 40, 6, false)}"/></svg>`)}
    </div>`;
  },

  // A slice of the board: twelve of the 26 cards, four of them picked.
  'secret-code': () => {
    const board = [
      ['A', 1, 'yellow', 'circle'],
      ['B', 2, 'blue', 'triangle'],
      ['C', 3, 'white', 'square'],
      ['D', 4, 'green', 'diamond', true],
      ['E', 5, 'purple', 'circle'],
      ['F', 6, 'yellow', 'square'],
      ['G', 7, 'green', 'triangle'],
      ['H', 8, 'purple', 'diamond', true],
      ['I', 9, 'white', 'circle'],
      ['J', 10, 'blue', 'square', true],
      ['K', 11, 'yellow', 'triangle'],
      ['L', 12, 'blue', 'circle', true],
    ];
    return h`<div class="cv cv-sc">${board.map(
      ([l, n, c, sh, picked]) =>
        h`<span class="cv-sc-card c-${c} ${picked ? 'picked' : ''}"><b>${l}</b><small>${n}</small>${raw(`<svg viewBox="0 0 24 24">${SHAPES[sh]}</svg>`)}</span>`,
    )}</div>`;
  },

  // Slate tiles and chalk operators on ruled chalk lines: an equation that ends "= ?".
  'twenty-or-one': () => {
    const tiles = [
      ['7', 'gold', 'G'],
      ['3', 'silver', 'S'],
      ['2', 'bronze', 'B'],
      ['9', 'dirt', 'D'],
    ];
    const ops = ['×', '−', '÷'];
    const seq = [];
    tiles.forEach(([v, suit, mark], i) => {
      seq.push(h`<span class="cv-t1-tile s-${suit}"><b>${v}</b><i>${mark}</i></span>`);
      if (ops[i]) seq.push(h`<span class="cv-t1-op">${ops[i]}</span>`);
    });
    return h`<div class="cv cv-t1"><span class="cv-t1-eq">${seq}<span class="cv-t1-res">= ?</span></span>
      ${raw(`<svg class="cv-t1-rule" viewBox="0 0 300 10" preserveAspectRatio="none" aria-hidden="true"><path d="M4 5.2C60 3.6 110 6.4 170 4.8S260 3.9 296 5.4"/></svg>`)}</div>`;
  },

  // Two steel plates face down inside a crosshair, range ticks on the cross.
  'called-shot': () => {
    let ticks = '';
    for (let i = -5; i <= 5; i++) {
      if (i === 0) continue;
      const len = i % 5 === 0 ? 8 : 4;
      ticks += `M${90 + i * 12} ${80 - len}v${2 * len}M${90 - len} ${80 + i * 12}h${2 * len}`;
    }
    return h`<div class="cv cv-cs"><span class="cv-cs-plate"></span><span class="cv-cs-plate"></span>
      ${raw(`<svg class="cv-cs-sight" viewBox="0 0 180 160" aria-hidden="true"><circle cx="90" cy="80" r="66"/>
        <path d="M90 0v38M90 122v38M10 80h38M132 80h38"/><path class="ticks" d="${ticks}"/>
        <path class="corner" d="M14 14h14M14 14v14M166 14h-14M166 14v14M14 146h14M14 146v-14M166 146h-14M166 146v-14"/></svg>`)}</div>`;
  },

  // An empty room: one thin ring, a red dot at twelve o'clock.
  'hold-out': () =>
    h`<div class="cv cv-ho">${raw(`<svg viewBox="0 0 160 160" aria-hidden="true">
      <circle class="echo" cx="80" cy="80" r="74"/><circle class="ring" cx="80" cy="80" r="60"/>
      <circle class="dot" cx="80" cy="20" r="4"/></svg>`)}<b class="cv-ho-clock">00.0</b></div>`,

  // Two slips on the table: one struck out, one stamped.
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
