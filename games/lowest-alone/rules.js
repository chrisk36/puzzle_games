// Lowest Alone: every word of rule text, for the intro, the rulebook and the "?" hints.
// Matches engine.js exactly (timers, defaults, ranking).

export default {
  intro: {
    goal: 'Score points by playing the lowest number that nobody else plays.',
    bullets: [
      'Each round, place two of your cards (1 to 8) face down; all flip at once.',
      'Then everyone plays one of the two.',
      'Duplicates cancel. The lowest number left scores its value and a token.',
      'Played cards are gone for the cycle; the other card sits out a round.',
      'After 18 rounds, most points + tokens wins.',
    ],
    tags: { players: '3–8 players', length: '15–25 min', type: 'Bidding' },
  },

  tabs: [
    {
      id: 'overview',
      sections: [
        {
          heading: 'Goal',
          body: 'Score points by playing the lowest number that nobody else plays. Low numbers win more often but score little; high numbers score more but rarely stay alone. After 18 rounds the highest final score wins.',
        },
      ],
    },
    {
      id: 'setup',
      sections: [
        {
          heading: 'Players',
          body: '3 to 8 players. Everyone plays for themselves: there are no teams.',
        },
        {
          heading: 'Your cards',
          body: 'Each player has their own hand of 8 cards, numbered 1 to 8, and a holding box (see Holding box). Everyone starts with 0 points and 0 victory tokens.',
        },
        {
          heading: 'Rounds and cycles',
          body: 'A Main Match is **18 rounds**, in three cycles of 6: rounds 1–6, 7–12 and 13–18.',
        },
        {
          id: 'what-everyone-sees',
          heading: 'What everyone sees',
          body: [
            'At all times, everyone can see every player’s points, victory tokens, discarded cards and holding-box card.',
            'Your hand is hidden from the others. The two cards you place, and which one you play, stay hidden until they are revealed. Everyone can see who has already locked in or chosen, but not what.',
          ],
        },
      ],
    },
    {
      id: 'turn-order',
      sections: [
        {
          heading: 'Everyone at once',
          body: 'There are no turns and seat order never matters. Everyone places their cards at the same time and chooses at the same time. Each step ends as soon as everyone has acted, or when its timer runs out.',
        },
      ],
    },
    {
      id: 'round-flow',
      sections: [
        {
          heading: 'One round',
          steps: [
            '**Select** (30 seconds): everyone secretly places two cards face down (see Actions).',
            '**Reveal**: everyone’s two cards turn face up at the same moment.',
            '**Choose** (20 seconds): everyone secretly picks one of their two cards to play.',
            '**Reveal choices**: everyone’s choice is shown at the same moment.',
            '**Resolve**: the round’s winner, if any, scores (see Scoring).',
            '**Cleanup**: cards move to the discards and the holding box (see Holding box).',
            'The round’s result stays on screen for 8 seconds, then the next round starts.',
          ],
        },
      ],
    },
    {
      id: 'holding-box',
      label: 'Holding box',
      sections: [
        {
          heading: 'The holding box',
          body: 'Each player’s holding box holds at most 1 card. The card in it is not in your hand, so you can’t select it. The box is empty at the start of every cycle.',
        },
        {
          heading: 'Cleanup',
          body: 'At the end of every round, for each player:',
          steps: [
            'The card you played is discarded for the rest of the cycle.',
            'The card that was in your holding box goes back to your hand.',
            'The card you placed but didn’t play goes into your holding box, so you can’t use it next round.',
          ],
        },
        {
          heading: 'New cycle',
          body: 'After rounds 6 and 12, every player gets a fresh hand of 1 to 8 and an empty holding box. Points and tokens carry over.',
        },
        {
          id: 'cards-per-round',
          heading: 'Cards you can select',
          body: 'The counts work out exactly, the same for everyone. In the last round of a cycle you have exactly 2 cards left, so both are forced: they are placed for you (the lower one LEFT) and the round starts at Choose.',
          table: {
            head: ['Round of the cycle', 'Cards you can select'],
            rows: [
              ['1st', '8'],
              ['2nd', '6'],
              ['3rd', '5'],
              ['4th', '4'],
              ['5th', '3'],
              ['6th', '2 (both forced)'],
            ],
          },
          example: {
            title: 'Example: one player’s first three rounds',
            steps: [
              'Round 1: your hand is 1–8 and your box is empty. You place 2 and 6, and play 2. The 2 is discarded and the 6 goes in your box.',
              'Round 2: you can select 1, 3, 4, 5, 7 or 8 (the 6 is boxed). You place 1 and 8, and play 8. The 8 is discarded, the 6 comes back to your hand and the 1 goes in your box.',
              'Round 3: you can select 3, 4, 5, 6 or 7.',
            ],
          },
        },
      ],
    },
    {
      id: 'actions',
      sections: [
        {
          heading: 'Select',
          body: 'Put 2 different cards from your hand in the LEFT and RIGHT slots, then **Lock in**. Once you lock in, your cards are final for the round.',
        },
        {
          heading: 'Choose',
          body: '**Play left** or **Play right**: the card in that slot is the one you play. Your choice is final as soon as you make it.',
        },
      ],
    },
    {
      id: 'scoring',
      sections: [
        {
          heading: 'Resolve',
          steps: [
            'Any number played by 2 or more players is cancelled.',
            'Among the played cards that are left, the lowest number wins.',
            'Its player gets points equal to that number, plus 1 victory token.',
          ],
          example: {
            title: 'Example: a round with six players',
            body: 'Ana plays 1, Bo 1, Cy 4, Di 2, Ed 2 and Fay 6.',
            steps: [
              'Ana and Bo both played 1, so both 1s are cancelled.',
              'Di and Ed both played 2, so both 2s are cancelled.',
              'Left: Cy’s 4 and Fay’s 6. The 4 is the lowest, so **Cy wins**: 4 points and 1 victory token.',
              'Had Fay played 4 instead, both 4s would cancel too, and nobody would score this round.',
            ],
          },
        },
        {
          heading: 'No winner',
          body: 'If every played card is cancelled, nobody wins the round and nobody scores.',
        },
      ],
    },
    {
      id: 'edge-cases',
      sections: [
        {
          id: 'final-ties',
          heading: 'Ties in the final ranking',
          table: {
            head: ['Tied on final score', 'Ranks higher'],
            rows: [
              ['First', 'More victory tokens'],
              ['Still tied', 'Won a round more recently'],
              ['Still tied', 'Nobody: they share the place (only possible when none of them ever won a round)'],
            ],
          },
          example: 'Ana has 9 points and 3 tokens (12). Bo has 10 points and 2 tokens (12). They tie on 12, and Ana has more tokens, so Ana ranks higher.',
        },
        {
          heading: 'Timeouts',
          body: [
            '**Select**: if the time runs out before you lock in, 2 random cards from your hand are placed for you, in random slots. Cards sitting in your slots without Lock in don’t count.',
            '**Choose**: if the time runs out before you choose, LEFT or RIGHT is picked at random.',
            'Cards placed or played this way are marked **Random** on the table.',
          ],
        },
        {
          heading: 'Disconnects',
          body: 'If you drop out, you have 30 seconds to come back. Until then your timers keep running and the timeout rules apply. After 30 seconds you keep your seat, and every decision you owe is made at once with the timeout default, until you are back.',
        },
        {
          heading: 'Leaving',
          body: 'A player who leaves keeps their seat, points and tokens, and plays on the timeout defaults for the rest of the Main Match.',
        },
      ],
    },
    {
      id: 'end',
      sections: [
        {
          heading: 'When it ends',
          body: 'The Main Match ends after round 18. Its result is shown, then the ranked results table. The host can then start another Main Match in the same room with **Play again**.',
        },
        {
          heading: 'Final score',
          body: 'Final score = points + 1 bonus point per victory token. Players are ranked by final score, highest first (ties: see Tie-breaks & edge cases).',
        },
      ],
    },
  ],

  phaseToTab: {
    lobby: 'overview',
    select: 'actions/select',
    choose: 'actions/choose',
    result: 'scoring',
    over: 'end',
  },
};
