/**
 * Ledge Runner: the pure model. One long line of text is the level: words
 * are ledges and the spaces between them are pits. The motions follow vim's
 * own rules, so `w` stops on punctuation and `W` flies over it.
 *
 * No DOM in here, so every rule is unit-testable.
 */

export const MAX_COUNT = 9;

/** vim's three kinds of character: 0 blank, 1 punctuation, 2 word. */
export function charClass(ch) {
  if (ch === undefined || ch === ' ') {
    return 0;
  }
  return /[A-Za-z0-9_]/.test(ch) ? 2 : 1;
}

/** For `W E B` everything that is not blank counts as one kind. */
function kindAt(text, i, big) {
  const c = charClass(text[i]);
  return big && c ? 1 : c;
}

/**
 * Where one press of a motion key lands, or -1 when it cannot move.
 * @param {string} text the line
 * @param {number} i the column the cursor is on
 * @param {string} key one of `w e b W E B h l`
 */
export function motionTarget(text, i, key) {
  const n = text.length;
  const big = key === 'W' || key === 'E' || key === 'B';
  const kind = (j) => kindAt(text, j, big);
  let j = i;
  switch (key) {
    case 'w':
    case 'W': {
      const k = kind(j);
      while (k && j < n && kind(j) === k) {
        j++;
      }
      while (j < n && kind(j) === 0) {
        j++;
      }
      return j < n && j !== i ? j : -1;
    }
    case 'e':
    case 'E': {
      j = i + 1;
      while (j < n && kind(j) === 0) {
        j++;
      }
      if (j >= n) {
        return -1;
      }
      const k = kind(j);
      while (j + 1 < n && kind(j + 1) === k) {
        j++;
      }
      return j;
    }
    case 'b':
    case 'B': {
      j = i - 1;
      while (j >= 0 && kind(j) === 0) {
        j--;
      }
      if (j < 0) {
        return -1;
      }
      const k = kind(j);
      while (j - 1 >= 0 && kind(j - 1) === k) {
        j--;
      }
      return j;
    }
    case 'h':
      return i > 0 ? i - 1 : -1;
    case 'l':
      return i + 1 < n ? i + 1 : -1;
    default:
      return -1;
  }
}

/** Runs of one kind of character: `[{ from, to, punct }]`, blanks left out. */
export function runsOf(text, big = false) {
  const runs = [];
  for (let i = 0; i < text.length; ) {
    const k = kindAt(text, i, big);
    let j = i;
    while (j + 1 < text.length && kindAt(text, j + 1, big) === k) {
      j++;
    }
    if (k) {
      runs.push({ from: i, to: j, punct: !big && k === 1 });
    }
    i = j + 1;
  }
  return runs;
}

/** A small seeded random number generator, so a stage is always the same. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SMALL = ['w', 'e', 'b'];
const ALL_KEYS = ['w', 'e', 'b', 'W', 'E', 'B', 'h', 'l'];

/**
 * The hand-made stages. `dir` is the way the stage runs: 1 to the right, -1
 * to the left. `coins` and `hot` name a rule in `decorate` below.
 */
const HAND_MADE = [
  {
    name: 'Word by word',
    keys: ['w'],
    dir: 1,
    text: 'jump from word to word with the w key and land on every first letter END',
    coins: 'starts',
  },
  {
    name: 'The far edge',
    keys: ['w', 'e'],
    dir: 1,
    text: 'some first letters burn so use e and land on the far edge of the word END',
    coins: 'mixed',
    hot: 'starts',
  },
  {
    name: 'Back the way you came',
    keys: SMALL,
    dir: -1,
    text: 'HOME now run back along the line and b lands on the first letter of each word behind you',
    coins: 'starts',
    bugs: 6,
    save: true,
  },
  {
    name: 'There and back',
    keys: [...SMALL, 'h', 'l'],
    dir: 1,
    text: 'HOME grab the key out at the far end then hop back with b before the bugs wander over',
    coins: 'fetch',
    bugs: 6,
  },
  {
    name: 'Stepping stones',
    keys: [...SMALL, 'h', 'l'],
    dir: 1,
    text: 'let total = cart.items.map(price).reduce(sum, 0); save(total, "done"); END',
    coins: 'stones',
    eraser: 1.3,
  },
  {
    name: 'Capital letters fly',
    keys: ALL_KEYS,
    dir: 1,
    text: 'path/to/file.txt is one WORD so are user@host.com and key=value and list[0].name END',
    coins: 'big',
    hot: 'punct',
    eraser: 1.5,
    save: true,
  },
  {
    name: 'Fly home',
    keys: ALL_KEYS,
    dir: -1,
    text: 'HOME ssh user@box.local then cd code/vim-arcade and run npm.cmd start with port=3000 open',
    coins: 'big',
    hot: 'punct',
    bugs: 5,
    eraser: 1.8,
    save: true,
  },
];

