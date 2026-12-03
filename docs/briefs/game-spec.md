# Game spec: the owner's brief (verbatim where quoted) plus approved decisions

Current names: Heavy 13 is **Overload** (`games/overload`) and Secret Code is **Hidden Code**
(`games/hidden-code`), credited on their intro pages as fan versions of those games from The
Devil's Plan, Season 3. The four other games are originals: Twenty or One, Called Shot, Hold Out and
Lowest Alone. The brief below is kept as written, so it uses the earlier names.

## Approved decisions (binding)
- The site is a neutral party-game hub named **Parlor**. Footer on every page: "Unofficial fan project. Not affiliated with Netflix."
- The four new games use ORIGINAL names and must NEVER use the show's game names, the show's name, or "Devil's Plan" anywhere (files, UI, rules, comments, tests):
  - Equation Hi-Lo  -> **Twenty or One**  (id `twenty-or-one`)
  - Sniper Hold'em  -> **Called Shot**    (id `called-shot`). Use "call" vocabulary instead of "snipe": a *call* = hand type + name number; a hand that matches a call is *called*; the game-specific rulebook tab is "Calls" (id `calls`). The other game-specific tab is "Hand rankings" (id `hand-rankings`).
  - Time Auction    -> **Hold Out**       (id `hold-out`)
  - Remove One      -> **Lowest Alone**   (id `lowest-alone`)
- Heavy 13 and Secret Code (existing games, tagged Season 3) keep their game logic exactly.
- Every game is a free-for-all: each player competes alone. No teams.
- Vocabulary: "Main Match" for a game session. "Pieces" for score/currency only where a game has no chips or tokens of its own.
- **Called Shot change from the owner (2026-12-02): the board comes out 2, then 1, then 1, with a betting round after each (three betting rounds), replacing HAND FLOW steps 3-6 below.** Rounds 2 and 3 start like round 2 did; a round skipped at the cap still turns its board card.
- **Called Shot target raised by the owner (2026-12-02), +25 at every table size: 100 for 2-5 players, then floor(60N / (N-1)) + 23 (95, 93, 91 for 6, 7, 8), replacing COMPONENTS' target T below.** Above 75, not everyone but one can get safe any more, so more players finish bust; that is accepted.
- **Twenty or One from the owner (2026-12-02): the play screen never works out an equation's result before the showdown (not while building, not after locking in); players calculate it themselves. The showdown shows every result as before.**
- **Called Shot call timer set by the owner (2026-12-02): 30 s per call or pass (timeout: pass), replacing the SNIPE PHASE's 20s below.** The surplus split stays 20 s.
- **Called Shot fix from the owner: high-card calls start at 7, not 6.** (Only offer combinations that can actually exist with 6 cards; with 6 cards a high-card hand needs 6 distinct values and no 5 in a row, so its highest card is at least 7.)

### Approved assumptions
Site and flow
- One room system handles codes, seats, host and the waiting room for every game (already built: lib/rooms.js, hub/static/room.js).
- Ready toggle is shown but doesn't block Start. Start needs only the minimum player count.
- Host leaves -> next seat becomes host. Nobody joins after the Main Match starts (except Secret Code between rounds). Empty rooms close after 10 minutes. Play again keeps everyone in the same room.
- Disconnects: for 30s the player's timers run as normal. After that every decision they owe is settled immediately with the timeout default (instantly, not after the full timer).

Twenty or One (Equation Hi-Lo)
- Deal goes seat by seat; when someone must answer an x card (discard + or -), the deal waits for them (15s).
- An x that gets discarded because + and - are both gone still gives its replacement number card (otherwise the 4-number invariant breaks).
- Raising to exactly the cap is always allowed, even if it's less than a full min raise. Once everyone still in is at the cap, betting skips ahead.
- Betting round 2 starts with the same first actor as round 1 (next one still in, if they folded).
- Distance tie-break compares each player's single highest card (value, then suit); lowest card for Low.
- If everyone folds in the equation phase, the pot carries over.
- Hand limit is a waiting-room setting (default 15; registry setting id `handLimit`). Players with equal chips at the end share a place.

