// Called Shot: every word of rule text, for the intro, the rulebook and the "?" hints.
// Vocabulary: the betting move that puts in the same as the highest bet is "Match"; a "call"
// always means naming a hand (type + name number) before the showdown.

export default {
  intro: {
    goal: 'Reach the target chip count to finish safe. Run out of chips and you are bust.',
    bullets: [
      'You get 2 hole cards and share 4 board cards. Your hand is the best 5 of your 6.',
      'The board cards come out 2, then 1, then 1, with a round of betting after each.',
      'Before the showdown, everyone may call out one hand, like “8 straight”. A hand that matches a call drops to the bottom.',
      'The best hand nobody called takes the pot.',
      'Reach the target and you are safe: you leave the table and give your extra chips away.',
    ],
    tags: { players: '2–8 players', length: '30–60 min', type: 'Betting' },
  },

  tabs: [
    {
      id: 'overview',
      sections: [
        {
          heading: 'Goal',
          body: [
            'Win chips until you reach the **target** and finish safe. Safe players leave the table in the order they got there and rank first; players who run out of chips are bust and rank last.',
            'Every player plays for themselves. There are no teams.',
          ],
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
          body: '40 cards: the numbers 1 to 10, four of each. There are no suits.',
        },
        {
          heading: 'Chips',
          body: 'Everyone starts with **60 chips**.',
        },
        {
          heading: 'The target',
          body: 'The target is set by the number of players at the start and never changes. It is a little lower at bigger tables.',
          table: {
            head: ['Players', 'Target'],
            rows: [
              ['2 to 5', '100'],
              ['6', '95'],
              ['7', '93'],
              ['8', '91'],
            ],
          },
        },
        {
          heading: 'Hidden cards',
          body: 'Your hole cards are seen only by you until the showdown. The deck is shuffled and dealt by the server.',
        },
      ],
    },
    {
      id: 'turn-order',
      sections: [
        {
          heading: 'The starting player',
          body: 'The starting player of hand 1 is picked at random. Each later hand, it moves one seat clockwise, skipping players who are safe or bust.',
        },
        {
          heading: 'Betting',
          body: 'The starting player acts first, then play goes clockwise. Betting rounds 2 and 3 start with the starting player again, or with the next player clockwise who is still in if they folded.',
        },
        {
          heading: 'Calls',
          body: 'Calls go in the same order: the starting player (or the next player still in), then clockwise, skipping players who folded.',
        },
      ],
    },
    {
      id: 'round-flow',
      sections: [
        {
          heading: 'A hand',
          steps: [
            '**Ante.** Every player at the table puts 1 chip in the pot. The deck is shuffled fresh.',
            '**Hole cards.** Everyone gets 2 cards that only they can see.',
            '**Board.** 2 board cards are turned face up. The board is shared by everyone.',
            '**Betting round 1.**',
            '**Board.** A third board card is turned up.',
            '**Betting round 2.**',
            '**Board.** The fourth and last board card is turned up.',
            '**Betting round 3.**',
            '**Calls.**',
            '**Showdown.** The hole cards of everyone still in are shown (folded hands stay hidden) and the pot is paid out.',
            '**Safety check.**',
          ],
        },
        {
          id: 'everyone-else-folds',
          heading: 'When everyone else folds',
          body: 'If all players but one fold, the last player in takes the pot at once without showing their cards. Board cards still face down stay down, and the rest of the betting, the calls and the showdown are skipped; the safety check still happens.',
        },
        {
          heading: 'Between hands',
          body: 'The showdown stays on screen for 7 seconds before the next hand starts. After a hand won by folds it is 4 seconds, unless someone got safe or went bust.',
        },
      ],
    },
    {
      id: 'hand-rankings',
      label: 'Hand rankings',
      sections: [
        {
          heading: 'Your hand',
          body: 'Your hand is the best 5 cards from your 6: your 2 hole cards and the 4 board cards. Every hand has a type and a **name number**.',
        },
        {
          heading: 'Ranking',
          body: 'Highest first.',
          table: {
            head: ['Hand', 'Name number', 'Example'],
            rows: [
              ['Four of a kind', 'The value of the four', '7 7 7 7 2 is a 7 four of a kind'],
              ['Full house', 'The value of the three', '3 3 3 9 9 is a 3 full house'],
              ['Straight', 'Its highest card', '4 5 6 7 8 is an 8 straight'],
              ['Three of a kind', 'The value of the three', '6 6 6 1 9 is a 6 three of a kind'],
              ['Two pair', 'The higher pair', '8 8 2 2 5 is an 8 two pair'],
              ['Pair', 'The pair', '10 10 3 5 7 is a 10 pair'],
              ['High card', 'The highest card', '9 7 5 3 2 is a 9 high card'],
            ],
          },
        },
        {
          heading: 'Straights',
          body: 'Five numbers in a row. 1 is low only and nothing wraps around: 10 1 2 3 4 is **not** a straight.',
        },
        {
          id: 'highest-name-number',
          heading: 'More than one choice',
          body: 'When your 6 cards make several hands of your best type, your hand is the one with the highest name number.',
          example: '3 3 7 7 9 9 is a 9 two pair. 2 3 4 5 6 7 is a 7 straight.',
        },
        {
          heading: 'No kickers',
          body: 'Only the type and the name number matter. Two hands with the same type and name number are equal, whatever their other cards.',
        },
      ],
    },
    {
      id: 'calls',
      label: 'Calls',
      sections: [
        {
          heading: 'What a call is',
          body: 'A call names a hand type and a name number, like **8 straight**, **3 full house** or **10 pair**. When the calls step comes, you make one call or pass. Calls are public as soon as they are made.',
        },
        {
          id: 'calls-you-can-make',
          heading: 'Calls you can make',
          body: [
            'Only hands that 6 cards from this deck can actually make are offered. A hand that has already been called this hand cannot be called again.',
            'High card starts at 7, because the only six different numbers up to 6 are 1 to 6, and they make a straight.',
          ],
          table: {
            head: ['Hand', 'Name numbers'],
            rows: [
              ['Four of a kind', '1 to 10'],
              ['Full house', '1 to 10'],
              ['Straight', '5 to 10'],
              ['Three of a kind', '1 to 10'],
              ['Two pair', '2 to 10'],
              ['Pair', '1 to 10'],
              ['High card', '7 to 10'],
            ],
          },
        },
        {
          heading: 'What a call does',
          body: [
            'At the showdown, every player whose hand has exactly that type and name number is **called**, the caller included.',
            'A called hand ranks below every hand that is not called. It does not fall back to a lower hand.',
          ],
        },
        {
          heading: 'Example',
          example: {
            title: 'A called hand',
            body: 'The board is 2 5 6 9. Ana holds 7 8 (a 9 straight), Bo holds 9 9 (a 9 three of a kind) and Cy holds 3 4 (a 6 straight).',
            steps: [
              'Bo starts and calls **9 straight**.',
              'Cy passes.',
              'Ana calls **9 three of a kind**.',
              'Showdown: Ana’s 9 straight and Bo’s 9 three of a kind are both called. Cy’s 6 straight is the best hand nobody called, so Cy takes the pot.',
            ],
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
            head: ['Action', 'When', 'Limits'],
            rows: [
              ['Check', 'Nobody has bet this round', 'Puts in nothing.'],
              ['Bet', 'Nobody has bet this round', 'At least 1 chip.'],
              ['Match', 'Someone has bet more than you', 'Puts in enough to equal the highest bet. (Poker calls this a call.)'],
              ['Raise', 'Someone has bet', 'Raise by at least the last bet or raise this round. Raising to exactly the cap is always allowed.'],
              ['Fold', 'Any time it is your turn, even when you could check', 'You are out of the hand; what you put in stays in the pot.'],
            ],
          },
        },
        {
          id: 'the-cap',
          heading: 'The cap',
          body: 'Nobody may put more into one hand, ante included, than the smallest stack among the players at the table when the hand starts. Nobody ever runs short, so there are no side pots.',
        },
        {
          id: 'end-of-a-betting-round',
          heading: 'End of a betting round',
          body: 'A betting round ends when every player still in has checked or matched the highest bet. If everyone still in has already put in the cap, the round is skipped; the board cards are still turned up.',
        },
        {
          heading: 'Call and pass',
          body: 'Calling a hand and passing are covered in the Calls tab.',
        },
        {
          id: 'give-away-surplus',
          heading: 'Give away surplus',
          body: 'When you get safe, you split your surplus among the players still at the table any way you like. Every one of them at 0 chips must get at least 1. If there are fewer surplus chips than players at 0, each chip goes to a different player at 0.',
        },
      ],
    },
    {
      id: 'scoring',
      sections: [
        {
          heading: 'Winning the pot',
          body: 'At the showdown, the best hand that nobody called takes the whole pot.',
        },
        {
          heading: 'Every hand called',
          body: 'If every hand in the showdown was called, the pot is split evenly among all of them.',
        },
        {
          id: 'getting-safe',
          heading: 'Getting safe',
          body: 'After the payout, any player with the target or more is **safe**. They leave the table, target-many chips are removed from play, and they must give away all the rest (the surplus) to players still at the table.',
          example: 'The target is 100. Ana wins a pot and has 108. She is safe: 100 chips leave play and she gives away the other 8, say 5 to Bo and 3 to Cy.',
        },
      ],
    },
    {
      id: 'edge-cases',
      sections: [
        {
          id: 'tied-hands',
          heading: 'Tied hands',
          body: 'Between hands nobody called that have the same type, in order:',
          steps: [
            'The higher name number wins.',
            'Then the higher single hole card.',
            'Then the higher total of the two hole cards.',
            'Still tied: the pot is split evenly among the tied players.',
          ],
        },
        {
          heading: 'Odd chips',
          body: 'When a pot is split, odd chips are handed out one at a time, starting with the starting player and going clockwise among the players sharing it.',
        },
        {
          id: 'several-safe-at-once',
          heading: 'Several safe at once',
          body: [
            'If several players reach the target on the same hand, the highest stack goes first (equal stacks: the first clockwise from the starting player).',
            'After each surplus is given away the check runs again, so a player pushed to the target by surplus is safe in the same check. It repeats until nobody at the table has the target or more.',
            'If only one player is left at the table, the whole surplus goes to them at once.',
          ],
        },
        {
          heading: 'Timeouts',
          body: 'Every decision has a countdown at the top of the screen. When it runs out:',
          table: {
            head: ['Decision', 'Time', 'If time runs out'],
            rows: [
              ['Betting', '30 s', 'Check if you can, otherwise fold.'],
              ['Call', '30 s', 'Pass.'],
              ['Give away surplus', '20 s', 'Spread evenly; the chips left over go to the lowest stack (equal stacks: the first clockwise from the safe player). If there are fewer chips than players, players at 0 get 1 each first, clockwise from the safe player.'],
            ],
          },
        },
        {
          heading: 'Disconnects',
          body: 'If you drop out you have 30 seconds to come back, and your countdowns keep running meanwhile. After that you keep your seat and are still dealt in, but every decision you owe is made at once with its timeout default.',
        },
        {
          heading: 'Moves that break a rule',
          body: 'A move that breaks a rule is refused and nothing changes. You can try again until your countdown runs out.',
        },
      ],
    },
    {
      id: 'end',
      sections: [
        {
          heading: 'Bust',
          body: 'A player still at the table with 0 chips after the safety check is bust and out of the game.',
        },
        {
          heading: 'When it ends',
          body: 'The Main Match ends when at most one player is neither safe nor bust.',
        },
        {
          heading: 'Ranking',
          table: {
            head: ['Place', 'Who'],
            rows: [
              ['First', 'Safe players, in the order they got safe'],
              ['Next', 'The last player still at the table'],
              ['Last', 'Bust players: the later you went bust, the higher you rank. Players who go bust on the same hand share a place.'],
            ],
          },
        },
        {
          heading: 'Results',
          body: 'A ranked results table closes the Main Match. The host can start another with Play again.',
        },
      ],
    },
  ],

  phaseToTab: {
    lobby: 'overview',
    'betting-1': 'actions',
    'betting-2': 'actions',
    'betting-3': 'actions',
    calls: 'calls',
    safety: 'scoring/getting-safe',
    showdown: 'scoring',
    over: 'end',
  },
};
