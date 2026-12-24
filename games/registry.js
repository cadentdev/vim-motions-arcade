/**
 * Every game in the arcade, in teaching order. A game with a `load` function
 * is playable; the rest are designed (see docs/GAME_IDEAS.md) but not built.
 */
export const GAMES = [
  {
    id: 'hop-count',
    name: 'Hop Count',
    keys: 'j first, then h k l · :w · counts like 3k',
    desc: 'Cross a busy file one finger at a time. Save with :w, then learn to leap firewalls by typing a number first.',
    load: () => import('./hop-count/game.js').then((m) => m.createHopCount),
  },
  {
    id: 'ledge-runner',
    name: 'Ledge Runner',
    keys: 'w e b, then W E B · counts like 3w',
    desc: 'Words are ledges and spaces are pits. Jump word to word, then learn why capital W flies over punctuation.',
    load: () =>
      import('./ledge-runner/game.js').then((m) => m.createLedgeRunner),
  },
  {
    id: 'pellet-maze',
    name: 'Pellet Maze',
    keys: 'h j k l · w b e',
    desc: 'Clear a maze made of words while chasers close in. Word jumps outrun them.',
  },
  {
    id: 'column-command',
    name: 'Column Command',
    keys: 'f F t T · 0 ^ $',
    desc: 'Letter invaders descend. Find the letter to slide under it and fire.',
  },
  {
    id: 'paragraph-plunge',
    name: 'Paragraph Plunge',
    keys: '{ } · Ctrl-d · %',
    desc: 'Drop through a tall file a paragraph at a time and ride brackets like elevators.',
  },
  {
    id: 'search-and-destroy',
    name: 'Search & Destroy',
    keys: '/ ? n N *',
    desc: 'Words rain down on your city. Search for one to lock on.',
  },
  {
    id: 'delete-defense',
    name: 'Delete Defense',
    keys: 'x dw dd D .',
    desc: 'Junk text is falling. Delete exactly the junk in the fewest keys.',
  },
  {
    id: 'bracket-blaster',
    name: 'Bracket Blaster',
    keys: 'di( ca" dap',
    desc: 'Enemies hide inside brackets and quotes. Text objects blow them out.',
  },
  {
    id: 'waypoint-courier',
    name: 'Waypoint Courier',
    keys: "ma 'a Ctrl-o",
    desc: 'Deliver packages across a huge map. Set marks and jump straight back.',
  },
];
