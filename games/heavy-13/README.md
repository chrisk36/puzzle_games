# HEAVY 13

A multiplayer browser game for friends. Three scales, thirteen breaks them.

## Run locally

    node server.js

Open http://localhost:3000. Needs Node 18+, no dependencies to install.
Friends on the same Wi-Fi can join at `http://<your-computer's-IP>:3000`.

## Put it online (Render, free)

1. Push this folder to a GitHub repository.
2. On render.com: New → Web Service → pick the repository.
3. Build command: leave empty (or `npm install`). Start command: `node server.js`. Instance type: Free.
4. Share the URL Render gives you. Create a room and send friends the 4-letter code.

The free instance sleeps after 15 idle minutes and takes about a minute to wake.
Rooms live in memory, so a restart or sleep ends any game in progress.

## Tweak the timers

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

- `server.js` — all game rules and the room server
- `public/index.html` — the whole client (markup, styles, script)
