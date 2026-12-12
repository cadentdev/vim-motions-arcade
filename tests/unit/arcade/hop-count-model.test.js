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
  springAt,
  takeSpring,
  parKeys,
  saveAt,
  onPad,
  respawnPoint,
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
    expect(buildStage(9, { fromBottom: true, startCol: 3 })).toEqual(
      buildStage(9, { fromBottom: true, startCol: 3 })
    );
  });

  it('stage 1 is a straight drop that only allows j', () => {
    const stage = buildStage(1);
    expect(stage.keys).toEqual(['j']);
    expect(stage.startRow).toBe(0);
    expect(stage.startCol).toBe(Math.floor(COLS / 2));
    expect(stage.goalRow).toBe(stage.rows.length - 1);
    expect(stage.pad).toBeNull();
    // two save gates, and one firewall that needs exactly 2j
    expect(stage.rows.filter((r) => r.gate)).toHaveLength(2);
    const wall = stage.rows.findIndex((r) => r.type === 'wall');
    expect(stage.rows[wall - 1].type).toBe('safe');
    expect(stage.rows[wall + 1].type).not.toBe('wall');
  });

  it('stage 2 runs top right to bottom left on j and h', () => {
    const stage = buildStage(2, { fromBottom: true, startCol: 4 });
    expect(stage.keys).toEqual(['j', 'h']);
    expect(stage.startRow).toBe(0);
    expect(stage.startCol).toBe(COLS - 1);
    expect(stage.pad).toEqual([0, 3]);
  });

  it('stage 3 runs bottom left to top right on k and l', () => {
    const stage = buildStage(3, { startCol: 2 });
    expect(stage.keys).toEqual(['h', 'j', 'k', 'l']);
    expect(stage.startRow).toBe(stage.rows.length - 1);
    expect(stage.startCol).toBe(2);
    expect(stage.goalRow).toBe(0);
    expect(stage.pad).toEqual([COLS - 4, COLS - 1]);
    expect(buildStage(3, { startCol: 12 }).startCol).toBe(3);
  });

  it('from stage 4 every key works and direction follows the player', () => {
    const down = buildStage(4, { fromBottom: false, startCol: 5 });
    expect(down.keys).toEqual(expect.arrayContaining(['h', 'j', 'k', 'l']));
    expect(down.startRow).toBe(0);
    expect(down.startCol).toBe(5);
    expect(down.dirKey).toBe('j');
    const up = buildStage(4, { fromBottom: true });
    expect(up.startRow).toBe(up.rows.length - 1);
    expect(up.dirKey).toBe('k');
  });

  it('turns on relative numbers at stage 5', () => {
    expect(buildStage(4).relnum).toBe(false);
    expect(buildStage(5).relnum).toBe(true);
  });

  it('puts one coin on every road', () => {
    for (let n = 1; n <= 30; n++) {
      const stage = buildStage(n);
      const roads = stage.rows
        .map((row, r) => (row.type === 'road' ? r : -1))
        .filter((r) => r >= 0);
      expect(stage.bits.map((b) => b.row).sort((a, b) => a - b)).toEqual(roads);
    }
  });

  it('lays the coins of the one-hand stages along the only route', () => {
    expect(buildStage(1).bits.every((b) => b.col === 8)).toBe(true);
    // stage 2 can only go down and left
    const two = buildStage(2);
    const cols2 = [...two.bits].sort((a, b) => a.row - b.row).map((b) => b.col);
    expect(cols2).toEqual([...cols2].sort((a, b) => b - a));
    expect(cols2[0]).toBeLessThanOrEqual(two.startCol);
    // stage 3 can only go up and right
    const three = buildStage(3);
    const cols3 = [...three.bits]
      .sort((a, b) => b.row - a.row)
      .map((b) => b.col);
    expect(cols3).toEqual([...cols3].sort((a, b) => a - b));
    expect(cols3[0]).toBeGreaterThanOrEqual(three.startCol);
    // and neither has a firewall, which a missed spring could not cross
    expect(two.rows.some((r) => r.type === 'wall')).toBe(false);
    expect(three.rows.some((r) => r.type === 'wall')).toBe(false);
  });

  it('puts a spring before every firewall that reaches just past it', () => {
    for (let n = 1; n <= 40; n++) {
      for (const fromBottom of [true, false]) {
        const stage = buildStage(n, { fromBottom });
        const step = stage.dirKey === 'k' ? -1 : 1;
        let groups = 0;
        stage.rows.forEach((row, r) => {
          const before = stage.rows[r - step];
          if (row.type === 'wall' && before && before.type !== 'wall') {
            groups++;
          }
        });
        expect(stage.springs).toHaveLength(groups);
        for (const spring of stage.springs) {
          expect(stage.rows[spring.row].type).not.toBe('wall');
          const landing = stage.rows[spring.row + step * spring.reach];
          expect(landing && landing.type !== 'wall').toBe(true);
          for (let i = 1; i < spring.reach; i++) {
            expect(stage.rows[spring.row + step * i].type).toBe('wall');
          }
          expect(bitAt(stage, spring.row, spring.col)).toBeNull();
        }
      }
    }
  });

  it('stage 7 stands a firewall upright with the pad on the far side', () => {
    const left = buildStage(7, { startCol: 2 });
    expect(left.vwall).toEqual({ col: 9, thick: 2 });
    expect(left.pad).toEqual([COLS - 4, COLS - 1]);
    const right = buildStage(7, { startCol: 14 });
    expect(right.vwall).toEqual({ col: 6, thick: 2 });
    expect(right.pad).toEqual([0, 3]);
  });

  it('builds playable stages far into the game', () => {
    for (let n = 1; n <= 40; n++) {
      for (const startCol of [0, 8, 16]) {
        const stage = buildStage(n, { fromBottom: n % 2 === 1, startCol });
        expect(stage.rows.length).toBeLessThanOrEqual(13);
        expect(stage.rows[stage.startRow].type).toBe('safe');
        expect(stage.rows[stage.goalRow].type).toBe('safe');
        for (const row of stage.rows) {
          if (row.type !== 'road') {
            continue;
          }
          expect(row.cars.length).toBeGreaterThan(0);
          // every road leaves a gap wide enough to stand in
          const covered = row.cars.reduce((sum, car) => sum + car.len, 0);
          expect(PERIOD - covered).toBeGreaterThanOrEqual(row.cars.length * 3);
        }
        const band = stage.vwall;
        if (band) {
          // the player never starts inside the band, and the pad is beyond it
          const inBand = (c) => c >= band.col && c < band.col + band.thick;
          expect(inBand(stage.startCol)).toBe(false);
          expect(band.thick).toBeLessThan(MAX_LEAP);
          const side = (c) => Math.sign(c - band.col);
          expect(side(stage.pad[0])).not.toBe(side(stage.startCol));
        }
        for (const bit of stage.bits) {
          expect(stage.rows[bit.row].type).toBe('road');
          expect(bit.col).toBeGreaterThanOrEqual(0);
          expect(bit.col).toBeLessThan(COLS);
          if (band) {
            expect(bit.col < band.col || bit.col >= band.col + band.thick).toBe(
              true
            );
          }
        }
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
    expect(resolveMove(stage, { row: 5, col: 14 }, 'l', 5)).toMatchObject({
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
      for (const row of buildStage(n).rows) {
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

describe('locked keys', () => {
  it('refuses keys the stage has not unlocked', () => {
    const stage = buildStage(1);
    const pos = { row: 0, col: 8 };
    expect(resolveMove(stage, pos, 'h')).toMatchObject({ blocked: 'locked' });
    expect(resolveMove(stage, pos, 'k')).toMatchObject({ blocked: 'locked' });
    expect(resolveMove(stage, pos, '$')).toMatchObject({ blocked: 'locked' });
    expect(resolveMove(stage, pos, 'j')).toMatchObject({
      row: 1,
      blocked: null,
    });
  });
});

describe('save gates and checkpoints', () => {
  it('a gate blocks the way until you save on it', () => {
    const stage = buildStage(1);
    const gate = stage.rows.findIndex((r) => r.gate);
    const above = { row: gate - 1, col: 8 };
    const onGate = { row: gate, col: 8 };
    stage.charge = 2; // as if holding a spring, so only the gate is tested

    // you can step onto the gate, but not over or past it
    expect(resolveMove(stage, above, 'j')).toMatchObject({ row: gate });
    expect(resolveMove(stage, above, 'j', 2)).toMatchObject({
      blocked: 'gate',
    });
    expect(resolveMove(stage, onGate, 'j')).toMatchObject({ blocked: 'gate' });

    expect(saveAt(stage, onGate)).toBe('checkpoint');
    expect(resolveMove(stage, onGate, 'j')).toMatchObject({
      row: gate + 1,
      blocked: null,
    });
    expect(resolveMove(stage, above, 'j', 2)).toMatchObject({ blocked: null });
  });

  it('saving only works on safe lines', () => {
    const stage = fixture();
    expect(saveAt(stage, { row: 1, col: 0 })).toBe('road');
    expect(stage.checkpoint).toBeUndefined();
  });

  it('a hit sends you to the last save, else to the start', () => {
    const stage = buildStage(1);
    expect(respawnPoint(stage)).toEqual({ row: 0, col: stage.startCol });
    const gate = stage.rows.findIndex((r) => r.gate);
    saveAt(stage, { row: gate, col: 8 });
    expect(respawnPoint(stage)).toEqual({ row: gate, col: 8 });
  });

  it('saving on the goal finishes the stage, but only on the pad', () => {
    const stage = buildStage(2);
    const goal = stage.goalRow;
    expect(onPad(stage, { row: goal, col: 2 })).toBe(true);
    expect(onPad(stage, { row: goal, col: 9 })).toBe(false);
    expect(onPad(stage, { row: 0, col: 2 })).toBe(false);
    expect(saveAt(stage, { row: goal, col: 9 })).toBe('offpad');
    expect(saveAt(stage, { row: goal, col: 2 })).toBe('goal');
    // without a pad, the whole goal line counts
    const open = buildStage(4);
    expect(saveAt(open, { row: open.goalRow, col: 11 })).toBe('goal');
  });
});

describe('vertical firewalls', () => {
  const stage = { ...fixture(), vwall: { col: 9, thick: 2 } };

  it('cannot be stood in, and are crossed with a sideways count', () => {
    const pos = { row: 5, col: 8 };
    expect(resolveMove(stage, pos, 'l')).toMatchObject({ blocked: 'wall' });
    expect(resolveMove(stage, pos, 'l', 2)).toMatchObject({ blocked: 'wall' });
    expect(resolveMove(stage, pos, 'l', 3)).toMatchObject({
      col: 11,
      blocked: null,
    });
    expect(leapNeeded(stage, pos, 'l')).toBe(3);
    expect(leapNeeded(stage, { row: 5, col: 11 }, 'h')).toBe(3);
    expect(leapNeeded(stage, { row: 5, col: 3 }, 'h')).toBe(1);
  });

  it('caps sideways leaps too, but not 0 and $', () => {
    const pos = { row: 5, col: 2 };
    expect(resolveMove(stage, pos, 'l', MAX_LEAP + 1)).toMatchObject({
      blocked: 'far',
    });
    expect(resolveMove(stage, pos, '$')).toMatchObject({ col: COLS - 1 });
  });
});

describe('save gates on every safe line', () => {
  it('makes every safe line between the ends a gate', () => {
    for (let n = 1; n <= 30; n++) {
      const stage = buildStage(n);
      stage.rows.forEach((row, r) => {
        const interior = r !== stage.startRow && r !== stage.goalRow;
        expect(Boolean(row.gate)).toBe(interior && row.type === 'safe');
      });
    }
  });

  it('a spring on an unsaved gate cannot leap until the gate is saved', () => {
    const stage = buildStage(1);
    const spring = stage.springs[0];
    const pos = { row: spring.row, col: spring.col };
    takeSpring(stage, pos);
    expect(resolveMove(stage, pos, 'j', 2)).toMatchObject({ blocked: 'gate' });
    saveAt(stage, pos);
    expect(resolveMove(stage, pos, 'j', 2)).toMatchObject({ blocked: null });
  });
});

describe('springs', () => {
  it('a vertical leap needs a spring, and the spring is spent by the game', () => {
    const stage = buildStage(1);
    const spring = stage.springs[0];
    const pos = { row: spring.row, col: spring.col };
    expect(resolveMove(stage, pos, 'j', 2)).toMatchObject({
      blocked: 'nospring',
    });
    expect(takeSpring(stage, pos)).toBe(spring);
    expect(takeSpring(stage, pos)).toBeNull();
    saveAt(stage, pos); // the spring sits on a save gate
    expect(resolveMove(stage, pos, 'j', 2)).toMatchObject({
      row: spring.row + 2,
      blocked: null,
    });
    expect(resolveMove(stage, pos, 'j', 3)).toMatchObject({ blocked: 'reach' });
  });

  it('cannot skip the stage with a big count', () => {
    for (let n = 1; n <= 20; n++) {
      const stage = buildStage(n);
      const start = { row: stage.startRow, col: stage.startCol };
      takeSpring(stage, start);
      for (let count = 2; count <= 9; count++) {
        const res = resolveMove(stage, start, stage.dirKey, count);
        if (!res.blocked) {
          expect(res.distance).toBeLessThanOrEqual(stage.charge);
        }
      }
    }
  });

  it('sideways counts need no spring', () => {
    const stage = buildStage(4);
    expect(
      resolveMove(stage, { row: stage.startRow, col: 8 }, 'l', 3)
    ).toMatchObject({ col: 11, blocked: null });
  });

  it('springAt finds the spring on a cell', () => {
    const stage = buildStage(5);
    const spring = stage.springs[0];
    expect(springAt(stage, spring.row, spring.col)).toBe(spring);
    expect(springAt(stage, spring.row, spring.col + 1)).toBeNull();
  });
});

describe('parKeys', () => {
  it('stage 1 is seven steps and one two-key leap', () => {
    expect(parKeys(buildStage(1))).toBe(8);
  });

  it('counts sideways travel to the coins and the pad', () => {
    for (let n = 2; n <= 20; n++) {
      const stage = buildStage(n);
      const rows = stage.rows.length - 1;
      expect(parKeys(stage)).toBeGreaterThan(0);
      // never more than walking every line and every column
      expect(parKeys(stage)).toBeLessThan(rows + rows * COLS);
    }
    // stage 2 must travel from the right edge to the pad on the left
    expect(parKeys(buildStage(2))).toBeGreaterThan(
      buildStage(2).rows.length - 1
    );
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
