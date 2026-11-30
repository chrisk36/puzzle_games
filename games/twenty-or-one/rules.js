// Twenty or One: every word of rule text, for the intro, the rulebook and the "?" hints. The
// engine (engine.js) and the equation maths (public/equation.js) do exactly what this says.

export default {
  intro: {
    goal: 'Win chips by building an equation that lands closest to 20 or closest to 1.',
    bullets: [
      'Four number cards each (one hidden), plus +, − and ÷.',
      'Bet over two rounds as the cards come out, or fold.',
      'Build one equation from all your cards and declare High (20), Low (1) or Swing (both).',
      'Closest to 20 and closest to 1 split the pot. Most chips at the end wins.',
    ],
    tags: { players: '2–8 players', length: '30–45 min', type: 'Betting' },
  },

  tabs: [
    {
      id: 'overview',
      sections: [
        {
          heading: 'Goal',
          body: 'Win chips by building an equation that lands closest to **20** (High) or closest to **1** (Low). Each hand you bet on your cards, then build your equation in secret. Everyone plays for themselves; whoever holds the most chips at the end wins.',
        },
      ],
    },
    {
      id: 'setup',
      sections: [
        {
          heading: 'Players',
          body: '2 to 8 players.',
        },
        {
          heading: 'The deck',
          body: '52 cards, freshly shuffled for every hand.',
          table: {
            head: ['Cards', 'How many'],
            rows: [
              ['Numbers 0 to 10, one of each in four suits', '44'],
              ['Multiply (×)', '4'],
              ['Square root (√)', '4'],
            ],
          },
        },
        {
          heading: 'Suits',
          body: 'Suits rank **Gold** (highest), **Silver**, **Bronze**, **Dirt** (lowest). They only matter for tie-breaks.',
        },
        {
          heading: 'Operators',
          body: 'At the start of every hand each player gets three operator cards: **+**, **−** and **÷**.',
        },
        {
          heading: 'Chips',
          body: 'Everyone starts with **50** chips. The host sets the hand limit in the waiting room: 15 hands unless changed.',
        },
      ],
    },
    {
      id: 'turn-order',
      sections: [
        {
          heading: 'The first player',
          body: 'In the first hand a random player goes first. Each later hand, the first player moves one seat clockwise, skipping players who are out.',
        },
        {
          heading: 'Dealing',
          body: 'Cards are dealt one at a time, clockwise from the first player: everyone’s hidden card, then one open card each, then a second open card each. The deal waits while a player decides what a × makes them discard.',
        },
        {
          heading: 'Betting',
          body: 'Betting goes clockwise from the first player. Betting round 2 starts with the same player as round 1, or with the next player clockwise who is still in if they folded.',
        },
        {
          heading: 'Equations',
          body: 'There are no turns while building equations: everyone works at the same time.',
        },
      ],
    },
    {
      id: 'round-flow',
      sections: [
        {
          heading: 'A hand',
          steps: [
            'Ante: everyone pays 1 chip into the pot.',
            'Hidden card: each player gets one card face down that only they can see.',
            'Open cards: each player gets two cards face up.',
            'Betting round 1.',
            'Fourth card: each player still in gets one more card face up.',
            'Betting round 2.',
            'Equations: everyone builds an equation in secret.',
            'Showdown: everyone’s declaration, equation, result and hidden card are revealed at the same moment, and the pot is paid out. The reveal stays on screen for 10 seconds, then the next hand starts.',
          ],
        },
        {
          id: 'the-hidden-card',
          heading: 'The hidden card',
          body: 'Your hidden card is always a number. If a × or √ comes up for it, it is shown to everyone, shuffled back into the deck, and another card is drawn until a number comes up.',
        },
        {
          id: 'special-cards',
          heading: 'Special cards',
          body: 'Face-up specials work the same for the open cards and the fourth card.',
          table: {
            head: ['Card', 'What happens'],
            rows: [
              ['√', 'Keep it, and draw one more face-up card at once.'],
              ['×', 'Keep it as an operator. Discard your + or your − (your choice), then draw one more face-up card.'],
            ],
          },
        },
        {
          heading: 'When a × has nothing to replace',
          body: [
            'The ÷ is never discarded. If you have only one of + and − left, that one is discarded without asking. If you have neither, the × itself is discarded instead, and you still draw the extra card.',
            'If an extra card is another × or √, the same rule applies again.',
          ],
        },
        {
          heading: 'What everyone ends up with',
          body: 'After the fourth card, every player still in holds exactly **4 number cards** (the hidden one included), **3 operators** (from +, −, ÷ and any × kept) and any number of √ cards.',
        },
        {
          id: 'everyone-else-folds',
          heading: 'Everyone else folds',
          body: 'If only one player is left in during betting, they take the whole pot at once. The hand ends there: no more cards, no equations, and the winner’s hidden card stays hidden. The result stays on screen for 5 seconds.',
        },
      ],
    },
    {
      id: 'building-equations',
      label: 'Building equations',
      sections: [
        {
          heading: 'The shape',
          body: 'Use all 4 number cards and all 3 operators, alternating: number, operator, number, operator, number, operator, number. There are no parentheses.',
        },
        {
          id: 'square-roots',
          heading: 'Square roots',
          body: 'Every √ card must be used. Attach each one to a different number card; it takes the square root of that number only (√9 is 3). A number can carry at most one √.',
        },
        {
          heading: 'Order of operations',
          steps: ['Square roots first.', '× and ÷, from left to right.', 'Then + and −, from left to right.'],
          body: 'Results can be fractions or negative.',
        },
        {
          heading: 'Exact results',
          body: 'Results are worked out exactly, as fractions. When a square root is not a whole number (like √2), decimals are used instead, and two results less than 0.000000001 apart count as equal.',
        },
        {
          heading: 'Dividing by zero',
          body: 'An equation that divides by 0 (or by √0) is invalid, and so is one with a √ card left over. Lock in stays off until your equation is valid.',
        },
        {
          id: 'declare',
          heading: 'Declare',
          table: {
            head: ['Declaration', 'Equations', 'Aims for'],
            rows: [
              ['High', '1', '20'],
              ['Low', '1', '1'],
              ['Swing', '2, each using all your cards', '20 with one, 1 with the other'],
            ],
          },
        },
        {
          id: 'building-and-locking-in',
          heading: 'Building and locking in',
          body: [
            'Your equation starts filled in: numbers in the order they were dealt, operators in the order you got them, any √ on the first numbers. Tap two numbers, or two operators, to swap them; tap √ under a number to put a square root on it or take it off.',
            'Choose High, Low or Swing, then lock in. Nobody else sees your work. A locked-in equation can’t be changed, and you can’t fold during the equations.',
          ],
        },
        {
          heading: 'Worked example',
          example: {
            body: 'You hold 9, 3, 6 and 4, the operators ÷, × and + (your − went for the ×), and one √. You put the √ on the 4 and arrange **9 ÷ 3 × 6 + √4**.',
            steps: ['√4 = 2.', '× and ÷ from the left: 9 ÷ 3 = 3, then 3 × 6 = 18.', 'Then +: 18 + 2 = 20, exactly 0 away from 20.'],
          },
        },
      ],
    },
    {
      id: 'actions',
      sections: [
        {
          heading: 'Betting',
          table: {
            head: ['Action', 'What it does'],
            rows: [
              ['Check', 'Pass without betting, when there is no bet to match.'],
              ['Bet', 'Make the first bet of the round: at least 1 chip.'],
              ['Call', 'Match the highest bet this round.'],
              ['Raise', 'Increase the highest bet by at least the size of the last bet or raise.'],
              ['Fold', 'Give up the hand. Chips you put in stay in the pot.'],
            ],
          },
        },
        {
          id: 'the-cap',
          heading: 'The cap',
          body: [
            'Nobody can put more than the **cap** into one hand, ante included. The cap is the smallest stack among the players dealt in, counted at the start of the hand, so there are never side pots.',
            'Raising exactly to the cap is always allowed, even when that is less than a full raise. Once everyone still in has reached the cap, the rest of the betting is skipped.',
          ],
        },
        {
          heading: 'End of a betting round',
          body: 'A betting round ends when everyone still in has checked or matched the highest bet.',
        },
      ],
    },
    {
      id: 'scoring',
      sections: [
        {
          heading: 'Distance',
          body: 'Each equation is scored by how far its result is from its target: the distance from 20 for High, from 1 for Low. On each side the smallest distance wins.',
        },
        {
          heading: 'Who competes on each side',
          body: 'High and Swing players compete for the High side. Low and Swing players compete for the Low side.',
        },
        {
          heading: 'Payouts',
          table: {
            head: ['Result', 'Payout'],
            rows: [
              ['Both sides have a winner', 'The pot is split in half. An odd chip goes to the High winner.'],
              ['Only one side has a winner (for example, everyone declared High)', 'That winner takes the whole pot.'],
              ['Nobody can win either side', 'The pot carries over to the next hand.'],
            ],
          },
        },
        {
          id: 'swing',
          heading: 'Swing',
          body: 'A Swing player must win **both** sides outright, tie-breaks included, and then takes the whole pot. If they lose either side they win nothing, and each side goes to the best player on it who did not declare Swing; the payouts above then apply.',
          example: 'Ana declares High and makes 19.5. Bo declares Low and makes 1.25. Cy declares Swing and makes 20 and 3. Cy wins High but loses Low to Bo, so Cy gets nothing: High goes to Ana and Low to Bo. A pot of 15 pays Ana 8 and Bo 7.',
        },
        {
          heading: 'Carry-over',
          body: 'A pot that carries over is added to the next hand’s pot. It also carries over when everyone runs out of time during the equations.',
        },
      ],
    },
    {
      id: 'edge-cases',
      sections: [
        {
          id: 'ties',
          heading: 'Ties on distance',
          body: [
            '**High:** the player holding the highest number card wins: higher value, then the higher suit.',
            '**Low:** the player holding the lowest number card wins: lower value, then the lower suit (Dirt beats Bronze beats Silver beats Gold).',
            'All four of your number cards count, the hidden one included. Every card is different, so this always settles it.',
          ],
        },
        {
          id: 'timeouts',
          heading: 'Timeouts',
          table: {
            head: ['Decision', 'Time', 'If time runs out'],
            rows: [
              ['Discard + or − for a ×', '15 seconds', 'Your + is discarded.'],
              ['A betting action', '30 seconds', 'Check if you can, otherwise fold.'],
              ['Your equation', '90 seconds', 'If you have chosen High, Low or Swing and your equation is valid, it is locked in. Otherwise you fold.'],
            ],
          },
        },
        {
          heading: 'What gets shown',
          body: 'Players who fold during betting never show their hidden card. Players who run out of time during the equations do show theirs at the showdown.',
        },
        {
          heading: 'Disconnects',
          body: 'If you lose your connection you have 30 seconds to come back, and your timers run as normal. After that you keep your seat, but every decision you owe is made at once with its timeout default until you return. Leaving the room during a Main Match works the same way.',
        },
      ],
    },
    {
      id: 'end',
      sections: [
        {
          heading: 'Going out',
          body: 'A player left with 0 chips at the end of a hand is out for the rest of the Main Match.',
        },
        {
          heading: 'When it ends',
          body: 'The Main Match ends when one player holds all the chips, or after the last hand of the hand limit. After the last reveal the results table appears, and the host can start another Main Match with Play again.',
        },
        {
          heading: 'Ranking',
          body: 'Players still in rank by chips, most first; equal chips share a place. Players who went out rank below them by when they went out: the earliest out is last, and players who went out in the same hand share a place.',
        },
        {
          heading: 'A leftover pot',
          body: 'If the last hand’s pot would carry over, nobody wins it. If only one player is left, they also take any pot carried over.',
        },
      ],
    },
  ],

  phaseToTab: {
    lobby: 'overview',
    deal: 'round-flow/special-cards',
    'betting-1': 'actions',
    'betting-2': 'actions',
    equation: 'building-equations',
    showdown: 'scoring',
    won: 'round-flow/everyone-else-folds',
    over: 'end',
  },
};
