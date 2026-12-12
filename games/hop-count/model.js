/**
 * Hop Count: the pure game model.
 *
 * A stage is a short "file". Each line is a safe line, a road full of moving
 * tokens, or a firewall that cannot be stood on and must be leapt with a
 * count (`3k`). Everything here is deterministic and DOM-free.
 */

export const COLS = 17;

/** How far a road's traffic travels before it wraps around. */
export const PERIOD = COLS + 5;

/**
 * The longest counted move, in cells. Five is enough to clear the thickest
 * firewall. Vertical leaps also need a spring: see `placeSprings`.
 */
export const MAX_LEAP = 5;

/** Forgiveness, in cells, shaved off each side of a collision. */
const HIT_INSET = 0.18;

const TOKEN_LABELS = {
  2: ['if', '==', '=>', '{}', '&&', '||', '!=', '++', '[]', '::'],
  3: ['NaN', 'bug', 'var', '404', 'tmp', 'foo', 'nil', '???', 'TAB'],
  4: ['null', 'goto', 'TODO', 'void', 'eval', 'oops', 'hack', 'sudo'],
};

const STAGE_NAMES = {
  1: 'index finger',
  2: 'reach for h',
  3: 'k and l',
  4: 'whole hand',
  5: 'the gutter',
  6: 'thick walls',
  7: 'sideways',
};
const LATE_NAMES = [
  'rush hour',
  'express lane',
  'double leap',
  'gridlock',
  'long jump',
  'wide strides',
];

/** Small seeded random number generator, so stages are reproducible. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The hand-made opening, listed top to bottom between the two end lines.
 * `safe` and `gate` both make a safe line that will not let you past until
 * you save on it.
 */
const HAND_MADE = {
  1: ['road', 'gate', 'road', 'road', 'safe', 'wall', 'road'],
  2: ['road', 'road', 'safe', 'road', 'road'],
  3: ['road', 'road', 'safe', 'road', 'road'],
  4: ['road', 'road', 'road', 'safe', 'road', 'road', 'road'],
  5: ['road', 'road', 'safe', 'wall', 'safe', 'road', 'road'],
  6: ['road', 'safe', 'wall', 'wall', 'safe', 'road', 'wall', 'road'],
  7: ['road', 'road', 'safe', 'road', 'road', 'road'],
};

/** Which motion keys each stage allows. Later stages allow everything. */
const ALL_KEYS = ['h', 'j', 'k', 'l', '0', '$'];
// Stage 3 adds k and l and keeps h and j: taking keys away again felt wrong.
const STAGE_KEYS = { 1: ['j'], 2: ['j', 'h'], 3: ['h', 'j', 'k', 'l'] };

/** The stage in which a key is first allowed in a stage that uses it. */
export const KEY_UNLOCKS = { j: 1, h: 2, k: 3, l: 3, 0: 4, $: 4 };

/** How hard the traffic is: the three one-hand stages all stay gentle. */
function difficulty(n) {
  return n <= 3 ? 1 : n - 2;
}

/**
 * The line types between the two safe end lines, listed top to bottom.
 * @param {number} n 1-based stage number
 * @param {() => number} rand
 */
export function interiorLayout(n, rand) {
  if (HAND_MADE[n]) {
    return [...HAND_MADE[n]];
  }
  const d = difficulty(n);
  const length = Math.min(11, 6 + Math.floor(d / 2));
  const rows = new Array(length).fill('road');
  const wallGroups = 1 + (d >= 7 ? 1 : 0) + (d >= 10 ? 1 : 0);
  const maxThick = d >= 9 ? MAX_LEAP - 1 : d >= 7 ? 3 : 2;

  for (let g = 0; g < wallGroups; g++) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const thick = 1 + Math.floor(rand() * maxThick);
      const start = Math.floor(rand() * (length - thick + 1));
      let clear = true;
      for (let r = start - 1; r <= start + thick; r++) {
        if (rows[r] === 'wall') {
          clear = false;
        }
      }
      if (clear) {
        rows.fill('wall', start, start + thick);
        break;
      }
    }
  }

  // One calm line to catch your breath (and save on).
  const candidates = [];
  for (let r = 1; r < length - 1; r++) {
    if (rows[r] === 'road') {
      candidates.push(r);
    }
  }
  if (candidates.length > 3 && rand() < 0.7) {
    rows[candidates[Math.floor(rand() * candidates.length)]] = 'safe';
  }
  return rows;
}

