// Secret Code: every word of rule text, for the intro, the rulebook and the "?" hints.
// Taken from the game's code (src/room.js, src/puzzle.js), which it describes exactly.

export default {
  intro: {
    goal: 'Be the first to find the one set of 4 cards that matches every clue.',
    bullets: [
      'Everyone sees the same 26 cards and the same 5 or 6 clues.',
      'Exactly one set of 4 cards matches all of them: the secret code.',
      'You get one guess a round. Right wins a piece; wrong puts you out until next round.',
      'The first guess starts a 45-second countdown for everyone else.',
      'Most pieces when the host ends the Main Match wins.',
    ],
    tags: { players: '1–8 players', length: '5 min a round', type: 'Deduction' },
  },

  tabs: [
    {
      id: 'overview',
      sections: [
        {
          heading: 'Goal',
          body: 'Each round is a race to crack a 4-card code. The first correct guess wins the round and a piece. The Main Match runs as many rounds as you like; whoever holds the most pieces when the host ends it wins.',
        },
      ],
    },
    {
      id: 'setup',
      sections: [
        {
          heading: 'Players',
          body: '1 to 8 players. More people can watch. Anyone can join between rounds, up to 8.',
        },
        {
          heading: 'The cards',
          body: [
            '26 cards, lettered A to Z and numbered 1 to 26 (A is 1, Z is 26).',
            'Each round deals every card a new color (yellow, green, blue, purple or white) and a new shape (diamond, square, triangle, circle or star). Every color and every shape appears on at least two cards.',
          ],
        },
        {
          heading: 'The clues',
          body: 'Each round has 5 or 6 clues. Exactly one set of 4 cards matches all of them, and every clue is needed: drop any one and more than one set would fit.',
        },
      ],
    },
    {
      id: 'round-flow',
      sections: [
        {
          heading: 'A round',
          steps: [
            'A new set of cards and clues appears for everyone at the same moment. There are no turns: everyone works at once.',
            'Pick 4 cards and submit them as your one guess for the round.',
            'A correct guess ends the round at once. A wrong guess puts you out for the rest of the round.',
            'The round also ends when every player still in it has guessed wrong, when the countdown runs out, or when a player ends it.',
            'The answer is revealed. Any player starts the next round.',
          ],
        },
        {
          id: 'the-countdown',
          heading: 'The countdown',
          body: 'There is no time limit until someone guesses. The first guess starts a **45-second** countdown for everyone else. When it runs out, the round ends with no winner and the answer is revealed.',
        },
        {
          id: 'reading-the-cards',
          heading: 'Reading the cards',
          body: 'Your 4 cards are always read in alphabetical order, whatever order you picked them in. The **first card** is the one closest to A, the **fourth card** the one closest to Z.',
          example: 'You pick T, C, U and G. They are read C, G, T, U: C is the first card, G the second, T the third, U the fourth.',
        },
      ],
    },
    {
      id: 'clues',
      label: 'Clues',
      sections: [
        {
          heading: 'Kinds of clue',
          table: {
            head: ['Kind', 'Example'],
            rows: [
              ['Sum', 'The four numbers add up to at most 40.'],
              ['Two cards', 'The numbers on the first and third cards add up to at least 20.'],
              ['Range', 'The difference between the largest and smallest numbers is at most 12.'],
              ['Variety', 'The cards show exactly 3 different colors.'],
              ['Count', 'Exactly 2 cards are stars.'],
              ['Number kind', 'Exactly 1 of the numbers is prime.'],
              ['Most or least common', 'The card with the largest number has the most common color among all 26 cards.'],
              ['Adjacent letters', 'No two of the cards are adjacent letters (like C and D).'],
              ['Position', 'The second card comes before the letter K.'],
              ['Nth card', 'The fourth card is a triangle.'],
            ],
          },
        },
        {
          heading: 'Words in the clues',
          body: [
            '**Prime** numbers here are 2, 3, 5, 7, 11, 13, 17, 19 and 23. **Multiples of 3** are 3, 6, 9 and so on.',
            '**Most common** and **least common** count all 26 cards on the board, not just your 4. A clue like that only appears when there is no tie for most or least.',
            '**Adjacent letters** are next to each other in the alphabet, like C and D.',
          ],
        },
      ],
    },
    {
      id: 'actions',
      sections: [
        {
          heading: 'Pick',
          body: 'Tap a card to add it to your 4 picks; tap it again to take it back. Order does not matter (see Reading the cards).',
        },
        {
          heading: 'Submit',
          body: 'Submit sends your 4 picks as your one guess for the round. It needs exactly 4 different cards. You cannot take a guess back, and refreshing the page does not give you another.',
        },
        {
          heading: 'End round',
          body: 'Any player in the round can end it for everyone, after a confirm step. Nobody wins the round and the answer is revealed.',
        },
        {
          heading: 'Start next round',
          body: 'Between rounds, any player starts the next round.',
        },
      ],
    },
    {
      id: 'scoring',
      sections: [
        {
          heading: 'Pieces',
          body: 'A correct guess wins **1 piece**. Nobody else scores that round. A wrong guess costs nothing but your chance in that round.',
        },
        {
          heading: 'Checking a wrong guess',
          body: 'After a wrong guess you, and only you, see your 4 cards marked on the board and every clue checked against them, with the working. The correct cards stay hidden until the round ends; then you can switch between the answer and your guess.',
        },
      ],
    },
    {
      id: 'edge-cases',
      sections: [
        {
          heading: 'Everyone wrong',
          body: 'If every player still in the round has guessed wrong, the round ends at once with no winner.',
        },
        {
          heading: 'Joining mid-round',
          body: 'Someone who joins during a round watches it and plays from the next round.',
        },
        {
          heading: 'Disconnects',
          body: [
            'A player who drops out for more than 10 seconds is not waited for when checking whether everyone has guessed. A quick refresh does not end a round.',
            'Between rounds, a player who has been gone for 3 minutes loses their seat in the game and their pieces. Coming back seats them again with 0.',
          ],
        },
        {
          heading: 'Leaving',
          body: 'You can leave the room between rounds. If you leave during a round, your seat stays until the round ends.',
        },
      ],
    },
    {
      id: 'end',
      sections: [
        {
          heading: 'Ending the Main Match',
          body: 'There is no last round. The host ends the Main Match from the status bar whenever the group is done. A round in progress ends with no winner.',
        },
        {
          heading: 'Ranking',
          body: 'Players are ranked by pieces, most first. Players with the same number of pieces share a place.',
        },
      ],
    },
  ],

  phaseToTab: {
    lobby: 'overview',
    round: 'clues',
    countdown: 'round-flow/the-countdown',
    between: 'scoring',
    over: 'end',
  },
};
