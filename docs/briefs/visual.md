# Visual briefs: the owner's theme and identity briefs (verbatim), plus how they are wired

NAMES NOW: Heavy 13 is called **Overload** (folder/id `overload`), Secret Code is called **Hidden
Code** (folder/id `hidden-code`). The briefs below still use the old names.

These two briefs arrived after the games were built. They are VISUAL changes only: no changes to
game logic, rules text, or page/layout structure. Wording may change only on buttons, labels and
status lines (short, formal, present tense: "Your turn." "Round 3." "Bets are closed." "No
winner." No exclamation marks, no jokes, no emoji).

## How it is wired (already built and committed; read these files)

- `hub/static/theme.css`: EVERY colour, font, radius and timing as CSS variables. Use these names:
  `--black --bg --grey-900 --grey-800 --grey-700 --grey-600 --grey-500 --grey-400 (decorative only,
  never text) --grey-300 (muted text, small labels) --grey-200 (secondary text) --grey-100 (body)
  --white (headings, key numbers) --red (fills) --red-hover --red-deep --red-text (red as text/thin
  icons) --on-red --gold (pieces, tokens, first place only) --bone --steel --ok --warn`, fonts
  `--font-display --font-body --font-mono`, radii `--r-chip (2px) --r-btn (4px) --r-panel (6px)`,
  motion `--t-fast --t --t-slow --ease`.
  It also still defines OLD alias names (`--ink --raised --raised-2 --line --text --muted --amber
  --on-amber --blue --good --bad --head --body --r-sm --r --r-lg`) so older CSS keeps working.
  Game CSS must stop using the aliases: they will be removed. In particular `--amber` (now red) must
  not be used as TEXT (use `--red-text`), and `--bad` maps to `--warn`.
- `games/<id>/public/identity.css` (already created for every game; you may refine it): the game's
  identity variables scoped to `[data-game="<id>"]` + its cover drawing. The play screen root sits
  inside `.match-body[data-game="<id>"]`, so `.g-<id>` CSS can read `--house-tint`, `--table-bg`,
  `--piece-face`, `--piece-edge`, `--piece-ink`, `--motif-url/--motif-size/--motif-height`,
  `--display-font/--display-weight/--display-case/--display-tracking`, and game-data colours
  (Heavy 13 `--scale-red --scale-blue --scale-green`, Twenty or One `--suit-gold --suit-silver
  --suit-bronze --suit-dirt`, Secret Code `--card-*`). Add any further game-specific variables you
  need there (that is the ONLY place, besides theme.css, where a hex value may appear).
- `hub/static/ui.css` shared components: `.btn` (default = secondary outline), `.btn.primary` (red
  fill), `.btn.ghost` (tertiary, text only), `.btn.danger` (warning outline), disabled =
  grey-500 fill; `.panel` (+ `.panel.emph` = red top edge), `.tag`, `.badge`, `.dot` (ok dot),
  `.pc` playing card (reads --piece-face/edge/ink), `.flip` (flat card-flip animation), `.ledger`
  (player list: `<ul class="ledger"><li class="acting"><span class="seatno">01</span><span
  class="who-name">Ana</span><span class="score">12</span></li>`; acting row = red left marker +
  grey-700 fill), `.table`, `.timer` (+ `.low`), `.label`/`.eyebrow`, `.warn-box` (outlined warning
  with icon), `.err`.
- OWNER'S LAYOUT RULE (as important as the principle below): NO SCROLLING DURING PLAY. At
  1440×900 and 1280×800 the whole play screen, everything a player needs to act and to follow the
  game (their pieces, the table, scores/ledger, the current phase's actions, the last reveal), must
  fit in the viewport below the sticky status bar without scrolling. Plan the layout as a fixed
  board: columns, not a long stack; compact the ledger and log; collapse or drop secondary detail
  rather than pushing it below the fold; size pieces to fit. Measure it: in the browser check that
  document.scrollingElement.scrollHeight <= innerHeight (+ footer) in every phase at both sizes.
  PHONES ARE OUT OF SCOPE FOR NOW (owner's instruction): don't design, test or screenshot at
  phone widths; just don't break anything that already works there. Everything must be
  properly formatted: aligned columns, no wrapped labels or orphan words in buttons, no overflow,
  no clipped text, consistent spacing.
- OWNER'S PRINCIPLE (most important; overrides the brief where they conflict): think about what
  makes sense for the GAME, not just the aesthetic. Every identity choice must come from the game's
  real pieces and rules and be implemented visually, never just as a name or label. No concept
  labels or "room" names anywhere in the UI (the shared room plate and room names were removed for
  this reason). Show real game pieces instead of abstract placeholders: e.g. Secret Code's picks
  now show the actual chosen cards (colour, letter, number, shape) rather than blank slips. If a
  motif or signature from the brief doesn't make sense for how the game plays, adapt it so it does,
  and report what you changed and why.
- Owner feedback after the first identity draft: motifs were too weak and the theme needed more
  colour. Now in place (shared, committed): tables have
  per-game framing art (`--table-art`: Heavy 13 brass rulers down both sides, Called Shot scope
  corner brackets, Twenty or One chalk smudges on slate); covers sit on tinted rooms
  (`--cover-bg`). Inside your play screen, make the identity just as confident: the house tint and
  material should be unmistakable on the pieces themselves, the motif should appear where it means
  something (under big numbers, on empty slots, around the current hand), and the signature moment
  must be clearly visible. Keep shared chrome neutral.
- The room page draws the status bar (game name, round, phase, timer in mono, "Your turn." with a
  red bar that draws across the top once). Never duplicate it.
- A test (`test/hub.test.js`, "theme: colours are defined only…") fails if any client.css or
  client.js contains a hex colour, and if identity.css styles shared components.
- Reference implementation of a finished identity: `games/hidden-code/` (client.css, client.js
  redaction-bar reveal, identity.css).

## Brief 1: theme (verbatim)

Replace the midnight theme with a dark, high-stakes theme built on black, a full range of greys, and
red as the accent. Apply it across the whole site: hub, game intros, waiting room, rulebook, and
every game screen. This is a visual change only: no changes to game logic, rules text, or page
structure.

MOOD
- A high-stakes game played in a dark room under one hard light. Tense, quiet, ceremonial. Closer to
  a vault or a tribunal than an arcade. Nothing bounces, nothing is cute.
- The player should feel watched and on the clock. Calm grey and black surfaces, with red appearing
  only where something is at stake: your turn, a running timer, a bet, a result.
- Luxury through restraint: lots of black, layered greys, precise thin lines, sharp type, few
  elements per screen. If a screen feels busy, remove something before restyling it.
- All styling is original. Do not copy the show's logo, title lettering, set graphics, masks, or key
  art.

RULES FOR USING COLOUR
- Remove every blue, navy, violet and amber value from the current UI chrome.
- Build hierarchy with greys first. Most screens should read correctly in greyscale; red is added
  last.
- Red budget: outside of game pieces, no more than two red elements visible at once. One should
  dominate, either the primary action or the turn indicator.
- Primary button: --red fill, --on-red text. Secondary button: transparent, --grey-600 outline,
  --grey-100 label. Tertiary: text only in --grey-200.
- Disabled: --grey-500 fill, --grey-300 label, no red.
- Because red is the brand colour, errors must not rely on red. Use --warn with an icon and explicit
  wording, in an outlined style.
- Text contrast at least 4.5:1 everywhere, including muted labels and disabled-state reasons.
  Nothing below --grey-300 is used for text.
- Focus rings: 2px --red-text on every interactive element.

DO NOT RECOLOUR GAME PIECES THAT CARRY MEANING
- Secret Code's card colours are game data. Same for any colour in Heavy 13 or other games that
  players must tell apart to play. If unsure whether a colour is chrome or game data, leave it and
  list it (report it).

LIGHT, DEPTH AND SHAPE
- One soft spotlight on the page background (already done; the only gradient allowed). No coloured
  glows, no red haze, no textures.
- Depth comes from stepping through the greys, not from shadows: page --bg, panel --grey-900, raised
  --grey-800, hover --grey-700.
- Panels are flat and matte, separated by 1px --grey-600 lines. A panel that needs emphasis gets a
  1px red top edge.
- Corners: 4-6px on panels and buttons, 2px on chips and inputs.

TYPE
- Headings: tall, condensed, uppercase, letter-spacing about 0.08em (shared --font-display).
- Body and rules text: a plain, quiet sans in --grey-100. Sentence case; never uppercase for anything
  longer than a label.
- Numbers (timers, chips, scores, room codes): monospaced and large, in --white. Numbers are the most
  important thing on a game screen.
- Small labels ("ROUND 1", "PLAYERS 2/8", "CLUES"): uppercase, 11-12px, wide tracking, --grey-300.

MOTION
- Slow and deliberate. Fades and short slides of 150-250ms, no bounce or spring. Cards turn over with
  a flat flip.
- Timers: steady until the last 10 seconds, then the digits turn --red-text and tick once per
  second. No shaking or flashing.
- Respect prefers-reduced-motion: replace all motion with instant state changes.

PLAY SCREEN
- The table area is --black (or the game's --table-bg), the darkest part of the page, so the pieces
  stand out.
- The player list is a narrow ledger: seat number, name, score right-aligned in mono, rows divided by
  --grey-600 lines. The acting player's row gets a red left marker and a --grey-700 fill.

## Brief 2: game identities (verbatim; the paste was cut off mid-way through the last game)

Give each game its own visual identity, derived from the main black/grey/red theme. Walking into a
game should feel like entering a different room of the same building: same architecture, different
furnishings. Visual change only: no changes to rules, logic or layout structure.

WHAT STAYS SHARED (never varies by game)
- Top bar, buttons, inputs, player ledger, timers, the rulebook drawer, results table, and all
  typography outside the table area.
- The main palette and the meaning of red: red = something is at stake right now (your turn, final
  seconds, a live bet).
- Spacing, corner radii, motion timings, contrast rules.

WHAT EACH GAME OWNS (its identity kit). Each game gets exactly these six things and nothing more:
1. A room concept: one sentence that every choice follows from.
2. A house tint: one extra colour, used only inside that game's table area, intro header and cover
   art. Never on shared chrome.
3. A material: what the pieces look like they are made of.
4. A motif: one repeating graphic detail, drawn with 1px lines.
5. A display face for the game's title and its big numbers only.
6. A signature moment: one short animation at the game's key beat.

Implement as a per-game theme file (/games/<slug>/identity.css) that sets variables such as
--house-tint, --piece-face, --piece-edge, --motif-url, --display-font. Shared components read these
variables. No game-specific overrides inside shared components.

HEAVY 13 - "The Assay Office"
- Concept: a weighing room where everything is measured and nothing is trusted.
- House tint: aged brass #B8862B.
- Material: brass and blackened iron. Scales, pans and weights have a soft metallic edge highlight;
  keep the game's existing pixel style for the pieces if it has one.
- Motif: ruler tick marks. Thin graduated lines along panel edges and under numbers, like the scale
  on a balance beam.
- Display face: a slab serif with a stamped look (e.g. Roboto Slab or Zilla Slab), used for the
  title and weights.
- Signature moment: a scale under load tilts slowly and settles; when one breaks, the beam drops with
  a single hard cut and the pan goes dark. No shake.
- Cover art: one brass balance on black, lit from above, one pan lower than the other.

SECRET CODE - "The Cipher Room" (DONE: reference implementation)

EQUATION HI-LO (here: Twenty or One) - "The Slate"
- Concept: a mathematician's blackboard in a locked study.
- House tint: chalk #E9E6DC, plus the four suit metals as real finishes: gold #C9A227, silver
  #BFC3C7, bronze #A9713F, dirt #6B5B4B. Suits must also differ by a symbol or label, not colour
  alone.
- Material: slate and chalk. The table area is matte dark slate (#17191A) with faint erased smudges.
  Number cards are slate tiles with a metal inlay band showing the suit. Operator cards are
  chalk-drawn symbols on bare slate.
- Motif: chalk ruling. Slightly uneven hand-drawn lines for the equation track, and a chalk
  underline beneath the result.
- Display face: a chalk-like or geometric hand face for the title and the equation result only (e.g.
  Cabin Sketch or Gochi Hand). Card numerals stay crisp and legible.
- Signature moment: at showdown each equation's result is written on in a quick chalk stroke, then a
  marker slides along a 1-to-20 number line to show its distance from the target.
- High/Low: High is a marker at the top of a vertical gauge, Low at the bottom. Swing lights both
  ends.
- Cover art: four tiles and three chalk operators forming an unfinished equation that ends in "= ?".

SNIPER HOLD'EM (here: Called Shot; "snipe" = "call") - "The Range"
- Concept: a poker table seen through a scope.
- House tint: gunmetal #8FA3B0.
- Material: brushed steel. Cards are thin steel plates with stamped numerals. Chips are flat machined
  discs.
- Motif: the reticle. Thin crosshair lines, corner brackets around the community cards, range-finder
  tick marks beside the pot.
- Display face: a technical stencil or wide mono (e.g. Saira Stencil One or Share Tech Mono) for the
  title, chip counts and hand names.
- Signature moment: declaring a snipe closes four corner brackets onto the named hand (e.g.
  "8 STRAIGHT"). At showdown, a sniped hand gets one red line through it and its plates drop to grey.
- Target gauge: each player's progress to the safe total is a horizontal bar with a notch at the
  target, the remaining distance shown in mono.
- Cover art: two steel plates face-down inside a crosshair.

TIME AUCTION (here: Hold Out) - "The Vault Clock"
- Concept: an empty room with one clock and one button.
- House tint: none. This game is strictly monochrome, white on black, so that red is the only colour
  ever seen. Its identity is emptiness.
- Material: glass and light. Digits look projected, with no panels or borders around them.
- Motif: the ring. A single thin circle around the button that fills as you hold, and concentric
  rings marking rounds played.
- Display face: an extra-large, thin, tabular numeral face (e.g. Roboto Mono Thin or IBM Plex Mono
  Light) for the round clock.
- Layout feel: during an auction everything except the clock and the button dims to near-black. The
  button is very large, low on the screen, easy to hold on a phone.
- Signature moment: on release, the clock stops dead with a hard cut, and holds for one second before
  anything else appears. When a round ends, the winner's time is the only thing on screen.
- Tokens: plain white tally marks, grouped in fives.
- Cover art: a thin white ring on black with a small red dot at twelve o'clock.

REMOVE ONE (here: Lowest Alone) - "The Two Slips"
- Concept: a sealed ballot, two slips on the table and one chosen.
- House tint: bone #D8D2C4 with black ink.
- Material: thick card stock. Number cards are bone tiles with heavy black numerals. Slots are
  recessed trays. The holding box is a small tray with a bar across it.
- Motif: the strike. A ruled line through anything cancelled, and a stamped ring around anything that
  wins.
- Display face: a heavy condensed numeral face (e.g. Anton or Bebas Neue) for the title and card
  [THE OWNER'S MESSAGE ENDS HERE. Inferred, to be confirmed with the owner: display face for the
  title and card numerals; signature moment: when choices are revealed, a ruled line strikes through
  each cancelled number one after another, then a stamped ring presses onto the winning card;
  cover art: two bone slips on black, one struck, one ringed (already drawn).]