const PLAIN = [
  'then',
  'run',
  'the',
  'build',
  'and',
  'push',
  'main',
  'open',
  'vim',
  'save',
  'file',
  'jump',
  'back',
  'over',
  'words',
  'faster',
  'cursor',
];
const COMPOUND = [
  'src/app.js',
  'user@host.io',
  'key=value',
  'list[0].id',
  'api/v2/users',
  'name.first',
  'x+y=z',
  'npm.run.dev',
  'path/to/file',
  'a,b,c',
];

/** Stage 8 and later: a generated line, longer and faster each time. */
function generated(n) {
  const rand = seeded(n * 7919);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const dir = n % 2 === 0 ? 1 : -1;
  const words = [];
  for (let i = 0; i < 12 + Math.min(n - 8, 8); i++) {
    words.push(rand() < 0.38 ? pick(COMPOUND) : pick(PLAIN));
  }
  const text =
    dir === 1 ? `go ${words.join(' ')} END` : `HOME ${words.join(' ')} go`;
  return {
    name: 'Faster',
    keys: ALL_KEYS,
    dir,
    text,
    coins: 'big',
    hot: 'punct',
    bugs: 5,
    eraser: Math.min(4, 1.8 + (n - 8) * 0.25),
    save: true,
  };
}

/** Place coins, hot letters, bugs and the save ledge by the stage's rules. */
function decorate(def, stage) {
  const { text } = def;
  const words = runsOf(text, false);
  const bigs = runsOf(text, true);
  const goal = stage.goal;
  const inGoal = (col) => col >= goal.from && col <= goal.to;
  const coin = (col, late = false) => {
    if (!inGoal(col) && col !== stage.startCol) {
      stage.bits.push({ col, taken: false, late });
    }
  };
  // the words between the two ends, in the order the player meets them
  const inner = (list) => {
    const mid = list.filter(
      (run) =>
        !inGoal(run.from) &&
        !(stage.startCol >= run.from && stage.startCol <= run.to)
    );
    return def.dir === 1 ? mid : mid.reverse();
  };

  if (def.hot === 'punct') {
    words
      .filter((run) => run.punct)
      .forEach((run) => {
        for (let col = run.from; col <= run.to; col++) {
          stage.hot.add(col);
        }
      });
  }

  switch (def.coins) {
    case 'starts':
      inner(words).forEach((run) => coin(run.from));
      break;
    case 'mixed':
      inner(words).forEach((run, i) => {
        if (i % 2 === 0) {
          coin(run.to);
          if (def.hot === 'starts' && i % 4 === 0 && run.to - run.from >= 2) {
            stage.hot.add(run.from);
          }
        } else {
          coin(run.from);
        }
      });
      break;
    case 'fetch': {
      const list = inner(words);
      const last = list[list.length - 1];
      stage.fetch = { col: last.to, taken: false };
      list.slice(0, -1).forEach((run, i) => {
        if (i % 2 === 0) {
          coin(run.to);
        } else {
          coin(run.from, true);
        }
      });
      break;
    }
    case 'stones':
      inner(words).forEach((run, i) => {
        if (i % 2 === 1) {
          coin(run.from);
        }
      });
      break;
    case 'big':
      inner(bigs).forEach((run, i) => coin(i % 2 === 0 ? run.from : run.to));
      break;
    default:
      break;
  }

  if (def.bugs) {
    inner(words)
      .filter(
        (run) =>
          !run.punct &&
          run.to - run.from + 1 >= def.bugs &&
          bigs.some((big) => big.from === run.from && big.to === run.to)
      )
      .forEach((run, i) => {
        stage.bugs.push({
          from: run.from,
          to: run.to,
          x: i % 2 ? run.from : run.to,
          v: (i % 2 ? 1 : -1) * (1.6 + (stage.n % 3) * 0.3),
        });
      });
  }

  if (def.save) {
    const calm = inner(bigs).filter(
      (run) =>
        run.to - run.from >= 2 &&
        !stage.bugs.some((bug) => bug.from === run.from) &&
        ![...stage.hot].some((col) => col >= run.from && col <= run.to)
    );
    const mid = calm[Math.floor(calm.length / 2)];
    if (mid) {
      stage.saves.push({ from: mid.from, to: mid.to, saved: false });
    }
  }
}

