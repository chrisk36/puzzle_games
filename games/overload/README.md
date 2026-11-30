# Overload

Three scales, thirteen breaks them. 2 to 12 players add one weight a round to a red, blue or green
scale; whoever pushes a scale to 13 loses a point for every other weight on it. After 14 rounds the
bottom third is crushed. Played in a Parlor room: `/games/overload` opens the intro, and the room
system (`lib/rooms.js`) handles codes, seats, the waiting room and the results table. A fan
version of Heavy 13 from The Devil's Plan, Season 3; old `/games/heavy-13` links redirect here.

The full rules are in `rules.js` (the intro, the rulebook and the "?" hints all read it).

## Files

- `engine.js`: every rule, all hidden information and every timer, behind the room system's
  engine interface (see `games/README.md`). Exports `createMatch`, `timersFromEnv` and
  `standingsOf` (the end-of-game ranking and who is crushed).
- `rules.js`: all rule text, as data.
- `public/client.js` + `public/client.css`: the play screen (scales, turn order, the table, your
  hand, your move, the log). State and actions only; no rule text.
- `public/identity.css`: the game's look on the site (cover, intro header, table area).
- `test/engine.test.js`: engine tests with a fake clock and seeded randomness: every rule, timer
  and default.
- `test/verify.test.js`: hidden information scanned at every step of whole matches, a seeded fuzz
  of garbage actions with invariants (weights conserved, hands, turn queue), presence and dispose.

Run them with `node --test games/overload/test/*.test.js` (Node 22 does not take a folder there).

## Timers

Set environment variables, in seconds (fractions allowed). They are read when a Main Match starts.

| Variable | Default | What |
|---|---|---|
| `CHOOSE_SECONDS` | 150 | Time to lock in a token and a weight |
| `REVEAL_SECONDS` | 10 | Everything face-up before study time starts |
| `STUDY_SECONDS` | 90 | Everything face-up before turns begin |
| `HURRY_FLOOR_SECONDS` | 15 | Time players who did not press Hurry always keep |
| `TURN_SECONDS` | 30 | A player's turn to drop or pass |
| `NO_PASS_TURN_SECONDS` | 5 | A player's turn once their pass is used up |

## Disconnects

This game keeps its own rule: a seat whose player is gone or has left stays in the Main Match, its
timers run their full length and the timeout defaults play for it. Hurry counts only connected
players.
