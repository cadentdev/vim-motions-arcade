import { describe, it, expect } from 'vitest';
import {
  COLS,
  PERIOD,
  MAX_LEAP,
  buildStage,
  stepStage,
  carAt,
  carOffsets,
  resolveMove,
  leapNeeded,
  bitAt,
  interiorLayout,
  mulberry32,
} from '../../../games/hop-count/model.js';

/** A hand-built stage: safe / road / wall / wall / road / safe. */
function fixture() {
  return {
    rows: [
      { type: 'safe', role: 'goal' },
      {
        type: 'road',
        dir: 1,
        speed: 2,
        cars: [{ x: 4, len: 3, label: 'bug' }],
      },
      { type: 'wall' },
      { type: 'wall' },
      { type: 'road', dir: -1, speed: 1, cars: [] },
      { type: 'safe', role: 'start' },
    ],
    startRow: 5,
    goalRow: 0,
    bits: [{ row: 4, col: 2, taken: false }],
    time: 0,
  };
}

describe('buildStage', () => {
  it('is deterministic', () => {
    expect(buildStage(7, true)).toEqual(buildStage(7, true));
  });

  it('starts and ends on safe lines, flipping with direction', () => {
    const up = buildStage(1, true);
    expect(up.startRow).toBe(up.rows.length - 1);
    expect(up.goalRow).toBe(0);
    expect(up.dirKey).toBe('k');
    const down = buildStage(2, false);
    expect(down.startRow).toBe(0);
    expect(down.goalRow).toBe(down.rows.length - 1);
    expect(down.dirKey).toBe('j');
    expect(down.rows[down.startRow].type).toBe('safe');
    expect(down.rows[down.goalRow].type).toBe('safe');
  });

  it('keeps the first three stages free of firewalls and counts', () => {
    for (const n of [1, 2, 3]) {
      const stage = buildStage(n, true);
      expect(stage.relnum).toBe(false);
      expect(stage.rows.some((r) => r.type === 'wall')).toBe(false);
    }
  });

  it('introduces relative numbers and a firewall at stage 4', () => {
    const stage = buildStage(4, false);
    expect(stage.relnum).toBe(true);
    expect(stage.rows.some((r) => r.type === 'wall')).toBe(true);
  });

  it('builds playable stages far into the game', () => {
    for (let n = 1; n <= 40; n++) {
      const stage = buildStage(n, n % 2 === 1);
      expect(stage.rows.length).toBeLessThanOrEqual(13);
      for (const row of stage.rows) {
        if (row.type !== 'road') {
          continue;
        }
        expect(row.cars.length).toBeGreaterThan(0);
        // every road leaves a gap wide enough to stand in
        const covered = row.cars.reduce((sum, car) => sum + car.len, 0);
        expect(PERIOD - covered).toBeGreaterThanOrEqual(row.cars.length * 3);
      }
      for (const bit of stage.bits) {
        expect(stage.rows[bit.row].type).toBe('road');
        expect(bit.col).toBeGreaterThanOrEqual(0);
        expect(bit.col).toBeLessThan(COLS);
      }
    }
  });
});