/**
 * @param {number} n the stage number, from 1
 */
export function buildStage(n) {
  const def = HAND_MADE[n - 1] ?? generated(n);
  const { text, dir } = def;
  const bigs = runsOf(text, true);
  const first = bigs[0];
  const last = bigs[bigs.length - 1];
  const fetch = def.coins === 'fetch';
  // A fetch stage starts and ends on the same ledge.
  const goal = dir === 1 && !fetch ? last : first;
  const start = fetch ? first : dir === 1 ? first : last;
  const stage = {
    n,
    name: def.name,
    file: `ledge-${String(n).padStart(2, '0')}.txt`,
    text,
    keys: def.keys,
    dir,
    dirKey: def.keys.includes('W')
      ? dir === 1
        ? 'W'
        : 'B'
      : dir === 1
        ? 'w'
        : 'b',
    startCol: start.from,
    goal: { from: goal.from, to: goal.to },
    bits: [],
    hot: new Set(),
    bugs: [],
    saves: [],
    fetch: null,
    eraser: null,
    checkpoint: null,
    time: 0,
  };
  decorate(def, stage);
  if (def.eraser) {
    stage.eraser = {
      speed: def.eraser,
      x: stage.startCol - dir * ERASER_LEAD,
      moving: false,
    };
  }
  return stage;
}

export const ERASER_LEAD = 9; // cells the eraser starts behind the player

/** Coins that can be taken now: late ones wait for the key. */
export function liveBits(stage) {
  return stage.bits.filter((bit) => !bit.late || stage.fetch?.taken);
}

export function bitAt(stage, col) {
  return liveBits(stage).find((bit) => !bit.taken && bit.col === col) ?? null;
}

/**
 * Try a motion. Counts repeat the motion and stop early at the end of the
 * line. `h` and `l` can step off a ledge: the result then has `pit: true`.
 * @returns {{ blocked: string } | { col: number, steps: number, pit: boolean }}
 */
export function resolveMove(stage, col, key, count = 1) {
  if (!stage.keys.includes(key)) {
    return { blocked: 'locked' };
  }
  let at = col;
  let steps = 0;
  for (let i = 0; i < Math.min(count, 99); i++) {
    const next = motionTarget(stage.text, at, key);
    if (next === -1) {
      break;
    }
    at = next;
    steps++;
    if (stage.text[at] === ' ') {
      break;
    }
  }
  if (!steps) {
    return { blocked: 'edge' };
  }
  return { col: at, steps, pit: stage.text[at] === ' ' };
}

/** Move the bugs and the eraser. */
export function stepStage(stage, dt) {
  stage.time += dt;
  for (const bug of stage.bugs) {
    bug.x += bug.v * dt;
    if (bug.x < bug.from) {
      bug.x = bug.from;
      bug.v = Math.abs(bug.v);
    } else if (bug.x > bug.to) {
      bug.x = bug.to;
      bug.v = -Math.abs(bug.v);
    }
  }
  if (stage.eraser?.moving) {
    stage.eraser.x += stage.dir * stage.eraser.speed * dt;
  }
}