function buildRoad(n, rand, index) {
  const d = difficulty(n);
  const base = Math.min(5.2, 1.3 + 0.24 * d);
  const express = d >= 6 && rand() < 0.22;
  const speed = base * (0.8 + rand() * 0.45) * (express ? 1.7 : 1);
  const dir = (index + (rand() < 0.3 ? 1 : 0)) % 2 === 0 ? 1 : -1;
  // Stage 1 has no way to dodge, so its roads are extra sparse.
  const minGap = (express ? 6 : n === 1 ? 7 : 3.2) + speed * 0.55;
  const maxLen = n <= 3 ? 3 : 4;

  const cars = [];
  let x = 0;
  for (;;) {
    const len = express ? 2 : 2 + Math.floor(rand() * (maxLen - 1));
    if (x + len + minGap > PERIOD) {
      break;
    }
    const labels = TOKEN_LABELS[len];
    cars.push({
      x,
      len,
      label: labels[Math.floor(rand() * labels.length)],
      tint: Math.floor(rand() * 4),
    });
    x += len + minGap + rand() * 4;
  }
  const shift = rand() * PERIOD;
  for (const car of cars) {
    car.x = (car.x + shift) % PERIOD;
  }
  return { type: 'road', dir, speed, express, cars };
}

const inBand = (vwall, col) =>
  Boolean(vwall) && col >= vwall.col && col < vwall.col + vwall.thick;

/**
 * Springs power vertical leaps. One sits on the line just before each
 * firewall, and carries exactly far enough to clear it. Without one, `9j`
 * would skip the traffic and every coin on the way.
 */
function placeSprings(n, rows, fromBottom, startCol, vwall, rand) {
  const step = fromBottom ? -1 : 1; // the way the player travels
  const springs = [];
  rows.forEach((row, r) => {
    const before = rows[r - step];
    if (row.type !== 'wall' || !before || before.type === 'wall') {
      return;
    }
    let thick = 0;
    while (rows[r + thick * step]?.type === 'wall') {
      thick++;
    }
    let col = startCol;
    if (n !== 1) {
      do {
        col = 1 + Math.floor(rand() * (COLS - 2));
      } while (inBand(vwall, col));
    }
    springs.push({ row: r - step, col, reach: thick + 1 });
  });
  return springs;
}

/**
 * One coin on every road, so the high score is earned line by line. The
 * one-hand stages can only move one way sideways, so their coins are laid
 * along the route.
 */
function placeBits(n, rows, { fromBottom, startCol, vwall, springs }, rand) {
  const roads = [];
  rows.forEach((row, r) => {
    if (row.type === 'road') {
      roads.push(r);
    }
  });
  if (n === 1) {
    return roads.map((row) => ({ row, col: startCol, taken: false }));
  }
  if (n === 2 || n === 3) {
    const order = fromBottom ? [...roads].reverse() : roads;
    const first = n === 2 ? COLS - 4 : 4;
    const last = n === 2 ? 4 : COLS - 5;
    return order.map((row, i) => ({
      row,
      col: Math.round(
        first + ((last - first) * i) / Math.max(1, order.length - 1)
      ),
      taken: false,
    }));
  }
  return roads.map((row) => {
    let col;
    do {
      col = 1 + Math.floor(rand() * (COLS - 2));
    } while (
      inBand(vwall, col) ||
      springs.some((s) => s.row === row && s.col === col)
    );
    return { row, col, taken: false };
  });
}

/**
 * A vertical firewall: a band of columns the cursor cannot stand in, crossed
 * with a sideways count such as `3h`. Tokens drive straight through it. The
 * save pad sits on the far side from where the player starts.
 */
function placeVwall(n, startCol, rand) {
  const wanted = n === 7 || (n >= 8 && rand() < 0.4);
  if (!wanted) {
    return { vwall: null, pad: null };
  }
  const thick = n === 7 ? 2 : 1 + Math.floor(rand() * 3);
  if (startCol <= 7) {
    return { vwall: { col: 9, thick }, pad: [COLS - 4, COLS - 1] };
  }
  return { vwall: { col: 8 - thick, thick }, pad: [0, 3] };
}

/**
 * Build a stage.
 * @param {number} n 1-based stage number
 * @param {object} [from] where the player is coming from
 * @param {boolean} [from.fromBottom] start on the last line (stages 4+)
 * @param {number} [from.startCol] the player's current column
 */