Called Shot (Sniper Hold'em)
- T is set from the player count at the start and doesn't change.
- Call picker only offers combinations that can exist (straights 5-10, high card **7**-10, etc.). A combination already called this hand can't be called again.
- Safety check repeats until nobody remaining is at T or above, highest stack first; surplus can go to any remaining player, so someone pushed to T by surplus is safe in the same check.

Hold Out (Time Auction)
- Hold time is measured by when the server receives press and release; network delay counts against the player. Releases that land in the same 0.1s tick are simultaneous.
- A bidder with 0.0s left releases the instant the auction starts (bid 0.0).
- Disconnecting releases the button immediately (as the game's own rule says), not after 30s.
- Ties at the end on tokens and time: shared place.

Lowest Alone (Remove One)
- If nobody has ever won a round, tied players share a place.

Existing games
- Rule text on the play screens moves to the rulebooks (e.g. Heavy 13's "Tie: seat order from ◆", "First to pass goes last"; Secret Code's "Cards are read A → Z" note). State stays (e.g. a scale's "a 5+ breaks it · costs −3").

---

## Owner's spec, verbatim

==============================================================
UI CHANGES (excerpt)
==============================================================
VISUAL THEME
- Dark ink background #0F1220, raised surfaces #1A1F33, borders #2E3554, body text #EEF0F7, muted text #A3A9C2.
- Amber #FFB84D for primary actions (dark text #1A1300), blue #6EA8FF as the secondary accent.
- Space Grotesk for headings and codes, Inter for body.
- Rounded 12-20px corners, no gradients, no emoji icons.
- Text contrast at least 4.5:1.

VOCABULARY
- "Pieces" for score/currency where a game has no chips or tokens of its own, "Main Match" for a game session.

RESPONSIVE
- Cards stack and the join card goes full width on phones.
- Touch targets at least 44px.

==============================================================
RULES AND HELP SYSTEM (applies to every game)
==============================================================
PRINCIPLE
- The play screen contains no instructional text. No rule paragraphs, no "how to play" blurbs, no explanatory captions next to controls. The play screen shows only state (cards, chips, timers, scores, whose turn) and actions (buttons labelled with a verb).
- All rules live in one place per game: a rules data file. Three UI surfaces read from it. Never hardcode rule text in a component.

SURFACE 1 - GAME INTRO (shown when a game card is clicked)
- A page/panel shown before New game / Join game. Top-level only:
  - one-sentence goal
  - 3 to 5 short bullets covering how a round goes and how you win
  - tags: player count, typical length, type
  - buttons: New game, Join game, and "Full rules"
- Must fit on one phone screen without scrolling. No edge cases, no timers, no tie-breaks here.

SURFACE 2 - RULEBOOK (the full reference, tabbed)
- Opens from "Full rules" on the intro and from a persistent "Rules" button on the play screen and in the waiting room.
- In-game it opens as an overlay (side drawer on desktop, bottom sheet on phones). It never pauses or hides game state: timers keep running and stay visible, and if it becomes the player's turn while it is open, show a "Your turn" banner on the overlay.
- Organised as tabs, in this fixed order so every game feels the same. Omit a tab only if the game truly has nothing for it:
  1. Overview   - goal and win condition in 2-3 sentences
  2. Setup      - components, starting chips/cards, player count
  3. Turn order - who acts first, direction, how it rotates
  4. Round flow - numbered steps of one round, in order
  5. Actions    - every action a player can take and its limits
  6. Scoring    - how points/chips/tokens are won, payouts, splits
  7. Tie-breaks & edge cases - ties, timeouts, disconnects, odd chips, invalid moves
  8. End of game - when it ends and how the ranking is decided
- Game-specific tabs are allowed after Round flow where a game needs one, for example "Hand rankings" and "Sniping" for Sniper Hold'em, "Building equations" for Equation Hi-Lo, "The button" for Time Auction, "Holding box" for Remove One.
- Each tab: short headed sections, numbered steps for sequences, small tables for rankings and payouts, one worked example where it helps (e.g. a sample equation, a sniped hand, a tied auction). No tab longer than about two phone screens.
- Context-aware opening: when opened during play, default to the tab that matches the current phase (betting round -> Actions, snipe phase -> Sniping, showdown -> Scoring, waiting room -> Overview). When opened from the intro, default to Overview.

SURFACE 3 - CONTEXTUAL HINTS (minimal, optional)
- A small "?" icon may sit beside a complex control or phase label. Clicking it opens the Rulebook at the relevant tab and section. It does not show an inline tooltip paragraph.
- Disabled actions may show a one-line reason on hover/tap (e.g. "Bet is capped at 12 this hand"). That is state, not instruction, and is the only rule-adjacent text allowed on the play screen.

DATA STRUCTURE
- One file per game, e.g. /games/<slug>/rules.ts [here: games/<id>/rules.js], exporting:
  { intro: { goal, bullets[], tags }, tabs: [{ id, label, sections: [{ heading, body, steps?, table?, example? }] }], phaseToTab: { <phaseId>: <tabId> } }
- Write the rule text for the four new games from the GAMES TO ADD spec below.

ACCEPTANCE CHECKS
- No play-screen component contains a sentence explaining a rule.
- Every game has an intro that fits one phone screen.
- Every rule in the spec appears in exactly one tab of that game's rulebook.
- Opening the rulebook mid-turn never stops a timer or hides whose turn it is.

==============================================================
EXISTING GAMES
==============================================================
- Keep Heavy-13 and Secret Code game logic exactly as implemented.
- Restyle their screens to the theme above.
- Derive their intro and rulebook content from the existing game logic, and move any rule text currently embedded in their play screens into their rules files (e.g. Heavy-13's turn order becomes its Turn order tab).
- Take their descriptions and player counts from the code.

==============================================================
GAMES TO ADD - FULL RULES
==============================================================
GLOBAL RULES FOR ALL FOUR GAMES
- Server-authoritative: all shuffles, timers, and hidden info live on the server. Clients only receive what that player may see.
- Every timer runs on server time. Show a visible countdown.
- Disconnect: player has 30s to rejoin. Until then their timers keep running and the timeout default applies. After 30s they stay seated and every decision uses the timeout default.
- Every player competes alone. No teams.
- End of game: show a ranked results table, then "Play again" (host).

--------------------------------------------------------------
1. EQUATION HI-LO -> "Twenty or One"   (2-8 players)
--------------------------------------------------------------
GOAL: win chips by building an equation closest to 20 (High) or closest to 1 (Low).

COMPONENTS
- Deck (52): 44 number cards = values 0-10 in four suits ranked Gold > Silver > Bronze > Dirt (one card per value/suit), plus 4 multiply cards (x) and 4 square-root cards (sqrt).
- Every player starts each hand with three operator cards: +, -, /.
- Starting chips: 50 each. Ante: 1 chip per hand.

HAND FLOW
1. Ante. Everyone pays 1 chip to the pot. Fresh shuffled deck.
2. Hidden card. Each player gets 1 face-down card, visible only to them. It must be a number: if x or sqrt is drawn, show it publicly, return it to the deck, reshuffle, redraw until a number appears.
3. Open cards. Each player gets 2 face-up cards, visible to all. Special cards (apply whenever dealt face-up, here and in step 5):
   - sqrt: player keeps it and immediately draws 1 extra face-up number card.
   - x: player keeps it, must discard their + or their - (their choice, 15s, default discards +), then draws 1 extra face-up number card. The / can never be discarded. If the player has neither + nor - left, the x itself is discarded instead.
   - If the extra card is itself x or sqrt, apply the rule again.
4. Betting round 1.
5. Fourth card. Each player still in gets 1 more face-up card (special-card rules apply).
   INVARIANT: every player now holds exactly 4 number cards, exactly 3 binary operators, and 0+ sqrt cards.
6. Betting round 2.
7. Equation phase (90s, all players at once, hidden from others).
8. Showdown and payout.

BETTING (both rounds)
- First hand: random first actor. Each later hand: first actor moves one seat clockwise. Action goes clockwise.
- Actions: check, bet, call, raise, fold. Min bet 1. Min raise = size of the previous bet/raise.
- Cap: no player may commit more in one hand (ante included) than the smallest stack, measured at hand start, among players dealt in. This removes side pots.
- Round ends when all non-folded players have matched or checked.
- Action timer 30s. Timeout = check if legal, otherwise fold.
- If only one player remains, they win the pot immediately; skip steps 5-8.

EQUATION PHASE
- Player chooses a declaration: HIGH, LOW, or SWING.
- HIGH or LOW: build one equation. SWING: build two equations from the same cards, one aimed at 20 and one at 1.
- An equation must use ALL 4 number cards and ALL 3 binary operators, alternating: N op N op N op N. No parentheses.
- Each sqrt card must be attached to exactly one number card and applies to that number only (sqrt 9 = 3, not sqrt of a sub-expression). One sqrt per number. All sqrt cards must be used.
- Evaluate with standard precedence: x and / first, left to right, then + and -, left to right. Results may be fractions or negative.
- Use exact rational arithmetic where possible; when sqrt gives an irrational, use floats and treat differences < 1e-9 as equal.
- Division by zero is invalid. "Lock in" is disabled while the equation is invalid or incomplete.
- Timeout at 90s: if the current arrangement is valid and a declaration is chosen, submit it. Otherwise the player folds.
- Declarations and equations are revealed simultaneously.

SHOWDOWN
- distance = |result - 20| for High, |result - 1| for Low.
- High side: smallest distance wins. Tie on distance: the player holding the highest number card wins; if equal value, higher suit.
- Low side: smallest distance wins. Tie on distance: the player holding the lowest number card wins; if equal value, lower suit (Dirt beats Bronze beats Silver beats Gold).
- Tie-breaks look at all 4 of a player's number cards. Cards are unique, so ties always resolve.
- Payout:
  - Both sides have a winner: split the pot in half. Odd chip goes to the High winner.
  - Everyone declared the same side: that side's winner takes all.
  - SWING: the player must win BOTH sides outright (including tie-breaks) and then takes the whole pot. If they lose either side they win nothing, and each side goes to the best non-swing player on it. If a side then has no eligible player, the other side's winner takes the whole pot. If no eligible player exists at all, the pot carries over to the next hand.
- Reveal everyone's hidden card, equation, and result at showdown.

END OF GAME
- A player with 0 chips after a showdown is out (ranked by bust order, earliest bust = last place).
- Game ends when one player holds all chips, or after the host-set hand limit (default 15). Rank by chips.

--------------------------------------------------------------
2. SNIPER HOLD'EM -> "Called Shot"   (2-8 players)  [snipe = "call" in our UI]
--------------------------------------------------------------
GOAL: reach the target chip count to finish safe. Last player not safe loses.

COMPONENTS
- Deck (40): numbers 1-10, four copies of each. No suits.
- Starting chips: 60 each.
- Target T: 75 for 2-5 players. For 6+ players T = floor(60*N / (N-1)) - 2  (6 players: 70, 7: 68, 8: 66), because 75 is unreachable for everyone at larger tables.

HAND FLOW
1. Ante: every active player pays 1 chip. Fresh shuffled deck.
2. Deal 2 private hole cards to each player.
3. Reveal 2 community cards.
4. Betting round 1.
5. Reveal 2 more community cards (4 total).
6. Betting round 2.
7. Snipe phase.
8. Showdown and payout.
9. Safety check.

BETTING
- Starting player: random on hand 1, then rotates clockwise each hand. Action clockwise.
- Actions: check, bet, call, raise, fold. Min bet 1, min raise = size of previous bet/raise.
- Cap: no player may commit more in one hand (ante included) than the smallest stack among active players at hand start. No side pots.
- Round ends when all non-folded players have matched or checked.
- Action timer 30s. Timeout = check if legal, otherwise fold.
- If all but one fold, that player takes the pot; skip steps 5-8.

HANDS
- Best 5 cards from the 6 available (2 hole + 4 community).
- Ranking, high to low:
  1. Four of a kind
  2. Full house
  3. Straight (5 consecutive numbers; 1 is low; no wrap-around, so 10-1-2-3-4 is NOT a straight)
  4. Three of a kind
  5. Two pair
  6. One pair
  7. High card
- A hand's "name number": four of a kind = the quad value; full house = the triple value; straight = its highest card; three of a kind = the triple value; two pair = the higher pair; one pair = the pair value; high card = the highest card.
- When several 5-card hands of the same type are possible, the player's hand is the one with the highest name number.

SNIPE PHASE  [our UI: "Calls"]
- Starting player first, then clockwise, each non-folded player may declare ONE snipe or pass. Snipes are public as they are made.
- A snipe = hand type + name number, e.g. "8 straight", "3 full house", "10 pair".
- Timer 20s. Timeout = pass.
- At showdown, any player whose hand has exactly that type AND name number is sniped: their hand ranks below every unsniped hand. They do not fall back to a second-best hand.
- A snipe hits every matching player, including the sniper.

SHOWDOWN
- Reveal all hole cards. Best unsniped hand takes the whole pot.
- Tie-breaks between unsniped hands of the same type, in order:
  1. higher name number
  2. higher single hole card
  3. higher sum of the two hole cards
  4. still tied: split the pot evenly among tied players
- If every remaining hand was sniped: split the pot evenly among them.
- Odd chips from a split are handed out one at a time, starting with the starting player and going clockwise among the tied players.
- No conventional kickers are used.

SAFETY AND END OF GAME
- After payout, any player with chips >= T is SAFE: they leave the table, T chips are removed from play, and they must give all surplus chips to remaining players (any split they choose, 20s; default = spread evenly, remainder to the lowest stack). Any remaining player at 0 chips must receive at least 1 if surplus exists.
- If several players reach T on the same hand, process in order of highest chip count first.
- A remaining player at 0 chips after surplus is distributed is bust and out.
- Game ends when at most one non-safe, non-bust player remains.
- Ranking: safe players in the order they got safe, then the last remaining player, then bust players (latest bust ranks higher).

--------------------------------------------------------------
3. TIME AUCTION -> "Hold Out"   (3-8 players)
--------------------------------------------------------------
GOAL: win the most victory tokens by bidding time from a hidden bank.

SETUP
- Each player gets a time bank of 600.0 seconds, tracked in 0.1s.
- 19 rounds.
- Banks are HIDDEN from everyone, including the owner, until the game ends. Players must track their own spending.
- Public scoreboard shows only token counts and the round number.

THE BUTTON
- One large hold-to-bid button. Held = pointer/touch down on it or spacebar down. Releasing, losing window focus, or disconnecting counts as a release. A release is final for that round.

ROUND FLOW
1. Ready (up to 15s): prompt to press and hold. When every player is holding, or the 15s expires, go to step 2. Anyone not holding at that moment sits the round out.
2. Countdown (5s): players holding may release to opt out. Opting out costs no time.
3. Auction: everyone still holding at the end of the countdown is a bidder. A shared round clock counts up from 0.0. Each bidder's bank drains in real time while they hold.
   - A bidder's bid = server-measured hold time, floored to 0.1s, and that amount is deducted from their bank. Every bidder pays their own bid, win or lose.
   - If a bank reaches 0.0 the button auto-releases at that instant.
   - Bidders see only the round clock and their own held/released state. They never see who else is still holding.
4. Round end: the round ends the moment only one bidder is still holding. That bidder wins; their clock stops and their bid is the round-clock value at that moment (floored to 0.1s).

OUTCOMES AND EDGE CASES
- Exactly one bidder after the countdown: they win immediately with a bid of 0.0s.
- No bidders: no token awarded.
- The last two (or more) bidders release in the same 0.1s tick: tie, no token awarded, and all of them still pay their bids.
- Winner receives 1 victory token.
- Announcement after each round: winner's name and winning time only, or "No winner". Never reveal who else bid or what they bid.
- 5s pause between rounds.

END OF GAME (after round 19)
- Reveal every player's remaining bank.
- Rank by tokens, most first. Tie: more time remaining ranks higher. Still tied: shared place.

--------------------------------------------------------------
4. REMOVE ONE -> "Lowest Alone"   (3-8 players)
--------------------------------------------------------------
GOAL: score points by playing the lowest number that nobody else plays.

SETUP
- Each player has a personal hand of 8 cards numbered 1-8.
- 18 rounds, in three cycles of 6 (rounds 1-6, 7-12, 13-18).
- Each player has a HOLDING BOX (max 1 card), empty at cycle start.

ROUND FLOW
1. Select (30s): each player secretly places 2 cards from their hand face-down, one in the LEFT slot and one in the RIGHT slot. The card in their holding box is not in hand and cannot be chosen. Timeout = 2 random legal cards.
2. Reveal: all players' two cards flip face-up at the same time.
3. Choose (20s): each player secretly picks LEFT or RIGHT as the card they play. Timeout = random.
4. Reveal choices at the same time.
5. Resolve:
   - Any number played by 2 or more players is cancelled.
   - Among the remaining played cards, the lowest number wins.
   - Winner gets points equal to that number, plus 1 victory token.
   - If every played card was cancelled: no winner, no points.
6. Cleanup, per player:
   - The played card is discarded for the rest of the cycle.
   - The card that was in the holding box returns to hand.
   - The unplayed card goes into the holding box (unavailable next round only).

CYCLE RESET
- After rounds 6 and 12, every player gets a fresh hand of 1-8 and an empty holding box. Points and tokens carry over.
- Check: the card counts work out exactly. In round 6 of a cycle a player has 2 selectable cards, so both are forced.

PUBLIC INFORMATION
- Always visible to all: every player's points, tokens, discarded cards, and holding-box card. Hands themselves are hidden.

END OF GAME (after round 18)
- Final score = points + 1 bonus point per victory token.
- Rank by final score. Tie: more victory tokens. Still tied: the player who won a round most recently ranks higher.
