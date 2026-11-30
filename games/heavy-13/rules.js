// Overload: every word of rule text, for the intro, the rulebook and the "?" hints.
// Taken from the game's code (engine.js), which it describes exactly.

export default {
  intro: {
    goal: 'Add weights to three scales without being the one who pushes a scale to 13.',
    bullets: [
      'Each round, everyone secretly picks a colored token and a weight from 0 to 6.',
      'All picks flip at once. Then, one at a time, everyone drops their weight on their scale.',
      'Push a scale to 13 and it breaks: you lose a point for every other weight on it.',
      'After 14 rounds, the lowest scores are crushed.',
    ],
    tags: { players: '2–12 players', length: '30–45 min', type: 'Strategy' },
  },

  tabs: [
    {
      id: 'overview',
      sections: [
        {
          heading: 'Goal',
          body: 'Every round, each player adds one weight to one of three scales. Whoever pushes a scale to its limit breaks it and loses points for the weights it held. After 14 rounds the bottom third of the table is crushed; everyone else survives.',
        },
      ],
    },
    {
      id: 'setup',
      sections: [
        {
          heading: 'Players',
          body: '2 to 12 players, in the room’s seat order. **Clockwise** means down the seat list, wrapping from the last seat to the first.',
        },
        {
          heading: 'The scales',
          body: 'Three scales: red, blue and green. They start empty. A scale breaks when its total reaches **13 or more**. Weights stay on a scale from round to round until it breaks.',
        },
        {
          heading: 'Your hand',
          table: {
            head: ['Piece', 'You get'],
            rows: [
              ['Tokens', '7: 2 red, 2 blue, 2 green and 1 rainbow'],
              ['Weight cards', '7: one each of 0, 1, 2, 3, 4, 5 and 6'],
              ['Pass', '1'],
            ],
          },
          body: 'Each token and each card is used once.',
        },
        {
          heading: 'Rounds',
          body: '14 rounds. After round 7 everyone gets a fresh hand: 7 new tokens, the 7 cards again and a fresh pass. An unused pass does not carry over, so you never hold more than 1.',
        },
        {
          id: 'hidden-hands',
          heading: 'Hidden hands',
          body: 'Nobody can see what anyone else has left in hand. Everyone can see the scales, every score, who has locked in and whose pass is used.',
        },
        {
          heading: 'Priority marker',
          body: 'A random player starts with the priority marker **◆**.',
        },
      ],
    },
    {
      id: 'turn-order',
      sections: [
        {
          id: 'order-of-turns',
          heading: 'Order of turns',
          steps: [
            'Rainbow tokens go first, heaviest rainbow first.',
            'Then everyone else, heaviest weight first.',
            'Players with the same weight go clockwise from the ◆ holder: the holder first, then the next seat, and so on.',
            'Players who pass go after everyone else. Among them the most recent passer goes first, so the first to pass goes last.',
          ],
          example: {
            body: 'Seats: Ana, Bo, Cy, Di. Cy holds ◆. Ana plays red 4, Bo rainbow 2, Cy blue 4, Di green 6.',
            steps: ['Bo (rainbow)', 'Di (6)', 'Cy (4, holds ◆)', 'Ana (4)'],
          },
        },
        {
          id: 'the-priority-marker',
          heading: 'The priority marker',
          body: 'At the end of each round, ◆ moves to the player who was docked points most recently, however long ago that was. If that player already holds it, or nobody has been docked yet, it stays where it is.',
        },
      ],
    },
    {
      id: 'round-flow',
      sections: [
        {
          heading: 'A round',
          steps: [
            '**Choose.** Everyone at once, in secret, locks in one token and one weight card. Once everyone has locked in, the reveal starts.',
            '**Reveal.** Every token and weight flips face-up at the same moment.',
            '**Study time.** Everything stays face-up and the turn order is set. Players can hurry it along.',
            '**Turns.** In turn order, each player drops their weight or passes.',
            '**End of round.** Once every weight is down, the priority marker may move and the next round begins.',
          ],
        },
        {
          id: 'timers',
          heading: 'Timers',
          table: {
            head: ['Phase', 'Time'],
            rows: [
              ['Choose', '2:30'],
              ['Reveal', '0:10'],
              ['Study time', '1:30, shorter if players hurry'],
              ['A turn', '0:30'],
              ['A turn once your pass is used', '0:05'],
            ],
          },
        },
      ],
    },
    {
      id: 'actions',
      sections: [
        {
          id: 'lock-in',
          heading: 'Lock in',
          body: 'While choosing, pick one of your tokens and one of your weight cards and lock them in. The card is your weight and the token decides its scale: a red, blue or green token goes on its own scale, and a **rainbow** token lets you pick any scale when your turn comes.',
        },
        {
          heading: 'Change',
          body: 'Until everyone has locked in, you can take your choice back and pick again.',
        },
        {
          id: 'hurry',
          heading: 'Hurry',
          body: [
            'During study time, each player can press Hurry once. The study time shrinks by the share of players hurrying: half the table hurrying means half the study time. Anyone who has not hurried always keeps at least **15 seconds** after the latest press, and a press never makes the time longer.',
            'When everyone has hurried, turns start at once. Only connected players count, both for the share and for everyone, and they are counted at each press.',
          ],
          example: {
            body: '4 players, 90 seconds of study time. 10 seconds in, Ana hurries (1 of 4): study now ends at 67.5 seconds. At 20 seconds Bo hurries (2 of 4): it ends at 45. At 40 seconds Cy hurries (3 of 4): the share says 22.5, which has passed, and the 15-second floor says 55, later than 45, so it still ends at 45. If Di hurries too, turns start at once.',
          },
        },
        {
          id: 'drop',
          heading: 'Drop',
          body: 'On your turn, put your weight on its scale. If you played a rainbow, this is when you choose the scale.',
        },
        {
          id: 'pass',
          heading: 'Pass',
          body: 'Instead of dropping, you can pass if your pass is unused. When your turn comes back later in the round, you must drop.',
        },
      ],
    },
    {
      id: 'scoring',
      sections: [
        {
          id: 'breaking-a-scale',
          heading: 'Breaking a scale',
          body: 'Everyone starts at 0. If your drop breaks a scale, every other weight on it is cleared and you take **−1 for each weight cleared**. Your own weight stays and starts the scale’s new pile. A drop that does not break a scale costs nothing.',
          example: 'Red holds 4, 3 and 5: 12. Ana drops a 2 and red reaches 14, so it breaks. The 3 weights are cleared and Ana takes −3. Red now holds only Ana’s 2.',
        },
        {
          heading: 'Reading the scales',
          table: {
            head: ['A scale shows', 'Meaning'],
            rows: [
              ['a 4+ breaks it · costs −3', 'Any weight of 4 or more breaks it now, and the player who breaks it takes −3.'],
              ['safe · 8 more to break', 'No single weight can break it now.'],
            ],
          },
        },
      ],
    },
    {
      id: 'edge-cases',
      sections: [
        {
          heading: 'Out of time while choosing',
          body: 'You play a random token and a random weight card from those you have left.',
        },
        {
          id: 'out-of-time-on-your-turn',
          heading: 'Out of time on your turn',
          body: 'Your weight is dropped for you; running out of time never passes. A rainbow goes where it costs you least: a scale it does not break, or else the scale with the fewest weights to clear. Between equal choices it picks red, then blue, then green.',
        },
        {
          heading: 'Zero weights',
          body: 'A 0 can never break a scale, but it is still a weight: clearing it costs the breaker 1.',
        },
        {
          heading: 'Disconnects and leaving',
          body: 'If you lose your connection or leave the room, your seat stays in the Main Match. The timers run their full length and the out-of-time rules play for you. After a lost connection you can come back to your seat at any time.',
        },
        {
          heading: 'Joining',
          body: 'Nobody can join once the Main Match has started.',
        },
      ],
    },
    {
      id: 'end',
      sections: [
        {
          heading: 'When it ends',
          body: 'The Main Match ends after the last turn of round 14.',
        },
        {
          heading: 'Ranking',
          body: 'Highest score first; 0 is the best possible. On a tie, whoever was docked more recently ranks lower. Players who were never docked are all at 0 and share a place.',
        },
        {
          id: 'who-is-crushed',
          heading: 'Who is crushed',
          body: 'The bottom third of the table is crushed: a third of the players, rounded down, and at least 1. Anyone at 0 is safe even in the bottom third, so fewer players can be crushed, or none.',
          table: {
            head: ['Players', 'Crushed'],
            rows: [
              ['2–5', '1'],
              ['6–8', '2'],
              ['9–11', '3'],
              ['12', '4'],
            ],
          },
          example: '6 players finish at 0, 0, −2, −4, −4 and −7. Two are crushed: the −7, and whichever −4 was docked more recently.',
        },
      ],
    },
  ],

  phaseToTab: {
    lobby: 'overview',
    choose: 'actions',
    reveal: 'turn-order',
    study: 'turn-order',
    resolve: 'scoring',
    over: 'end',
  },
};
