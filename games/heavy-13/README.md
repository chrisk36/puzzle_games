# HEAVY 13

A multiplayer browser game for friends. Three scales, thirteen breaks them. Served by the hub at
`/devils-plan/season-3/heavy-13`. To run or deploy it, see the [root README](../../README.md).

Heavy 13 is a fan-made recreation of a game from The Devil's Plan Season 3, a Netflix original
series produced by TEO. Unofficial and non-commercial. Not affiliated with or endorsed by Netflix or TEO.

## How it plays

- Up to 12 players per room. Rooms have 4-letter codes; the invite link is
  `<site>/devils-plan/season-3/heavy-13#ABCD`.
- 14 rounds. Each round: choose a token and a weight, everything is revealed, a study period
  (which players can Hurry), then turns. Full rules are in the in-game "How to play".
- Rooms live in memory. A restart or Render sleep ends any game in progress.

## Timers

Set environment variables (Render: Environment tab), in seconds:

| Variable | Default | What |
|---|---|---|
| `CHOOSE_SECONDS` | 150 | Time to lock in a token and card |
| `REVEAL_SECONDS` | 10 | Everything face-up before study time starts |
| `STUDY_SECONDS` | 90 | Everything face-up before turns begin |
| `HURRY_FLOOR_SECONDS` | 15 | Time players who did not press Hurry always keep |
| `TURN_SECONDS` | 30 | A player's turn to drop or pass |
| `NO_PASS_TURN_SECONDS` | 5 | A player's turn once their pass is used up |

## Files

- `server.js` — all game rules and the room server. Exports `attach(server, basePath)`; the
  real-time channel is Server-Sent Events at `<basePath>/api/events`.
- `public/index.html` — the whole client (markup, styles, script). `%BASE_PATH%` is filled in
  by the server.
