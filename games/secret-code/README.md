# Secret Code

A real-time multiplayer browser puzzle game. Everyone sees the same 26 cards (A–Z, numbered 1–26, each with a random color and shape) and the same 5–6 rules. Exactly one set of 4 cards satisfies every rule. The first player to submit it wins the round.

- One shared room, no room codes, up to 8 players (more people can spectate).
- One guess per player per round. A wrong guess locks you out until the next round, and refreshing the page doesn't undo that.
- After a wrong guess, you (and only you) see your 4 cards outlined and each rule marked ✓ or ✗ for them, with the working. The correct cards stay hidden until the round ends. Then the results screen has a **Correct answer / Your guess** switch.
- No time limit until someone guesses. The first guess starts a **45-second countdown** for everyone else. When it runs out, the round ends and the answer is revealed. Any player can also choose **End round and reveal** (with a confirm step).
- Scores last for the session and are kept in memory only. **Reset game** (between rounds, with a confirm step) sets every score to 0, restarts at round 1, and sends everyone back to the lobby.

## Run it

Secret Code is served by the hub at `/devils-plan/season-3/secret-code`. See the
[root README](../../README.md) to run it locally (`npm start` from the repo root), test it
(`npm test`, which includes this folder's tests) and deploy it.

Open a few browser windows to play against yourself. Each private/incognito window, or each different browser, counts as a separate player. If you open a second tab in the **same** window, the game asks whether to continue there as the same player or join as a new player.

Secret Code is a fan-made recreation of a game from The Devil's Plan Season 3, a Netflix original
series produced by TEO. Unofficial and non-commercial. Not affiliated with or endorsed by Netflix or TEO.

## How it works

```
server.js          attach(server, basePath): Express (static files) and Socket.IO at
                   <basePath>/socket.io. Holds no game logic. createServer() runs it alone (tests).
src/room.js        Room state: players, rounds, scores, validation. Authoritative.
src/puzzle.js      Pure puzzle engine: board, rule templates, evaluator, generator.
public/            Plain HTML/CSS/JS client (no build step).
test/              node:test suites.
```

**Server authority.** The server generates every puzzle and checks every submission. It validates that the sender is a seated, active player who hasn't guessed yet and that the guess is exactly 4 distinct letters A–Z. Clients receive only the board and the rule text. The solution leaves the server only after the round ends.

**Rooms.** There is one shared room ("main") for now, but the server already keeps a Room per room id and broadcasts with Socket.IO rooms. To add room codes, see the comment at the top of `server.js`.

**Identity.** The username is the hub-wide one (stored by the hub under `hub.username`) and is prefilled on the join screen. On join, the server issues a secret player token, which the browser stores in `localStorage` (and in `sessionStorage` for the current tab). After a refresh or reconnect, the client presents the token and gets back the same player: name, score, and round status, including a lockout. Other clients only ever see a separate public ID.

**Disconnects.** The player list shows each player's connection status. When the server checks whether everyone has answered, it ignores players who have been disconnected for more than 10 seconds. A quick refresh doesn't end a round. Players who stay disconnected for 3 minutes are removed between rounds.

### Puzzle generation

1. Randomize colors and shapes on all 26 cards. Every color and shape appears at least twice.
2. Pick a hidden 4-card solution.
3. Build every rule from the template library that the solution satisfies. The library covers sums, numbers of different colors or shapes, sums and differences of two cards, range, most or least common color or shape, color and shape counts, even/odd/prime/multiples of 3, adjacent letters, letter positions, and "the Nth card is …". Rules that rely on "most/least common" are skipped when the board has a tie.
4. Drop any rule that alone matches fewer than 150 of the 14,950 combinations (it would nearly give the answer away) or more than about 85% of them (it would say almost nothing).
5. Search for 5–6 rules from **different families** whose combination leaves exactly one of the 14,950 combinations. Each rule must be **necessary**: removing any one of them leaves more than one solution.
6. Confirm the result by brute force over all 14,950 combinations. If any check fails, start over.

A puzzle takes about 5–10 ms to generate. `test/puzzle.test.js` generates 500 puzzles and checks every property above for each.
