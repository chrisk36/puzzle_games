// Overload play screen. State only: the three scales, the players in turn order, your play and your
// hand, and what just happened. All rule text lives in ../rules.js.
// Each scale is a brass balance weighing its pile against a graduated 13 standard: the beam tilts
// toward the standard while the pile is light and levels as it fills. When a drop breaks a scale,
// the beam drops with a single hard cut and the pan goes dark, then the scale rights itself slowly.
// Every class here starts with h13- (the site has global classes such as .live).

const COLORS = ['red', 'blue', 'green'];
const TOKENS = ['red', 'blue', 'green', 'rainbow'];
const WEIGHTS = [0, 1, 2, 3, 4, 5, 6];
const NAME = { red: 'Red', blue: 'Blue', green: 'Green', rainbow: 'Rainbow' };
const MINUS = '−';
const NBSP = ' ';
const TILT = 20; // degrees: an empty pan against the standard; a broken one drops as far the other way
const ZERO_H = 6; // px: a 0 is a thin iron plate, so it adds no height to the measure
const BREAK_HOLD = 1900; // ms the broken scale stays dark before it rights itself
const signed = (n) => (n < 0 ? `${MINUS}${-n}` : String(n));
const sum = (pile) => pile.reduce((t, w) => t + w.v, 0);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const pad2 = (n) => String(n).padStart(2, '0');

const RAINBOW_SVG =
  '<svg viewBox="0 0 3 3" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="h13-s-r" x="0" y="0" width="1.02" height="3"/><rect class="h13-s-g" x="1" y="0" width="1.02" height="3"/><rect class="h13-s-b" x="2" y="0" width="1" height="3"/></svg>';

