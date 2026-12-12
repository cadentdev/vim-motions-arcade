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
 * The longest vertical leap, in lines. Without a limit, `99k` would clear any
 * stage in one move. Five is enough to clear the thickest firewall.
 */
export const MAX_LEAP = 5;

/** Forgiveness, in cells, shaved off each side of a collision. */
const HIT_INSET = 0.18;

const TOKEN_LABELS = {
  2: ['if', '==', '=>', '{}', '&&', '||', '!=', '++', '[]', '::'],
  3: ['NaN', 'bug', 'var', '404', 'tmp', 'foo', 'nil', '???', 'TAB'],
  4: ['null', 'goto', 'TODO', 'void', 'eval', 'oops', 'hack', 'sudo'],
};

const STAGE_NAMES = [
  'first steps',
  'both ways',
  'rush hour',
  'the firewall',
  'thick walls',
  'wide strides',
  'express lane',
  'double leap',
  'gridlock',
  'long jump',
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

const HAND_MADE = {
  1: ['road', 'road', 'safe', 'road', 'road'],
  2: ['road', 'road', 'safe', 'road', 'road', 'road'],
  3: ['road', 'road', 'road', 'safe', 'road', 'road', 'road'],
  4: ['road', 'road', 'safe', 'wall', 'safe', 'road', 'road'],
  5: ['road', 'safe', 'wall', 'wall', 'safe', 'road', 'wall', 'road'],
};

/**
 * The line types between the two safe end lines, listed top to bottom.
 * @param {number} n 1-based stage number
 * @param {() => number} rand
 */
export function interiorLayout(n, rand) {
  if (HAND_MADE[n]) {
    return [...HAND_MADE[n]];
  }
  const length = Math.min(11, 6 + Math.floor(n / 2));
  const rows = new Array(length).fill('road');
  const wallGroups = 1 + (n >= 7 ? 1 : 0) + (n >= 10 ? 1 : 0);
  const maxThick = n >= 9 ? MAX_LEAP - 1 : n >= 7 ? 3 : 2;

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

  // One calm line to catch your breath, never next to another safe line.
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
  const base = Math.min(5.2, 1.3 + 0.24 * n);
  const express = n >= 6 && rand() < 0.22;
  const speed = base * (0.8 + rand() * 0.45) * (express ? 1.7 : 1);
  const dir = (index + (rand() < 0.3 ? 1 : 0)) % 2 === 0 ? 1 : -1;
  const minGap = (express ? 6 : 3.2) + speed * 0.55;
  const maxLen = n === 1 ? 3 : 4;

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

function placeBits(n, rows, rand) {
  if (n < 2) {
    return [];
  }
  const want = Math.min(5, 1 + Math.floor(n / 2) + 1);
  const open = [];
  rows.forEach((row, r) => {
    if (row.type === 'road') {
      open.push(r);
    }
  });
  const bits = [];
  for (let i = 0; i < want * 6 && bits.length < want; i++) {
    const row = open[Math.floor(rand() * open.length)];
    const col = 1 + Math.floor(rand() * (COLS - 2));
    if (!bits.some((b) => b.row === row && Math.abs(b.col - col) < 2)) {
      bits.push({ row, col, taken: false });
    }
  }
  return bits;
}

/**
 * Build a stage.
 * @param {number} n 1-based stage number
 * @param {boolean} fromBottom true when the player starts on the last line
 */
export function buildStage(n, fromBottom = true) {
  const rand = mulberry32(n * 7919 + 17);
  const interior = interiorLayout(n, rand);
  const rows = [{ type: 'safe' }];
  interior.forEach((type, i) => {
    rows.push(type === 'road' ? buildRoad(n, rand, i) : { type });
  });
  rows.push({ type: 'safe' });

  const last = rows.length - 1;
  const startRow = fromBottom ? last : 0;
  const goalRow = fromBottom ? 0 : last;
  rows[startRow].role = 'start';
  rows[goalRow].role = 'goal';

  return {
    n,
    name: STAGE_NAMES[(n - 1) % STAGE_NAMES.length],
    file: `stage-${String(n).padStart(2, '0')}.txt`,
    rows,
    startRow,
    goalRow,
    dirKey: fromBottom ? 'k' : 'j',
    relnum: n >= 4,
    bits: placeBits(n, rows, rand),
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

/**
 * Work out where a motion lands.
 * Counts leap straight to the target line: nothing in between can touch you.
 * @returns {{ row: number, col: number, blocked: null|'wall'|'edge'|'far', distance: number }}
 */
export function resolveMove(stage, pos, key, count = 1) {
  const lastRow = stage.rows.length - 1;
  let { row, col } = pos;
  switch (key) {
    case 'h':
      col = Math.max(0, col - count);
      break;
    case 'l':
      col = Math.min(COLS - 1, col + count);
      break;
    case 'k':
    case 'j':
      if (count > MAX_LEAP) {
        return { row, col, blocked: 'far', distance: 0 };
      }
      row =
        key === 'k' ? Math.max(0, row - count) : Math.min(lastRow, row + count);
      break;
    case '0':
      col = 0;
      break;
    case '$':
      col = COLS - 1;
      break;
    default:
      return { row, col, blocked: 'edge', distance: 0 };
  }
  const distance = Math.abs(row - pos.row) + Math.abs(col - pos.col);
  if (distance === 0) {
    return { row: pos.row, col: pos.col, blocked: 'edge', distance: 0 };
  }
  if (stage.rows[row].type === 'wall') {
    return { row: pos.row, col: pos.col, blocked: 'wall', distance: 0 };
  }
  return { row, col, blocked: null, distance };
}

/**
 * The smallest count that carries the player past the firewall in front of
 * them, or 0 when no line beyond it exists.
 */
export function leapNeeded(stage, pos, key) {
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

/** The uncollected bit on a cell, or null. */
export function bitAt(stage, row, col) {
  return (
    stage.bits.find((b) => !b.taken && b.row === row && b.col === col) ?? null
  );
}