describe('interiorLayout', () => {
  it('never puts two firewall groups back to back beyond their thickness', () => {
    for (let n = 6; n <= 40; n++) {
      const rows = interiorLayout(n, mulberry32(n));
      let run = 0;
      for (const type of rows) {
        run = type === 'wall' ? run + 1 : 0;
        expect(run).toBeLessThanOrEqual(4);
      }
      expect(rows.filter((t) => t === 'road').length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('traffic', () => {
  it('moves and wraps around the period', () => {
    const stage = fixture();
    stepStage(stage, 1);
    expect(stage.rows[1].cars[0].x).toBeCloseTo(6);
    stepStage(stage, PERIOD / 2);
    expect(stage.rows[1].cars[0].x).toBeCloseTo(6);
    expect(stage.time).toBeCloseTo(1 + PERIOD / 2);
  });

  it('draws a wrapping token on both edges', () => {
    expect(carOffsets({ x: 5, len: 3 })).toEqual([5]);
    expect(carOffsets({ x: PERIOD - 1, len: 3 })).toEqual([PERIOD - 1, -1]);
  });

  it('detects the token on a cell, with a little forgiveness', () => {
    const stage = fixture();
    expect(carAt(stage, 1, 3)).toBeNull();
    expect(carAt(stage, 1, 4)).toMatchObject({ label: 'bug' });
    expect(carAt(stage, 1, 6)).toMatchObject({ label: 'bug' });
    expect(carAt(stage, 1, 7)).toBeNull();
    expect(carAt(stage, 0, 4)).toBeNull();
    // a token barely poking into the cell does not count
    stage.rows[1].cars[0].x = 3.1;
    expect(carAt(stage, 1, 6)).toBeNull();
  });

  it('detects a token that has wrapped onto the left edge', () => {
    const stage = fixture();
    stage.rows[1].cars[0].x = PERIOD - 1;
    expect(carAt(stage, 1, 0)).not.toBeNull();
    expect(carAt(stage, 1, 2)).toBeNull();
  });
});

describe('resolveMove', () => {
  const stage = fixture();

  it('steps one cell with h j k l', () => {
    const pos = { row: 5, col: 8 };
    expect(resolveMove(stage, pos, 'k')).toMatchObject({ row: 4, col: 8 });
    expect(resolveMove(stage, pos, 'h')).toMatchObject({ row: 5, col: 7 });
    expect(resolveMove(stage, pos, 'l')).toMatchObject({ row: 5, col: 9 });
  });

  it('leaps with a count and clamps at the edges like vim', () => {
    expect(resolveMove(stage, { row: 4, col: 8 }, 'k', 3)).toMatchObject({
      row: 1,
      blocked: null,
      distance: 3,
    });
    expect(resolveMove(stage, { row: 4, col: 8 }, 'k', 5)).toMatchObject({
      row: 0,
      distance: 4,
    });
    expect(resolveMove(stage, { row: 5, col: 8 }, 'l', 50)).toMatchObject({
      col: COLS - 1,
    });
    expect(resolveMove(stage, { row: 5, col: 8 }, '0')).toMatchObject({
      col: 0,
    });
    expect(resolveMove(stage, { row: 5, col: 8 }, '$')).toMatchObject({
      col: COLS - 1,
    });
  });

  it('refuses to walk off the file', () => {
    expect(resolveMove(stage, { row: 5, col: 0 }, 'h')).toMatchObject({
      row: 5,
      col: 0,
      blocked: 'edge',
    });
    expect(resolveMove(stage, { row: 5, col: 3 }, 'j', 4)).toMatchObject({
      blocked: 'edge',
    });
  });

  it('refuses vertical leaps longer than MAX_LEAP', () => {
    expect(
      resolveMove(stage, { row: 5, col: 8 }, 'k', MAX_LEAP + 1)
    ).toMatchObject({ row: 5, blocked: 'far' });
    expect(resolveMove(stage, { row: 0, col: 8 }, 'j', 99)).toMatchObject({
      blocked: 'far',
    });
  });

  it('never builds a firewall too thick to leap', () => {
    for (let n = 1; n <= 60; n++) {
      let run = 0;
      for (const row of buildStage(n, true).rows) {
        run = row.type === 'wall' ? run + 1 : 0;
        expect(run).toBeLessThan(MAX_LEAP);
      }
    }
  });

  it('refuses to land on a firewall', () => {
    expect(resolveMove(stage, { row: 4, col: 8 }, 'k')).toMatchObject({
      row: 4,
      blocked: 'wall',
    });
    expect(resolveMove(stage, { row: 4, col: 8 }, 'k', 2)).toMatchObject({
      blocked: 'wall',
    });
  });
});

describe('leapNeeded', () => {
  const stage = fixture();

  it('counts the lines needed to clear a firewall', () => {
    expect(leapNeeded(stage, { row: 4, col: 0 }, 'k')).toBe(3);
    expect(leapNeeded(stage, { row: 1, col: 0 }, 'j')).toBe(3);
    expect(leapNeeded(stage, { row: 5, col: 0 }, 'k')).toBe(1);
  });

  it('is 0 for sideways keys and at the end of the file', () => {
    expect(leapNeeded(stage, { row: 4, col: 0 }, 'h')).toBe(0);
    expect(leapNeeded(stage, { row: 5, col: 0 }, 'j')).toBe(0);
  });
});

describe('bitAt', () => {
  it('finds only uncollected bits', () => {
    const stage = fixture();
    expect(bitAt(stage, 4, 2)).toBe(stage.bits[0]);
    expect(bitAt(stage, 4, 3)).toBeNull();
    stage.bits[0].taken = true;
    expect(bitAt(stage, 4, 2)).toBeNull();
  });
});
