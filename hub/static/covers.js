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
  // One brass balance on a graduated bench, one pan lower than the other.
  'heavy-13': () =>
    h`<div class="cv cv-h13">${raw(`<svg viewBox="0 0 260 150" aria-hidden="true">
      <path class="rule" d="M10 140H250${ruler(10, 140, 40, 6)}"/>
      <path class="post" d="M130 30V128M104 128h52"/>
      <g class="beam"><path d="M58 52L202 30"/><circle cx="130" cy="41" r="4.5"/></g>
      <path class="chain" d="M58 52l-20 48M58 52l20 48M202 30l-20 48M202 30l20 48"/>
      <path class="pan" d="M30 100h56l-7 9H37zM174 78h56l-7 9h-42z"/>
      <rect class="weight" x="42" y="82" width="18" height="18"/><rect class="weight" x="62" y="89" width="13" height="11"/>
      <text class="mark" x="244" y="24" text-anchor="end">13</text>
    </svg>`)}</div>`,

  // A case file of redacted typed lines, four index cards laid on it, one letter blacked out.
  'secret-code': () => {
    const cards = [
      ['A', 1, 'yellow', 'circle'],
      ['G', 7, 'green', 'square'],
      ['T', 20, 'blue', 'triangle', true],
      ['U', 21, 'purple', 'diamond'],
    ];
    const lines = [
      [70, 20, 44],
      [34, 58, 30],
      [52, 26, 60],
      [88, 30],
      [40, 46, 34],
    ];
    return h`<div class="cv cv-sc">
      <span class="cv-sc-file" aria-hidden="true">
        <span class="cv-sc-tab">FILE 26</span>
        ${lines.map((ws) => h`<span class="cv-sc-line">${ws.map((w, i) => h`<i class="${i % 2 ? 'gap' : ''}" style="width:${w}px"></i>`)}</span>`)}
      </span>
      <span class="cv-sc-cards">${cards.map(
        ([l, n, c, sh, hidden], i) =>
          h`<span class="cv-sc-card c-${c}" style="--i:${i}">${
            hidden ? h`<span class="cv-sc-redact"></span>` : h`<b>${l}</b><small>${n}</small>`
          }${raw(`<svg viewBox="0 0 24 24">${SHAPES[sh]}</svg>`)}</span>`,
      )}</span>
    </div>`;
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