export function buildStage(n, { fromBottom = true, startCol = 8 } = {}) {
  const rand = mulberry32(n * 7919 + 17);

  // The three one-hand stages have fixed routes.
  let pad = null;
  if (n === 1) {
    fromBottom = false;
    startCol = Math.floor(COLS / 2);
  } else if (n === 2) {
    fromBottom = false;
    startCol = COLS - 1;
    pad = [0, 3];
  } else if (n === 3) {
    fromBottom = true;
    startCol = Math.min(startCol, 3);
    pad = [COLS - 4, COLS - 1];
  }

  const interior = interiorLayout(n, rand);
  const rows = [{ type: 'safe' }];
  interior.forEach((type, i) => {
    if (type === 'road') {
      rows.push(buildRoad(n, rand, i));
    } else if (type === 'gate' || type === 'safe') {
      // Every safe line in the middle is a save gate: nothing passes it,
      // on foot or by leap, until the player saves there.
      rows.push({ type: 'safe', gate: true, saved: false });
    } else {
      rows.push({ type });
    }
  });
  rows.push({ type: 'safe' });

  const last = rows.length - 1;
  const startRow = fromBottom ? last : 0;
  const goalRow = fromBottom ? 0 : last;
  rows[startRow].role = 'start';
  rows[goalRow].role = 'goal';

  let vwall = null;
  if (n >= 7) {
    ({ vwall, pad } = placeVwall(n, startCol, rand));
  }

  const springs = placeSprings(n, rows, fromBottom, startCol, vwall, rand);

  return {
    n,
    name: STAGE_NAMES[n] ?? LATE_NAMES[(n - 8) % LATE_NAMES.length],
    file: `stage-${String(n).padStart(2, '0')}.txt`,
    rows,
    startRow,
    startCol,
    goalRow,
    dirKey: fromBottom ? 'k' : 'j',
    keys: STAGE_KEYS[n] ?? ALL_KEYS,
    relnum: n >= 5,
    pad,
    vwall,
    checkpoint: null,
    springs,
    charge: 0, // lines the held spring can leap; 0 when there is none
    bits: placeBits(n, rows, { fromBottom, startCol, vwall, springs }, rand),
    time: 0,
  };
}

/** Move every token along its road. */
export function stepStage(stage, dt) {
  stage.time += dt;
  for (const row of stage.rows) {
    if (row.type !== 'road') {
      continue;
    }
    for (const car of row.cars) {
      car.x = (((car.x + row.dir * row.speed * dt) % PERIOD) + PERIOD) % PERIOD;
    }
  }
}

/**
 * Left edges at which a token is currently drawn. A token that straddles the
 * wrap point shows up twice.
 */
export function carOffsets(car) {
  return car.x + car.len > PERIOD ? [car.x, car.x - PERIOD] : [car.x];
}

/** The token covering a cell, or null. */
export function carAt(stage, rowIndex, col) {
  const row = stage.rows[rowIndex];
  if (!row || row.type !== 'road') {
    return null;
  }
  for (const car of row.cars) {
    for (const x of carOffsets(car)) {
      if (x < col + 1 - HIT_INSET && x + car.len > col + HIT_INSET) {
        return car;
      }
    }
  }
  return null;
}

const inVwall = (stage, col) =>
  Boolean(stage.vwall) &&
  col >= stage.vwall.col &&
  col < stage.vwall.col + stage.vwall.thick;

/**
 * Work out where a motion lands.
 * Counts leap straight to the target: nothing in between can touch you.
 *
 * `blocked` says why a move was refused:
 * - `locked`: this stage does not allow the key yet
 * - `far`: a count longer than MAX_LEAP
 * - `gate`: an unsaved save gate is in the way
 * - `nospring`: a vertical leap with no spring to power it
 * - `reach`: a vertical leap longer than the held spring carries
 * - `wall`: the landing spot is inside a firewall
 * - `edge`: there is nowhere to go
 * @returns {{ row: number, col: number, blocked: null|string, distance: number }}
 */
export function resolveMove(stage, pos, key, count = 1) {
  const lastRow = stage.rows.length - 1;
  const stay = (blocked) => ({
    row: pos.row,
    col: pos.col,
    blocked,
    distance: 0,
  });
  if (stage.keys && !stage.keys.includes(key)) {
    return stay('locked');
  }
  if ('hjkl'.includes(key) && count > MAX_LEAP) {
    return stay('far');
  }
  let { row, col } = pos;
  switch (key) {
    case 'h':
      col = Math.max(0, col - count);
      break;
    case 'l':
      col = Math.min(COLS - 1, col + count);
      break;
    case 'k':
      row = Math.max(0, row - count);
      break;
    case 'j':
      row = Math.min(lastRow, row + count);
      break;
    case '0':
      col = 0;
      break;
    case '$':
      col = COLS - 1;
      break;
    default:
      return stay('edge');
  }
  const distance = Math.abs(row - pos.row) + Math.abs(col - pos.col);
  if (distance === 0) {
    return stay('edge');
  }
  // Stages without springs (as in tests) leap freely.
  if (stage.springs && Math.abs(row - pos.row) >= 2) {
    if (!stage.charge) {
      return stay('nospring');
    }
    if (Math.abs(row - pos.row) > stage.charge) {
      return stay('reach');
    }
  }
  // A closed gate stops anything that starts on it or passes over it.
  const step = Math.sign(row - pos.row);
  for (let r = pos.row; step !== 0 && r !== row; r += step) {
    if (stage.rows[r].gate && !stage.rows[r].saved) {
      return stay('gate');
    }
  }
  if (stage.rows[row].type === 'wall' || inVwall(stage, col)) {
    return stay('wall');
  }
  return { row, col, blocked: null, distance };
}

