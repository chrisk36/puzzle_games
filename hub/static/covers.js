// Box covers for the game cards and intro pages: each one is drawn from the game's own pieces
// (flat shapes, no images). A game without a cover gets its initials.

import { h, raw } from './dom.js';

const SHAPES = {
  circle: '<circle cx="12" cy="12" r="9"/>',
  square: '<rect x="4" y="4" width="16" height="16"/>',
  triangle: '<polygon points="12,3 22,21 2,21"/>',
  diamond: '<polygon points="12,2 22,12 12,22 2,12"/>',
};

const COVERS = {
  // Three scales, one a single point short of 13. Weights are drawn to scale: 7px a point.
  'heavy-13': () => {
    const scales = [
      ['red', [4, 1]],
      ['blue', [3]],
      ['green', [6, 5, 1]],
    ];
    return h`<div class="cv cv-h13">
      <span class="cv-h13-line"><b>13</b></span>
      ${scales.map(
        ([c, ws]) => h`<span class="cv-h13-scale">
          <span class="cv-h13-pile">${ws.map((w) => h`<i class="${c}" style="height:${w * 7}px">${w > 1 ? w : ''}</i>`)}</span>
          <span class="cv-h13-pan"></span><span class="cv-h13-post"></span></span>`,
      )}</div>`;
  },

  // Four cards picked out of the 26: a guess in progress.
  'secret-code': () => {
    const cards = [
      ['A', 1, 'yellow', 'circle'],
      ['G', 7, 'green', 'square'],
      ['T', 20, 'blue', 'triangle'],
      ['U', 21, 'purple', 'diamond'],
    ];
    return h`<div class="cv cv-sc">${cards.map(
      ([l, n, c, sh]) => h`<span class="cv-sc-card c-${c}"><b>${l}</b><small>${n}</small>${raw(`<svg viewBox="0 0 24 24">${SHAPES[sh]}</svg>`)}</span>`,
    )}</div>`;
  },

  // 7 × 3 − 2 ÷ 2 = 20
  'twenty-or-one': () => {
    const seq = ['7', '×', '3', '−', '2', '÷', '2'];
    return h`<div class="cv cv-t1"><span class="cv-t1-eq">${seq.map((x, i) =>
      i % 2 ? h`<i class="op">${x}</i>` : h`<span class="pc sm">${x}</span>`,
    )}</span><span class="cv-t1-res"><b>= 20</b></span></div>`;
  },

  // A called hand: the sights on a pair of eights.
  'called-shot': () =>
    h`<div class="cv cv-cs"><span class="cv-cs-hand"><span class="pc">8</span><span class="pc">8</span></span>
      ${raw(`<svg class="cv-cs-sight" viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="66"/>
        <path d="M80 2v24M80 134v24M2 80h24M134 80h24"/></svg>`)}
      <span class="cv-cs-call">8 pair</span></div>`,

  // The button, still held: the round clock reads 12.4 s.
  'hold-out': () =>
    h`<div class="cv cv-ho">${raw(`<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50" class="track"/>
      <circle cx="60" cy="60" r="50" class="arc" pathLength="100" stroke-dasharray="62 100" transform="rotate(-90 60 60)"/></svg>`)}
      <span class="cv-ho-btn"><b>12.4</b></span></div>`,

  // Four plays: the 2s cancel, the 3 is the lowest left.
  'lowest-alone': () => {
    const plays = [
      [2, 'x'],
      [3, 'win'],
      [2, 'x'],
      [5, ''],
    ];
    return h`<div class="cv cv-la">${plays.map(([n, s]) => h`<span class="pc ${s}">${n}</span>`)}</div>`;
  },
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
  return h`<div class="art" aria-hidden="true">${art}</div>`;
}