export function mount(root, ctx) {
  const { h, raw } = ctx;
  const ui = {
    s: null,
    key: null,
    selTok: null,
    selCard: null,
    preview: null,
    busy: false,
    seenBreak: undefined,
    broken: {}, // scale -> { pile, by, n }: the moment a scale breaks, held dark for a beat
    brkTimer: {},
    landed: new Set(), // scales that just took a weight
    flipRound: null, // the round whose plays have already turned face-up
    geo: null,
  };
  const hint = (tab, section, label) => raw(ctx.hint(tab, section, label).s);
  const reason = (why) => (why ? raw(h`aria-disabled="true" data-reason="${why}" title="${why}"`.s) : '');
  const tok = (t, cls = '') =>
    h`<span class="h13-tok h13-t-${t} ${cls}" role="img" aria-label="${NAME[t]} token" title="${NAME[t]} token">${t === 'rainbow' ? raw(RAINBOW_SVG) : ''}</span>`;
  const wt = (n, cls = '') => h`<span class="h13-wt ${cls}" role="img" aria-label="Weight ${n}" title="Weight ${n}">${n}</span>`;
  const playChip = (play, cls = '') => (play ? h`<span class="h13-play ${cls}">${tok(play.token)}${wt(play.card)}</span>` : '');
  const mine = (play) =>
    h`<div class="h13-mine">${tok(play.token, 'h13-lg')}${wt(play.card, 'h13-lg')}<span class="h13-mine-t">${NAME[play.token]} · <span class="num">${play.card}</span></span></div>`;

  root.innerHTML = h`<div class="h13">
    <div class="h13-board">
      <section class="h13-scales" aria-label="Scales"></section>
      <section class="panel h13-log" aria-labelledby="h13-log-h">
        <h2 id="h13-log-h">Log</h2>
        <ol class="h13-log-list"></ol>
      </section>
      <p class="sr-only" role="status" aria-live="polite"></p>
    </div>
    <aside class="h13-side">
      <section class="panel h13-players" aria-labelledby="h13-pl-h">
        <h2><span id="h13-pl-h"></span>${hint('turn-order', 'order-of-turns', 'Turn order')}</h2>
        <div class="ledger-head h13-lrow" aria-hidden="true"><span></span><span></span><span>Player</span><span class="h13-lhead-st"></span><span class="h13-lhead-ps"></span><span class="h13-r">Score</span></div>
        <ul class="ledger h13-ledger"></ul>
      </section>
      <section class="panel h13-act" aria-label="Your move"></section>
    </aside>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const el = {
    scales: $('.h13-scales'),
    log: $('.h13-log-list'),
    live: $('.h13-board [role="status"]'),
    players: $('.h13-players'),
    plHead: $('#h13-pl-h'),
    stHead: $('.h13-lhead-st'),
    psHead: $('.h13-lhead-ps'),
    ledger: $('.h13-ledger'),
    act: $('.h13-act'),
    sc: {},
  };

  /** Replace a region only when its markup changed, keeping keyboard focus on the same control. */
  function put(node, markup) {
    const html = typeof markup === 'string' ? markup : markup.s;
    if (node._html === html) return;
    const a = document.activeElement;
    const k = a && node.contains(a) ? a.dataset.k : null;
    node.innerHTML = html;
    node._html = html;
    if (k) node.querySelector(`[data-k="${k}"]`)?.focus({ preventScroll: true });
  }
  const text = (node, t) => {
    if (node.textContent !== t) node.textContent = t;
  };

  const player = (id) => ui.s.players.find((p) => p.id === id) || { id, name: ctx.name(id), play: null };
  const me = () => (ui.s.you ? ui.s.players.find((p) => p.id === ui.s.you) : null);
  const cardsUp = () => ['reveal', 'study', 'resolve'].includes(ui.s.phase);

  /** The real turn order once plays are face-up: placed, current, waiting, then passers. */
  function orderIds() {
    const s = ui.s;
    return [...s.done, s.current, ...s.queue, ...[...s.passStack].reverse()].filter(Boolean);
  }

  // ---- the scales: built once, so the beams can tilt from where they were --------------------------

  function buildScales(limit) {
    const ticks = Array.from({ length: limit }, (_, i) => i + 1)
      .map((k) => `<i class="${k % 5 === 0 ? 'h13-tk5' : ''}" style="--k:${k}"></i>`)
      .join('');
    el.scales.innerHTML = COLORS.map(
      (c) => h`<div class="h13-scale h13-${c} h13-init" data-c="${c}">
        <div class="h13-sh">
          <h3 class="h13-sname">${tok(c)}${NAME[c]}</h3>
          <span class="h13-total"><b></b><span class="h13-of">/${limit}</span></span>
        </div>
        <div class="h13-bal" aria-hidden="true">
          <span class="h13-base"></span><span class="h13-post"></span>
          <span class="h13-beam"></span><span class="h13-pivot"></span>
          <span class="h13-arm h13-arm-l"><span class="h13-stem"></span><span class="h13-pan"></span><span class="h13-pile"></span><span class="h13-l13"></span></span>
          <span class="h13-arm h13-arm-r"><span class="h13-stem"></span><span class="h13-pan"></span><span class="h13-std">${raw(ticks)}<b>${limit}</b></span></span>
        </div>
        <div class="h13-foot"></div>
      </div>`.s,
    ).join('');
    for (const c of COLORS) {
      const n = el.scales.querySelector(`[data-c="${c}"]`);
      el.sc[c] = {
        node: n,
        total: n.querySelector('.h13-total b'),
        totalBox: n.querySelector('.h13-total'),
        bal: n.querySelector('.h13-bal'),
        beam: n.querySelector('.h13-beam'),
        armL: n.querySelector('.h13-arm-l'),
        armR: n.querySelector('.h13-arm-r'),
        pile: n.querySelector('.h13-pile'),
        foot: n.querySelector('.h13-foot'),
        tf: '',
      };
    }
    // Let the first state appear in place, then every later change moves.
    requestAnimationFrame(() => requestAnimationFrame(() => COLORS.forEach((c) => el.sc[c].node.classList.remove('h13-init'))));
  }

  /** Size the balances to the room the board has: one unit of weight is --u pixels everywhere. */
  function layout() {
    const s = ui.s;
    if (!s || !el.sc.red) return;
    const bal = el.sc.red.bal;
    const H = bal.clientHeight;
    // Across: a full balance is 200px wide (2 arms, half the pile's pan, the standard's cap). A narrower
    // column (the rulebook open beside the board) gets a smaller balance, never one that spills over.
    const W = bal.clientWidth;
    const k = Math.max(0.5, Math.min(1, (W - 28) / 172));
    const L = Math.round(60 * k);
    const pw = Math.round(104 * k);
    const sw = Math.max(24, Math.round(40 * k));
    const stdw = Math.max(14, Math.round(22 * k));
    const cx = Math.round((pw / 2 + 4 - Math.max(sw / 2 + 4, stdw / 2 + 5)) / 2);
    const lift = Math.ceil(L * Math.sin((TILT * Math.PI) / 180));
    const zeros = Math.max(...COLORS.map((c) => (ui.broken[c] ? ui.broken[c].pile : s.scales[c]).filter((w) => w.v === 0).length));
    // The beam pivots low on a short post; each pan stands on a stem at a beam end and the pile rises
    // from it. Room for: the post (the beam end may dip by the tilt), the stem and pan, 13 units and
    // any 0 plates, headroom, and the pan rising by the tilt.
    // The tallest pile ever drawn is a scale one short of breaking with the heaviest weight on top (the
    // break, held for a beat, or your weight previewed over it), so the breaking weight always shows whole.
    const room = s.limit - 1 + WEIGHTS[WEIGHTS.length - 1];
    const pivotY = lift + 22;
    const fixed = pivotY + 4 + 16 + 8 + lift + 4 + zeros * ZERO_H;
    const u = Math.max(8, Math.min(34, Math.floor((H - fixed) / room)));
    const stack = 16 + room * u + zeros * ZERO_H + 8;
    const geo = `${u}|${stack}|${pivotY}|${L}|${pw}|${sw}|${stdw}|${cx}`;
    if (geo === ui.geo) return;
    ui.geo = geo;
    ui.L = L;
    const set = (name, v) => el.scales.style.setProperty(name, v);
    set('--u', `${u}px`);
    set('--stack', `${stack}px`);
    set('--pivotY', `${pivotY}px`);
    set('--lim', String(s.limit));
    set('--L', `${L}px`);
    set('--pw', `${pw}px`);
    set('--sw', `${sw}px`);
    set('--stdw', `${stdw}px`);
    set('--cx', `calc(50% + ${cx}px)`);
    el.scales.classList.toggle('h13-tight', u < 18);
    el.scales.classList.toggle('h13-slim', k < 0.7);
    // The beams' travel depends on the arm length: redraw them at the new size.
    for (const c of COLORS) el.sc[c].tf = '';
  }

  function blockHtml(w, cls = '') {
    const who = w.by === ui.s.you ? 'You' : player(w.by).name;
    if (w.v === 0) return h`<span class="h13-blk h13-z ${cls}" title="Weight 0 · ${who}"></span>`;
    const ticks = Array.from({ length: w.v - 1 }, (_, k) => `<i style="--k:${k + 1}"></i>`).join('');
    return h`<span class="h13-blk ${cls}" style="--v:${w.v}" title="Weight ${w.v} · ${who}">${raw(ticks)}<b>${w.v}</b><span>${who}</span></span>`;
  }

  function renderScale(c, you) {
    const s = ui.s;
    const limit = s.limit;
    const x = el.sc[c];
    const real = s.scales[c];
    const brk = ui.broken[c] || null;
    const pile = brk ? brk.pile : real;
    const total = sum(real);
    const shown = brk ? sum(brk.pile) : total;
    const myTurn = s.phase === 'resolve' && s.current === s.you && you && you.play;
    const can = !!myTurn && (you.play.token === 'rainbow' || you.play.token === c);
    const after = total + (can ? you.play.card : 0);
    const breaks = can && after >= limit;
    const need = limit - total;
    const hot = need <= 6;

    x.node.classList.toggle('h13-broken', !!brk);
    x.node.classList.toggle('h13-hot', hot && !brk);
    x.node.classList.toggle('h13-live', can);
    x.node.classList.toggle('h13-brk', breaks);
    x.node.style.setProperty('--z', pile.filter((w) => w.v === 0).length);

    text(x.total, String(shown));
    x.totalBox.setAttribute('aria-label', `${NAME[c]}: ${shown} of ${limit}, ${plural(pile.length, 'weight', 'weights')}`);
    // The pile, bottom up; your weight waits on top while you choose where to drop it.
    const land = ui.landed.has(c);
    x.pile.classList.toggle('h13-fresh', !!brk && land);
    put(
      x.pile,
      h`${pile.map((w, i) => blockHtml(w, land && i === pile.length - 1 ? 'h13-in' : ''))}${
        can && !brk ? blockHtml({ v: you.play.card, by: s.you }, 'h13-ghost') : ''
      }`,
    );

    // The beam: tilted toward the standard while the pile is light, level near 13, down when broken.
    const a = brk ? -TILT : (TILT * Math.max(0, limit - total)) / limit;
    const dy = (ui.L || 60) * Math.sin((a * Math.PI) / 180);
    const tf = `${a.toFixed(2)}|${dy.toFixed(2)}`;
    if (tf !== x.tf) {
      x.tf = tf;
      x.beam.style.transform = `rotate(${a.toFixed(2)}deg)`;
      x.armL.style.transform = `translateY(${(-dy).toFixed(2)}px)`;
      x.armR.style.transform = `translateY(${dy.toFixed(2)}px)`;
    }

    // The foot of each scale: its reading, in the words the rulebook uses; on your turn, the drop.
    // A reading has two halves; a narrow column sets them on two lines instead of one.
    const two = (a, b) => h`<span class="h13-r1">${a}</span><span class="h13-sep"> · </span><span class="h13-r2">${b}</span>`;
    put(
      x.foot,
      can
        ? breaks
          ? h`<button type="button" class="btn h13-drop h13-drop-brk" data-act="place" data-v="${c}" data-k="place-${c}" aria-label="Break ${c}, ${MINUS}${real.length}"><span class="h13-sw" aria-hidden="true"></span><span>Break<span class="h13-dc"> ${c}</span></span><span class="num">${MINUS}${real.length}</span></button>`
          : h`<button type="button" class="btn h13-drop" data-act="place" data-v="${c}" data-k="place-${c}" aria-label="Drop on ${c}, ${after} of ${limit}"><span class="h13-sw" aria-hidden="true"></span><span>Drop<span class="h13-dc"> on ${c}</span></span><span class="num">${after}/${limit}</span></button>`
        : h`<p class="h13-risk">${
            brk
              ? two(h`<span class="h13-nm">${player(brk.by).name}</span>${NBSP}breaks it`, h`<span class="num">${MINUS}${brk.n}</span>`)
              : hot
                ? two(h`a${NBSP}<span class="num">${need}+</span> breaks it`, h`costs${NBSP}<span class="num">${MINUS}${real.length}</span>`)
                : two('safe', h`<span class="num">${need}</span>${NBSP}more to break`)
          }</p>`,
    );
  }

  /** Fit each foot to its column: a drop button that cannot hold its full label says just Drop or
   *  Break (its swatch keeps the colour); a reading too long for one line takes two. */
  function fitFeet() {
    for (const b of el.scales.querySelectorAll('.h13-drop')) {
      b.classList.remove('h13-short');
      if (b.scrollWidth > b.clientWidth) b.classList.add('h13-short');
    }
    for (const p of el.scales.querySelectorAll('.h13-risk')) {
      p.classList.remove('h13-two');
      if (p.scrollWidth > p.clientWidth) p.classList.add('h13-two');
    }
  }

  function applyPreview() {
    for (const c of COLORS) {
      const n = el.sc[c]?.node;
      if (n) n.classList.toggle('h13-pv', c === ui.preview && n.classList.contains('h13-live'));
    }
  }
  function setPreview(v) {
    if (v === ui.preview) return;
    ui.preview = v;
    applyPreview();
  }

  // ---- the players: a ledger in seat order while choosing, in turn order once plays are up -------

  function statusHtml(p, flip) {
    const s = ui.s;
    const st = (t, cls = '') => h`<span class="h13-stt ${cls}">${t}</span>`;
    const off = p.connected ? '' : st('Offline');
    if (s.phase === 'choose') return off || (p.locked ? st('Locked in', 'h13-ok') : st('Choosing'));
    if (s.phase === 'over') return s.losers.includes(p.id) ? st('Crushed', 'h13-crushed') : st('Safe', 'h13-ok');
    if (!cardsUp()) return off;
    let note = '';
    if (s.phase === 'study' && s.hurry.includes(p.id)) note = st('Hurried');
    if (s.phase === 'resolve') {
      if (p.id === s.current) note = '';
      else if (p.placed) note = st('Placed');
      else if (p.passed) note = st('Passed');
    }
    return h`${playChip(p.play, flip ? 'flip' : '')}${off || note}`;
  }

  function ledgerHtml() {
    const s = ui.s;
    const seat = new Map(s.players.map((p, i) => [p.id, i + 1]));
    let ids = s.players.map((p) => p.id);
    if (cardsUp()) {
      const seq = orderIds();
      ids = [...seq, ...ids.filter((id) => !seq.includes(id))];
    }
    // The final board: best first, as the results table will rank them.
    if (s.phase === 'over' && s.standings.length) ids = [...s.standings, ...ids.filter((id) => !s.standings.includes(id))];
    const over = s.phase === 'over';
    const flip = s.phase === 'reveal' && ui.flipRound !== s.round;
    return h`${ids.map((id) => {
      const p = player(id);
      // Someone else's turn; on your own the status bar's turn bar says it.
      const acting = s.phase === 'resolve' && id === s.current && id !== s.you;
      const done = s.phase === 'resolve' && p.placed && id !== s.current;
      return h`<li class="${acting ? 'acting' : ''} ${done ? 'h13-done' : ''} ${id === s.you ? 'me' : ''} ${p.connected ? '' : 'h13-off'}">
        <span class="seatno">${pad2(seat.get(id))}</span>
        <span class="h13-pri">${id === s.priority ? raw('<span class="h13-mark" role="img" aria-label="Priority marker" title="Priority marker"></span>') : ''}</span>
        <span class="who-name"><span class="nm">${p.name}</span>${id === s.you ? h`<span class="you">(you)</span>` : ''}</span>
        <span class="h13-st">${statusHtml(p, flip)}</span>
        ${over ? '' : h`<span class="h13-pass ${p.passes ? '' : 'h13-used'}">${p.passes ? 'Left' : 'Used'}</span>`}
        <span class="score">${signed(p.score)}</span>
      </li>`;
    })}`;
  }

  // ---- your move ----------------------------------------------------------------------------------

  function handHtml(you) {
    return h`<div class="h13-hand" aria-label="Your hand">
      <span class="label">Tokens</span>
      <span class="h13-hset">${TOKENS.map(
        (t) => h`<span class="h13-hk ${you.tokens[t] ? '' : 'h13-gone'}">${tok(t)}<span class="num">×${you.tokens[t] || 0}</span></span>`,
      )}</span>
      <span class="label">Weights</span>
      <span class="h13-hset h13-hw">${WEIGHTS.map((n) => wt(n, you.cards.includes(n) ? '' : 'h13-used'))}</span>
    </div>`;
  }

  function chooseHtml(you) {
    const s = ui.s;
    if (you.locked && you.play) {
      const locked = s.players.filter((p) => p.locked).length;
      return h`<h2>Your play</h2>${mine(you.play)}
        <p class="h13-line"><span class="num">${locked}/${s.players.length}</span> locked in</p>
        <button class="btn block" type="button" data-act="unplay" data-k="unplay">Change</button>
        ${handHtml(you)}`;
    }
    const ready = ui.selTok && ui.selCard !== null;
    const lockWhy = ready ? '' : ui.selTok ? 'Pick a weight.' : ui.selCard !== null ? 'Pick a token.' : 'Pick a token and a weight.';
    return h`<h2>Your play ${hint('actions', 'lock-in', 'Lock in')}</h2>
      <div class="h13-toks" role="group" aria-label="Token">${TOKENS.map((t) => {
        const left = you.tokens[t] || 0;
        const sel = ui.selTok === t;
        return h`<button type="button" class="h13-tokbtn ${sel ? 'h13-sel' : ''}" data-act="tok" data-v="${t}" data-k="tok-${t}" aria-pressed="${sel ? 'true' : 'false'}"
          ${reason(left ? '' : `No ${NAME[t].toLowerCase()} token left.`)}>${tok(t)}<span class="h13-nm">${NAME[t]}</span><span class="h13-ct num">×${left}</span></button>`;
      })}</div>
      <div class="h13-wts" role="group" aria-label="Weight">${WEIGHTS.map((n) => {
        const has = you.cards.includes(n);
        const sel = ui.selCard === n;
        return h`<button type="button" class="h13-wtbtn ${sel ? 'h13-sel' : ''} ${has ? '' : 'h13-used'}" data-act="card" data-v="${n}" data-k="wt-${n}" aria-pressed="${sel ? 'true' : 'false'}"
          ${reason(has ? '' : `Weight ${n} is used.`)}>${n}</button>`;
      })}</div>
      <button type="button" class="btn primary lg block" data-act="lock" data-k="lock" ${reason(lockWhy)}>Lock in</button>`;
  }

  function actHtml() {
    const s = ui.s;
    const you = me();
    if (!you) return '';
    if (s.phase === 'choose') return chooseHtml(you);
    if (s.phase === 'over') {
      const crushed = s.losers.includes(you.id);
      return h`<h2>Final score</h2>
        <p class="h13-final">${signed(you.score)}</p>
        <p class="h13-line h13-strong ${crushed ? '' : 'h13-ok'}">${crushed ? 'Crushed' : 'Safe'}</p>`;
    }
    if (!you.play) return h`<h2>Your play</h2>${you.tokens ? handHtml(you) : ''}`;
    const seq = orderIds();
    let line = '';
    let extra = '';
    if (s.phase === 'reveal' || s.phase === 'study') {
      line = h`Goes <span class="num">${ordinal(seq.indexOf(you.id) + 1)}</span> of <span class="num">${seq.length}</span>`;
      if (s.phase === 'study') {
        const hc = s.hurryCount || { hurried: s.hurry.length, of: s.players.length };
        const hurried = s.hurry.includes(you.id);
        extra = h`<div class="h13-hurry">
          <button type="button" class="btn" data-act="hurry" data-k="hurry"
            ${hurried ? raw('aria-disabled="true" data-reason="You hurried." title="You hurried."') : ''}>${hurried ? 'Hurried' : 'Hurry'}</button>
          <span class="h13-hurry-n"><span class="num">${hc.hurried}/${hc.of}</span> hurrying</span>${hint('actions', 'hurry', 'Hurry')}
        </div>`;
      }
    } else if (s.current === you.id) {
      let passWhy = '';
      if (you.passed) passWhy = 'You have passed this round.';
      else if (!you.passes) passWhy = s.round <= s.redealAfter ? `No pass left until round ${s.redealAfter + 1}.` : 'No pass left.';
      line = you.play.token === 'rainbow' ? 'Your turn · any scale' : `Your turn · ${NAME[you.play.token].toLowerCase()} scale`;
      extra = h`<button type="button" class="btn block" data-act="pass" data-k="pass" ${reason(passWhy)}>Pass</button>`;
    } else {
      const ahead = [...s.queue, ...[...s.passStack].reverse()].indexOf(you.id);
      line = you.placed ? 'Placed' : ahead === 0 ? 'Up next' : ahead > 0 ? `${plural(ahead, 'player', 'players')} ahead of you` : '';
    }
    return h`<h2>Your play</h2>${mine(you.play)}
      ${line ? h`<p class="h13-line ${s.current === you.id || line === 'Up next' ? 'h13-strong' : ''}">${line}</p>` : ''}
      ${extra}${handHtml(you)}`;
  }

  // ---- what happened ------------------------------------------------------------------------------

  const roundMark = (l) => l.k === 'round' && /^Round (\d+)$/.exec(l.t);

  /** The latest lines, newest first, each with the round it happened in. */
  function logItems(max) {
    const s = ui.s;
    const out = [];
    let r = s.round;
    for (let i = s.log.length - 1; i >= 0 && out.length < max; i--) {
      const l = s.log[i];
      const m = roundMark(l);
      if (m) {
        r = Number(m[1]) - 1;
        continue;
      }
      out.push({ ...l, r: Math.max(1, r) });
    }
    return out;
  }

  function logHtml() {
    return h`${logItems(4).map(
      (l, i) => h`<li class="${l.k === 'break' ? 'h13-lg-brk' : ''} ${i === 0 ? 'h13-lg-new' : ''}" title="${l.t}"><span class="h13-lg-r num">R${pad2(l.r)}</span><span class="h13-lg-t">${l.t}</span></li>`,
    )}`;
  }

  // ---- render -------------------------------------------------------------------------------------

  function render() {
    const s = ui.s;
    if (!s) return;
    const you = me();
    if (!el.sc.red) buildScales(s.limit);
    layout();
    for (const c of COLORS) renderScale(c, you);
    fitFeet();
    applyPreview();

    text(el.plHead, cardsUp() ? 'Turn order' : s.phase === 'over' ? 'Standings' : 'Players');
    text(el.psHead, s.phase === 'over' ? '' : 'Pass');
    text(el.stHead, s.phase === 'choose' ? 'Status' : s.phase === 'over' ? 'Outcome' : 'Play');
    // The columns beside the names fit what each phase shows; the name takes the rest.
    el.players.dataset.ph = s.phase === 'choose' || s.phase === 'over' ? s.phase : 'up';
    const n = s.players.length;
    el.ledger.style.setProperty('--row', `${n <= 6 ? 42 : n <= 9 ? 34 : 26}px`);
    put(el.ledger, ledgerHtml());
    if (s.phase === 'reveal') ui.flipRound = s.round;

    // A watcher has no move to make (the status bar already says Watching).
    el.act.hidden = !you;
    put(el.act, actHtml());
    put(el.log, logHtml());
    const last = logItems(1)[0];
    text(el.live, last ? last.t : '');
  }

  // ---- input --------------------------------------------------------------------------------------

  async function send(action) {
    if (ui.busy) return;
    ui.busy = true;
    try {
      await ctx.act(action);
    } finally {
      ui.busy = false;
    }
  }

  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !root.contains(b) || b.getAttribute('aria-disabled') === 'true') return;
    const a = b.dataset.act;
    const v = b.dataset.v;
    if (a === 'tok') {
      ui.selTok = v;
      return render();
    }
    if (a === 'card') {
      ui.selCard = Number(v);
      return render();
    }
    if (a === 'lock') {
      if (!ui.selTok || ui.selCard === null) return;
      return send({ type: 'play', token: ui.selTok, card: ui.selCard });
    }
    if (a === 'unplay') return send({ type: 'unplay' });
    if (a === 'hurry') return send({ type: 'hurry' });
    if (a === 'place') return send({ type: 'place', v });
    if (a === 'pass') return send({ type: 'pass' });
  }
  // Which scale's drop button the pointer (or keyboard focus) is on: drives the preview.
  function onOver(e) {
    const b = e.target.closest && e.target.closest('[data-act="place"]');
    setPreview(b ? b.dataset.v : null);
  }
  const onLeave = () => setPreview(null);

  root.addEventListener('click', onClick);
  root.addEventListener('mouseover', onOver);
  root.addEventListener('focusin', onOver);
  root.addEventListener('mouseleave', onLeave);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => render()) : null;
  ro?.observe(el.scales);
  // The feet are fitted by measuring text: measure again once the faces have loaded.
  document.fonts?.ready.then(() => ui.s && !ui.gone && render());

  return {
    update(game) {
      const key = `${game.phase}:${game.round}`;
      if (key !== ui.key) {
        ui.key = key;
        ui.selTok = ui.selCard = null;
        ui.preview = null;
      }
      const prev = ui.s;
      // Which scales just took a weight (it lands, then the beam moves).
      ui.landed = new Set(prev ? COLORS.filter((c) => game.scales[c].length > prev.scales[c].length) : []);
      // A held scale that has taken another weight since it broke shows its real pile at once.
      for (const c of Object.keys(ui.broken)) {
        if (game.scales[c].length !== ui.broken[c].after) {
          clearTimeout(ui.brkTimer[c]);
          delete ui.broken[c];
        }
      }
      // A scale that just broke: hold the broken pile, beam down and pan dark, then let it right itself.
      const seq = game.lastBreak ? game.lastBreak.seq : null;
      if (ui.seenBreak === undefined) ui.seenBreak = seq;
      else if (seq !== ui.seenBreak) {
        ui.seenBreak = seq;
        const b = game.lastBreak;
        if (b && prev) {
          const w = game.scales[b.scale][0];
          ui.broken[b.scale] = { pile: [...prev.scales[b.scale], ...(w ? [w] : [])], by: b.by, n: b.n, after: game.scales[b.scale].length };
          ui.landed.add(b.scale);
          clearTimeout(ui.brkTimer[b.scale]);
          ui.brkTimer[b.scale] = setTimeout(() => {
            delete ui.broken[b.scale];
            ui.landed.delete(b.scale);
            render();
          }, BREAK_HOLD);
        }
      }
      ui.s = game;
      render();
    },
    unmount() {
      ui.gone = true;
      Object.values(ui.brkTimer).forEach(clearTimeout);
      ro?.disconnect();
      root.removeEventListener('click', onClick);
      root.removeEventListener('mouseover', onOver);
      root.removeEventListener('focusin', onOver);
      root.removeEventListener('mouseleave', onLeave);
      root.innerHTML = '';
    },
  };
}