/**
 * The smallest count that carries the player past the firewall in front of
 * them, or 0 when there is nothing to land on beyond it.
 */
export function leapNeeded(stage, pos, key) {
  if (key === 'h' || key === 'l') {
    const step = key === 'h' ? -1 : 1;
    let col = pos.col + step;
    let count = 1;
    while (inVwall(stage, col)) {
      col += step;
      count++;
    }
    return col >= 0 && col < COLS ? count : 0;
  }
  const step = key === 'k' ? -1 : key === 'j' ? 1 : 0;
  if (step === 0) {
    return 0;
  }
  let row = pos.row + step;
  let count = 1;
  while (stage.rows[row] && stage.rows[row].type === 'wall') {
    row += step;
    count++;
  }
  return stage.rows[row] ? count : 0;
}

/** True when the cell is on the stage's save pad (the whole goal line if none). */
export function onPad(stage, pos) {
  if (pos.row !== stage.goalRow) {
    return false;
  }
  return !stage.pad || (pos.col >= stage.pad[0] && pos.col <= stage.pad[1]);
}

/**
 * `:w`. Saving works on safe lines only. On the goal's save pad it finishes
 * the stage; elsewhere it sets the spot a hit sends you back to, and opens a
 * save gate.
 * @returns {'goal'|'checkpoint'|'offpad'|'road'}
 */
export function saveAt(stage, pos) {
  const row = stage.rows[pos.row];
  if (row.type !== 'safe') {
    return 'road';
  }
  if (pos.row === stage.goalRow) {
    return onPad(stage, pos) ? 'goal' : 'offpad';
  }
  row.saved = true;
  stage.checkpoint = { row: pos.row, col: pos.col };
  return 'checkpoint';
}

/** Where a hit sends the player: the last save, or the stage's start. */
export function respawnPoint(stage) {
  return stage.checkpoint
    ? { ...stage.checkpoint }
    : { row: stage.startRow, col: stage.startCol };
}

/** The spring on a cell, or null. */
export function springAt(stage, row, col) {
  return stage.springs?.find((s) => s.row === row && s.col === col) ?? null;
}

/**
 * Pick up the spring under the player, if it would carry further than the
 * one already held. Springs stay put, so a wasted leap can be recharged.
 * @returns {object | null} the spring that was picked up
 */
export function takeSpring(stage, pos) {
  const spring = springAt(stage, pos.row, pos.col);
  if (!spring || stage.charge >= spring.reach) {
    return null;
  }
  stage.charge = spring.reach;
  return spring;
}

/** The fewest keys a sideways run of `cells` takes, using counts. */
function runCost(cells) {
  const rest = cells % MAX_LEAP;
  return (
    Math.floor(cells / MAX_LEAP) * 2 + (rest === 0 ? 0 : rest === 1 ? 1 : 2)
  );
}

/**
 * Par: about the fewest motion keys that cross the stage and take every
 * coin, using counts wherever they are shorter. The key bonus is measured
 * against it. Typing `:` commands is not counted.
 */
export function parKeys(stage) {
  const step = stage.startRow < stage.goalRow ? 1 : -1;
  let col = stage.startCol;
  let keys = 0;
  const walkTo = (target) => {
    keys += runCost(Math.abs(target - col));
    col = target;
  };
  for (let row = stage.startRow; row !== stage.goalRow; ) {
    const spring = (stage.springs ?? []).find((s) => s.row === row);
    const stops = stage.bits.filter((b) => b.row === row).map((b) => b.col);
    if (spring) {
      stops.push(spring.col);
    }
    while (stops.length) {
      stops.sort((a, b) => Math.abs(a - col) - Math.abs(b - col));
      walkTo(stops.shift());
    }
    keys += spring ? 2 : 1;
    row += step * (spring ? spring.reach : 1);
  }
  if (stage.pad && col < stage.pad[0]) {
    walkTo(stage.pad[0]);
  } else if (stage.pad && col > stage.pad[1]) {
    walkTo(stage.pad[1]);
  }
  return keys;
}

/** The uncollected bit on a cell, or null. */
export function bitAt(stage, row, col) {
  return (
    stage.bits.find((b) => !b.taken && b.row === row && b.col === col) ?? null
  );
}
