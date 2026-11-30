// Hold Out: every word of rule text, for the intro, the rulebook and the "?" hints.
// The engine (engine.js) implements exactly this.

export default {
  intro: {
    goal: 'Win the most tokens by holding the button longer than everyone else, without running out of time.',
    bullets: [
      'Each round, press and hold the button to bid for a token.',
      'The last player still holding wins the token.',
      'Every bidder pays the time they held out of a 600-second bank.',
      'Nobody sees any bank, not even their own.',
      'Most tokens after 19 rounds wins.',
    ],
    tags: { players: '3–8 players', length: '20–30 min', type: 'Bidding' },
  },

  tabs: [
    {
      id: 'overview',
      sections: [
        {
          heading: 'Goal',
          body: 'Win the most victory tokens by bidding time from a hidden bank. Each round is an auction for one token: you bid by holding a button, and the player who holds out longest wins it.',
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
          heading: 'Your time bank',
          body: [
            'Everyone starts with a time bank of **600.0 seconds**, counted in tenths of a second.',
            'Banks are hidden from everyone, **including their owner**, until the Main Match ends. Keep track of your own spending.',
          ],
        },
        {
          heading: 'Rounds',
          body: 'A Main Match is **19 rounds**.',
        },
        {
          heading: 'The scoreboard',
          body: 'The scoreboard shows only each player’s tokens and the round number.',
        },
      ],
    },
    {
      id: 'turn-order',
      sections: [
        {
          heading: 'No turns',
          body: 'Everyone uses their own button at the same time, every round.',
        },
        {
          id: 'server-time',
          heading: 'The server keeps time',
          body: [
            'Every countdown and the round clock run on the server’s clock.',
            'A press or a release counts when it **reaches the server**, so network delay counts against you: a release you make at 12.34 s that arrives at 12.41 s counts as 12.41 s.',
          ],
        },
      ],
    },
    {
      id: 'round-flow',
      sections: [
        {
          id: 'one-round',
          heading: 'One round',
          steps: [
            'Ready, up to 15 s: press and hold your button. Ready ends as soon as every connected player is holding (anyone who already let go this round is not waited for), or when the 15 s run out. Anyone not holding then sits the round out.',
            'Countdown, always the full 5 s: if you are holding, this is your chance to opt out by letting go. Opting out costs no time.',
            'Auction: everyone still holding when the countdown ends is a bidder. A shared round clock counts up from 0.0, and each bidder’s bank drains in real time while they hold.',
            'Round end: the moment only one bidder is still holding, the round ends and that bidder wins (for releases in the same tenth of a second, see The button).',
            'Announcement: the winner’s name and winning time, or “No winner”. It never says who else bid or what they bid. It stays up for 5 s, then the next round’s Ready begins.',
          ],
        },
      ],
    },
    {
      id: 'the-button',
      label: 'The button',
      sections: [
        {
          heading: 'Holding',
          body: 'You are holding while your pointer or finger is down on the button, or while the **Space bar** is down. Using both at once is still one hold.',
        },
        {
          id: 'letting-go',
          heading: 'Letting go',
          body: 'Each of these counts as letting go: lifting your pointer or finger, releasing Space, the window losing focus (switching to another tab or app), and disconnecting. A disconnect lets go the moment it happens: there is no 30-second grace period.',
        },
        {
          id: 'empty-bank',
          heading: 'An empty bank',
          body: 'If your bank reaches 0.0 during an auction, your button lets go by itself at that instant. With 0.0 left, you let go the instant the auction starts, with a bid of 0.0.',
        },
        {
          id: 'what-you-see',
          heading: 'What you see',
          body: 'During a round you see only the round clock and whether you are holding. You never see who else is holding or how many are.',
        },
        {
          id: 'same-tenth',
          heading: 'Letting go together',
          body: [
            'The round clock is split into tenths of a second from the start of the auction: 0.0 to 0.1 is the first tenth, 0.1 to 0.2 the next, and so on. Releases in the same tenth happen at the same time.',
            'So when a release leaves one bidder holding, the server waits for the end of that tenth. If the last bidder also let go within it, the round is a **tie**: nobody wins the token.',
          ],
          example: {
            title: 'A tied round',
            steps: [
              'Ana, Bo and Cy are bidders.',
              'Ana lets go at 8.46 s. Bo and Cy are still holding.',
              'Bo lets go at 15.02 s. Only Cy is holding, so the server waits for the end of that tenth, 15.1 s.',
              'Cy lets go at 15.07 s, inside the same tenth.',
              'Tie: the announcement says “No winner”. Ana pays 8.4 s, Bo 15.0 s and Cy 15.0 s.',
            ],
            body: 'Had Cy still been holding at 15.1 s, Cy would have won the token with a bid of 15.0 s.',
          },
        },
      ],
    },
    {
      id: 'actions',
      sections: [
        {
          heading: 'Press and hold',
          body: 'Only during Ready, and only if you have not let go yet this round. Every round needs a fresh press: a hold kept down from the last round does not count.',
        },
        {
          heading: 'Let go',
          body: [
            'Any time you are holding. Letting go is **final for the round**: you cannot press again until the next Ready.',
            'So letting go during Ready means you sit that round out, even if Ready has time left.',
          ],
        },
      ],
    },
    {
      id: 'scoring',
      sections: [
        {
          id: 'bids',
          heading: 'Bids',
          body: [
            'Your bid is how long you held during the auction, measured by the server and rounded down to the tenth: holding for 12.38 s is a bid of 12.3 s.',
            'Your bid comes out of your bank. **Every bidder pays their own bid, win or lose.**',
          ],
        },
        {
          id: 'winning-bid',
          heading: 'The winning bid',
          body: 'The winner’s clock stops the moment they become the only bidder holding. Their bid is the round clock at that moment, rounded down to the tenth, however long they keep holding after it.',
        },
        {
          heading: 'Tokens',
          body: 'The winner gets **1 victory token**.',
          example: {
            title: 'A won round',
            steps: [
              'Ana, Bo and Cy are bidders.',
              'Ana lets go at 4.27 s, Bo at 9.81 s.',
              'Cy is now the only one holding and wins with a bid of 9.8 s.',
              'Ana pays 4.2 s, Bo 9.8 s and Cy 9.8 s. Cy gets the token. The announcement says “Cy, 9.8 s”.',
            ],
          },
        },
      ],
    },
    {
      id: 'edge-cases',
      sections: [
        {
          id: 'one-bidder',
          heading: 'Only one bidder',
          body: 'If exactly one player is holding when the countdown ends, they win at once with a bid of 0.0 s.',
        },
        {
          id: 'no-bidders',
          heading: 'No bidders',
          body: 'If nobody is holding when the countdown ends, nobody wins the token.',
        },
        {
          heading: 'Disconnects',
          body: 'While you are disconnected you cannot press, so you sit out each round that starts. Your seat, tokens and bank stay, and you can play again from the next Ready after you come back.',
        },
        {
          heading: 'Leaving',
          body: 'If you leave during the Main Match, your seat stays: you sit out every round that is left, and your tokens and bank still count in the final ranking.',
        },
      ],
    },
    {
      id: 'end',
      sections: [
        {
          heading: 'When it ends',
          body: 'The Main Match ends after round 19’s announcement. The results table then shows every player’s remaining bank, and the host can start another Main Match with Play again.',
        },
        {
          heading: 'Ranking',
          table: {
            head: ['Order', 'Rule'],
            rows: [
              ['1', 'Most tokens ranks highest.'],
              ['2', 'Tied on tokens: more time left in the bank ranks higher.'],
              ['3', 'Still tied: those players share the place.'],
            ],
          },
        },
      ],
    },
  ],

  phaseToTab: {
    lobby: 'overview',
    ready: 'round-flow/one-round',
    countdown: 'actions',
    auction: 'the-button',
    result: 'scoring',
    over: 'end',
  },
};