/** What would hurt a player standing on this column: a name, or null. */
export function hazardAt(stage, col) {
  if (stage.hot.has(col)) {
    return 'hot';
  }
  if (stage.bugs.some((bug) => Math.round(bug.x) === col)) {
    return 'bug';
  }
  const eraser = stage.eraser;
  if (eraser && (eraser.x - col) * stage.dir >= 0) {
    return 'eraser';
  }
  return null;
}

/** Put the eraser back behind a column and hold it until the next move. */
export function resetEraser(stage, col) {
  if (stage.eraser) {
    stage.eraser.x = col - stage.dir * ERASER_LEAD;
    stage.eraser.moving = false;
  }
}

export function onGoal(stage, col) {
  return col >= stage.goal.from && col <= stage.goal.to;
}

/**
 * `:w`. Finish on the goal ledge, or set a checkpoint on a save ledge.
 * @returns {'goal' | 'locked' | 'save' | 'saved' | 'nothing'}
 */
export function saveAt(stage, col) {
  if (onGoal(stage, col)) {
    return stage.fetch && !stage.fetch.taken ? 'locked' : 'goal';
  }
  const ledge = stage.saves.find((s) => col >= s.from && col <= s.to);
  if (!ledge) {
    return 'nothing';
  }
  if (ledge.saved) {
    return 'saved';
  }
  ledge.saved = true;
  stage.checkpoint = col;
  return 'save';
}

export function respawnCol(stage) {
  return stage.checkpoint ?? stage.startCol;
}

/** Can a player ever stand here? Pits and hot letters say no. */
function safe(stage, col) {
  return stage.text[col] !== ' ' && !stage.hot.has(col);
}

/**
 * The fewest keys from one column to another. A count costs one extra key,
 * and only the landing matters, so a count can clear a hot letter.
 */
export function shortest(stage, from, to) {
  if (from === to) {
    return 0;
  }
  const best = new Map([[from, 0]]);
  // costs are 1 or 2, so two queues keep the search in order
  let now = [from];
  let cost = 0;
  const later = new Map();
  while (now.length || later.size) {
    if (!now.length) {
      cost = Math.min(...later.keys());
      now = later.get(cost);
      later.delete(cost);
    }
    for (const col of now) {
      if (best.get(col) !== cost) {
        continue;
      }
      if (col === to) {
        return cost;
      }
      for (const key of stage.keys) {
        for (let count = 1; count <= MAX_COUNT; count++) {
          const res = resolveMove(stage, col, key, count);
          if (res.blocked || res.steps < count) {
            break;
          }
          if (!safe(stage, res.col)) {
            continue;
          }
          const c = cost + (count === 1 ? 1 : 2);
          if (c < (best.get(res.col) ?? Infinity)) {
            best.set(res.col, c);
            if (!later.has(c)) {
              later.set(c, []);
            }
            later.get(c).push(res.col);
          }
        }
      }
    }
    now = [];
  }
  return Infinity;
}

/** The order a tidy run visits things in: coins, the key, late coins, home. */
export function route(stage) {
  const along = (a, b) => (a.col - b.col) * stage.dir;
  const early = stage.bits.filter((bit) => !bit.late).sort(along);
  const late = stage.bits
    .filter((bit) => bit.late)
    .sort((a, b) => -along(a, b));
  const stops = early.map((bit) => bit.col);
  if (stage.fetch) {
    stops.push(stage.fetch.col);
  }
  stops.push(...late.map((bit) => bit.col));
  return stops;
}

/** About the fewest motion keys that take every coin and reach the goal. */
export function parKeys(stage) {
  let col = stage.startCol;
  let keys = 0;
  for (const stop of route(stage)) {
    keys += shortest(stage, col, stop);
    col = stop;
  }
  if (!onGoal(stage, col)) {
    let best = Infinity;
    for (let goal = stage.goal.from; goal <= stage.goal.to; goal++) {
      best = Math.min(best, shortest(stage, col, goal));
    }
    keys += best;
  }
  return keys;
}
