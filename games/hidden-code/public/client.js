// Hidden Code play screen. State only: the 26 cards, the clues, your picks, the countdown, the
// players. All rule text lives in ../rules.js.

const SHAPE_SVG = {
  diamond: '<polygon points="12,1.5 22,12 12,22.5 2,12"/>',
  square: '<rect x="3.5" y="3.5" width="17" height="17"/>',
  triangle: '<polygon points="12,2.5 22.5,21 1.5,21"/>',
  circle: '<circle cx="12" cy="12" r="9.5"/>',
  star: (() => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 4.4 : 10.8;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12.8 + r * Math.sin(a)).toFixed(2)}`);
    }
    return `<polygon points="${pts.join(' ')}"/>`;
  })(),
};
const svgFor = (shape) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${SHAPE_SVG[shape] || ''}</svg>`;
const ICON_OK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_NO = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const ORD = ['1st', '2nd', '3rd', '4th'];
const pieces = (n) => `${n} ${n === 1 ? 'piece' : 'pieces'}`;
/** The real card in miniature (for the picks and the revealed code). */
const miniCard = (card) =>
  card
    ? `<span class="sc-mini c-${card.color}"><b>${card.letter}</b><small>${card.number}</small>${svgFor(card.shape)}</span>`
    : '';

export function mount(root, ctx) {
  const { h, raw } = ctx;
  const ui = { s: null, room: null, selected: [], roundKey: null, submitting: false, resultKey: null, resultView: 'answer', revealing: false, confirmEnd: false };

  // A fixed board: the 26 cards in two rows across the top (A to M, N to Z), and the desk below
  // it in three columns: the clues, the answer sheet (picks or the revealed code), the ledger.
  root.innerHTML = h`<div class="sc">
    <section class="sc-board" aria-label="Cards">
      <div class="sc-grid" role="group" aria-label="Cards A to Z"></div>
    </section>
    <div class="sc-desk">
      <section class="sc-clues" aria-labelledby="sc-clues-h">
        <div class="sc-clues-head">
          <h2 id="sc-clues-h">Clues ${raw(ctx.hint('round-flow', 'reading-the-cards', 'Reading the cards').s)}</h2>
          <p class="sc-guess-note" hidden></p>
        </div>
        <ol class="sc-rules"></ol>
      </section>
      <div class="sc-act">
        <div class="panel emph sc-result" hidden>
          <p class="sc-result-text" role="status"></p>
          <div class="sc-answer" aria-label="The code"></div>
          <div class="sc-toggle" role="group" aria-label="Show on the cards" hidden>
            <button class="btn sm" type="button" data-show="answer">Answer</button>
            <button class="btn sm" type="button" data-show="guess">Your guess</button>
          </div>
          <button class="btn primary lg block sc-next" type="button">Start next round</button>
        </div>
        <div class="panel sc-pick" hidden>
          <div class="sc-slots" aria-label="Your picks"></div>
          <button class="btn primary lg block sc-submit" type="button">Submit</button>
        </div>
        <p class="sc-line" role="status" hidden></p>
        <div class="sc-end" hidden>
          <button class="btn ghost sc-end-open" type="button">End round</button>
          <div class="sc-end-ask" hidden>
            <span>End the round for everyone?</span>
            <span class="sc-end-btns">
              <button class="btn sm danger sc-end-yes" type="button">End and reveal</button>
              <button class="btn sm ghost sc-end-no" type="button">Cancel</button>
            </span>
          </div>
        </div>
      </div>
      <section class="panel sc-side" aria-labelledby="sc-players-h">
        <h2 id="sc-players-h">Players</h2>
        <ul class="ledger sc-players"></ul>
      </section>
    </div>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const grid = $('.sc-grid');
  const cardEls = LETTERS.map((letter) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'sc-card';
    el.dataset.letter = letter;
    grid.appendChild(el);
    return el;
  });

  const canSelect = () => {
    const s = ui.s;
    return !!(s && s.phase === 'round' && s.you && s.you.status === 'playing' && !ui.submitting);
  };

  function toggle(letter) {
    if (!canSelect()) return;
    const i = ui.selected.indexOf(letter);
    if (i >= 0) ui.selected.splice(i, 1);
    else if (ui.selected.length < 4) ui.selected.push(letter);
    else return;
    render();
  }

  async function submit() {
    if (ui.selected.length !== 4 || !canSelect()) return;
    ui.submitting = true;
    render();
    const res = await ctx.act({ type: 'submit', cards: [...ui.selected] });
    ui.submitting = false;
    if (res.ok && !res.correct) {
      for (const el of [$('.sc-pick'), ...ui.selected.map((l) => cardEls[LETTERS.indexOf(l)])]) {
        el.classList.remove('shake');
        void el.offsetWidth;
        el.classList.add('shake');
      }
    }
    render();
  }

  function onClick(e) {
    const card = e.target.closest('.sc-card');
    if (card) return toggle(card.dataset.letter);
    const view = e.target.closest('.sc-toggle [data-show]');
    if (view) {
      ui.resultView = view.dataset.show;
      ui.revealing = false;
      return render();
    }
    if (e.target.closest('.sc-submit')) return submit();
    if (e.target.closest('.sc-next')) return ctx.act({ type: 'start' });
    if (e.target.closest('.sc-end-open')) {
      ui.confirmEnd = true;
      render();
      return $('.sc-end-yes').focus();
    }
    if (e.target.closest('.sc-end-no')) {
      ui.confirmEnd = false;
      return render();
    }
    if (e.target.closest('.sc-end-yes')) {
      ui.confirmEnd = false;
      ctx.act({ type: 'endRound' });
      return render();
    }
  }
  root.addEventListener('click', onClick);

  function render() {
    const s = ui.s;
    if (!s) return;
    const you = s.you;
    const inRound = s.phase === 'round';
    const result = s.lastResult;
    const board = inRound ? s.round.board : result ? result.board : null;

    // Your own wrong guess (only ever sent to you): live while you're out, then after the round.
    const guess = you ? (inRound ? you.guess : you.lastGuess) : null;
    if (!inRound && result && ui.resultKey !== result.number) {
      ui.resultKey = result.number;
      ui.resultView = 'answer';
      ui.revealing = true; // a new result: the code is revealed card by card (the signature)
    }
    if (inRound) ui.revealing = false;
    const showGuess = !!guess && (inRound || ui.resultView === 'guess');
    const solution = inRound || showGuess || !result ? [] : result.solution;
    const guessCards = showGuess ? guess.cards : [];
    const selectable = canSelect();
    const playing = inRound && !!you && you.status === 'playing';

    // Cards
    grid.hidden = !board;
    if (board) {
      board.forEach((card, i) => {
        const el = cardEls[i];
        const sig = `${card.color}|${card.shape}`;
        if (el._sig !== sig) {
          el._sig = sig;
          el.className = `sc-card c-${card.color}`;
          el.innerHTML = `<span class="sc-letter">${card.letter}</span><span class="sc-num">${card.number}</span>${svgFor(card.shape)}`;
          el.title = `${card.letter} · ${card.number} · ${card.color} ${card.shape}`;
        }
        const isSel = playing && ui.selected.includes(card.letter);
        const isSol = solution.includes(card.letter);
        const isGuess = guessCards.includes(card.letter);
        el.classList.toggle('selected', isSel);
        el.classList.toggle('solution', isSol);
        el.classList.toggle('guess', isGuess);
        el.classList.toggle('dim', !inRound && !isSol && !isGuess);
        // The signature, on the board too: each card of the code lights up as its bar lifts.
        el.classList.toggle('reveal', isSol && ui.revealing);
        if (isSol) el.style.setProperty('--i', String(solution.indexOf(card.letter)));
        el.disabled = !selectable;
        el.setAttribute('aria-pressed', String(isSel));
        el.setAttribute(
          'aria-label',
          `${card.letter}, ${card.number}, ${card.color} ${card.shape}${isSel ? ', picked' : ''}${isSol ? ', in the code' : ''}${isGuess ? ', your guess' : ''}`,
        );
      });
    }

    // Clues
    const rules = !board ? [] : showGuess ? guess.rules : inRound ? s.round.rules.map((text) => ({ text })) : result.rules;
    const ticked = showGuess || !inRound;
    const note = $('.sc-guess-note');
    note.hidden = !showGuess;
    if (showGuess) {
      const broke = guess.rules.filter((r) => !r.ok).length;
      note.textContent = `Your guess ${guess.cards.join(' · ')} breaks ${broke} ${broke === 1 ? 'clue' : 'clues'}.`;
    }
    $('.sc-rules').innerHTML = rules
      .map(
        (rule, i) => h`<li class="${ticked && !rule.ok ? 'fail' : ''}"><span class="sc-rnum">${i + 1}</span><span class="sc-rtext">${rule.text}</span>${
          ticked ? h`<span class="sc-tick" aria-label="${rule.ok ? 'met' : 'not met'}">${raw(rule.ok ? ICON_OK : ICON_NO)}</span><span class="sc-detail">${rule.detail || ''}</span>` : ''
        }</li>`.s,
      )
      .join('');

    // Picks: your four slots while you play; once a wrong guess puts you out, that guess.
    const outGuess = inRound && you?.status === 'out' && guess ? guess.cards : null;
    const pick = $('.sc-pick');
    pick.hidden = !playing && !outGuess;
    pick.classList.toggle('out', !!outGuess);
    $('.sc-submit').hidden = !playing;
    if (playing || outGuess) {
      const sorted = outGuess ? [...outGuess] : [...ui.selected].sort();
      const cardOf = (l) => board.find((c) => c.letter === l);
      const slots = $('.sc-slots');
      slots.setAttribute('aria-label', outGuess ? 'Your guess' : 'Your picks');
      slots.innerHTML = [0, 1, 2, 3]
        .map((i) =>
          sorted[i]
            ? h`<span class="sc-slot filled" data-ord="${ORD[i]}" aria-label="${ORD[i]}: ${sorted[i]}">${raw(miniCard(cardOf(sorted[i])))}</span>`.s
            : h`<span class="sc-slot" data-ord="${ORD[i]}" aria-label="${ORD[i]}: empty"><i class="sc-bar"></i></span>`.s,
        )
        .join('');
    }
    if (playing) {
      const sub = $('.sc-submit');
      const need = 4 - ui.selected.length;
      sub.textContent = ui.submitting ? 'Checking…' : 'Submit';
      if (need > 0 || ui.submitting) {
        sub.setAttribute('aria-disabled', 'true');
        const why = ui.submitting ? 'Checking your guess.' : `Pick ${need} more card${need === 1 ? '' : 's'}.`;
        sub.dataset.reason = why;
        sub.title = why;
      } else {
        sub.removeAttribute('aria-disabled');
        sub.removeAttribute('title');
        delete sub.dataset.reason;
      }
    }

    // State under the answer sheet, one line per thought, so a line never breaks mid-sentence
    const line = $('.sc-line');
    let lines = [];
    let cls = '';
    if (inRound) {
      const first = s.round.firstGuesserName;
      const firstText = first ? (you && first === you.name ? 'You guessed first.' : `${first} guessed first.`) : '';
      if (you?.status === 'out') {
        lines = ['Wrong guess. Out this round.', firstText];
        cls = 'warn-box';
      } else if (you?.status === 'spectating') lines = ['You play from the next round.'];
      else lines = [firstText];
    }
    lines = lines.filter(Boolean);
    line.hidden = !lines.length;
    line.innerHTML = lines.map((l) => h`<span class="sc-ll">${l}</span>`.s).join(' ');
    line.className = `sc-line ${cls}`;

    // Result between rounds
    const box = $('.sc-result');
    box.hidden = inRound || !result;
    if (!inRound && result) {
      // One line per sentence, so a line never breaks mid-phrase; a win shows the piece in gold.
      const won = result.outcome === 'solved';
      $('.sc-result-text').innerHTML = resultText(result, you)
        .map((line, i) => h`<span class="sc-rl">${line}${won && i === 0 ? h` <span class="sc-gain">+1<span class="sr-only"> piece</span></span>` : ''}</span>`.s)
        .join(' ');
      // The code, under redaction bars that slide away one at a time, left to right, when it's new.
      const shown = showGuess ? guess.cards : result.solution;
      const key = `${result.number}|${showGuess ? 'g' : 'a'}`;
      const answer = $('.sc-answer');
      if (answer.dataset.key !== key) {
        const fresh = !answer.dataset.key || answer.dataset.key.split('|')[0] !== String(result.number);
        answer.dataset.key = key;
        answer.classList.toggle('guess', showGuess);
        answer.innerHTML = shown
          .map(
            (l, i) =>
              h`<span class="sc-slot filled" data-ord="${ORD[i]}" aria-label="${ORD[i]}: ${l}">${raw(miniCard(result.board.find((c) => c.letter === l)))}<i class="sc-bar ${fresh ? 'lift' : 'gone'}" style="--i:${i}" aria-hidden="true"></i></span>`.s,
          )
          .join('');
      }
      $('.sc-toggle').hidden = !guess;
      for (const b of root.querySelectorAll('.sc-toggle [data-show]')) b.setAttribute('aria-pressed', String(b.dataset.show === (showGuess ? 'guess' : 'answer')));
      $('.sc-next').hidden = !you;
    }

    // Players
    const list = [...s.players];
    if (!inRound) list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    $('#sc-players-h').textContent = `Players ${s.players.length}/${s.maxPlayers}`;
    $('.sc-players').innerHTML = list
      .map((p, i) => {
        // A status (out, sitting out, offline) is a line under the name, so the name keeps the width.
        const tag = p.status === 'out' ? 'Out' : p.status === 'spectating' ? 'Next round' : !p.connected ? 'Offline' : '';
        const mine = you && p.id === you.id;
        return h`<li class="${mine ? 'me' : ''}">
          <span class="seatno">${String(i + 1).padStart(2, '0')}</span>
          <span class="sc-who"><span class="who-name" title="${p.name}"><span class="nm">${p.name}</span>${mine ? h`<span class="you">(you)</span>` : ''}</span>${
            tag ? h`<span class="sub">${tag}</span>` : ''
          }</span>
          <span class="score" title="${pieces(p.score)}">${p.score}</span></li>`.s;
      })
      .join('');

    // End the round (any player in it), with a confirm step
    $('.sc-end').hidden = !(inRound && you);
    $('.sc-end-open').hidden = ui.confirmEnd;
    $('.sc-end-ask').hidden = !ui.confirmEnd;
    if (!inRound) ui.confirmEnd = false;
  }

  function resultText(r, you) {
    const mine = (id) => you && id === you.id;
    switch (r.outcome) {
      case 'solved':
        return [mine(r.winnerId) ? 'You cracked the code' : `${r.winnerName} cracked the code`];
      case 'all-wrong':
        return ['Everyone guessed wrong', 'No piece this round'];
      case 'timeout':
        return ["Time's up", 'Nobody cracked the code'];
      case 'ended':
        return [r.endedByName ? `${you && r.endedByName === you.name ? 'You' : r.endedByName} ended the round` : 'Round ended', 'No winner'];
      case 'abandoned':
        return ['The round ended because everyone left'];
      default:
        return ['Round over'];
    }
  }

  return {
    update(game, room) {
      const key = game.phase === 'round' && game.round ? `round-${game.round.number}` : null;
      if (key !== ui.roundKey) {
        ui.roundKey = key;
        ui.selected = [];
      }
      ui.s = game;
      ui.room = room;
      render();
    },
    unmount() {
      root.removeEventListener('click', onClick);
      root.innerHTML = '';
    },
  };
}
