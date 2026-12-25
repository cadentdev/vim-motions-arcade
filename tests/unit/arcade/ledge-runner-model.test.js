import { describe, it, expect } from 'vitest';
import {
  motionTarget,
  runsOf,
  buildStage,
  resolveMove,
  hazardAt,
  stepStage,
  saveAt,
  shortest,
  parKeys,
  route,
  liveBits,
  bitAt,
  ERASER_LEAD,
} from '../../../games/ledge-runner/model.js';

describe('Ledge Runner motions follow vim', () => {
  const text = 'foo.bar baz';

  it('w stops on punctuation and W does not', () => {
    expect(motionTarget(text, 0, 'w')).toBe(3);
    expect(motionTarget(text, 3, 'w')).toBe(4);
    expect(motionTarget(text, 0, 'W')).toBe(8);
  });

  it('e and E land on the end of a word or WORD', () => {
    expect(motionTarget(text, 0, 'e')).toBe(2);
    expect(motionTarget(text, 2, 'e')).toBe(3);
    expect(motionTarget(text, 0, 'E')).toBe(6);
  });

  it('b and B land on the start of a word or WORD', () => {
    expect(motionTarget(text, 8, 'b')).toBe(4);
    expect(motionTarget(text, 5, 'b')).toBe(4);
    expect(motionTarget(text, 8, 'B')).toBe(0);
  });

  it('cannot move past either end of the line', () => {
    expect(motionTarget(text, 8, 'w')).toBe(-1);
    expect(motionTarget(text, 10, 'e')).toBe(-1);
    expect(motionTarget(text, 0, 'b')).toBe(-1);
  });

  it('cuts a line into words and WORDs', () => {
    expect(runsOf(text).map((r) => text.slice(r.from, r.to + 1))).toEqual([
      'foo',
      '.',
      'bar',
      'baz',
    ]);
    expect(runsOf(text, true)).toHaveLength(2);
  });
});

describe('Ledge Runner stages', () => {
  const stages = Array.from({ length: 14 }, (_, i) => buildStage(i + 1));

  it('can all be finished with every coin taken', () => {
    for (const stage of stages) {
      expect(parKeys(stage), `stage ${stage.n}`).toBeLessThan(Infinity);
    }
  });

  it('never put a coin, the start or the goal on a hot letter or a pit', () => {
    for (const stage of stages) {
      const cols = [...route(stage), stage.startCol, stage.goal.from];
      for (const col of cols) {
        expect(stage.hot.has(col), `stage ${stage.n} col ${col}`).toBe(false);
        expect(stage.text[col]).not.toBe(' ');
      }
    }
  });

  it('unlock the capital motions at stage 6', () => {
    expect(stages[4].keys).not.toContain('W');
    expect(stages[5].keys).toContain('W');
    expect(stages[0].keys).toEqual(['w']);
  });

  it('make punctuation hot once the capitals arrive', () => {
    const stage = stages[5];
    const dot = stage.text.indexOf('/');
    expect(hazardAt(stage, dot)).toBe('hot');
    // w from the start lands on the hot slash; W clears it
    expect(resolveMove(stage, 0, 'w').col).toBe(dot);
    expect(stage.hot.has(resolveMove(stage, 0, 'W').col)).toBe(false);
  });
});

describe('Ledge Runner rules', () => {
  it('refuses keys the stage has not unlocked', () => {
    expect(resolveMove(buildStage(1), 0, 'e')).toEqual({ blocked: 'locked' });
  });

  it('repeats a motion for a count and stops at the end of the line', () => {
    const stage = buildStage(1);
    const three = resolveMove(stage, 0, 'w', 3);
    expect(three.steps).toBe(3);
    expect(stage.text.slice(three.col, three.col + 4)).toBe('to w');
    expect(resolveMove(stage, 0, 'w', 99).steps).toBeLessThan(99);
    expect(resolveMove(stage, stage.goal.from, 'w')).toEqual({
      blocked: 'edge',
    });
  });

  it('lets l walk off a ledge into a pit', () => {
    const stage = buildStage(4);
    expect(resolveMove(stage, 3, 'l')).toMatchObject({ col: 4, pit: true });
  });

  it('counts a number as one extra key in the shortest route', () => {
    const stage = buildStage(5);
    const far = resolveMove(stage, 0, 'w', 3).col;
    expect(shortest(stage, 0, far)).toBe(2);
  });

  it('keeps the late coins and the goal locked until the key is fetched', () => {
    const stage = buildStage(4);
    const late = stage.bits.find((bit) => bit.late);
    expect(bitAt(stage, late.col)).toBeNull();
    expect(saveAt(stage, 0)).toBe('locked');
    stage.fetch.taken = true;
    expect(liveBits(stage)).toHaveLength(stage.bits.length);
    expect(saveAt(stage, 0)).toBe('goal');
  });

  it('sets a checkpoint on a save ledge once', () => {
    const stage = buildStage(6);
    const ledge = stage.saves[0];
    expect(saveAt(stage, ledge.from)).toBe('save');
    expect(stage.checkpoint).toBe(ledge.from);
    expect(saveAt(stage, ledge.from)).toBe('saved');
    expect(saveAt(stage, ledge.from - 1)).toBe('nothing');
  });

  it('moves the eraser only once the player has moved', () => {
    const stage = buildStage(5);
    stepStage(stage, 5);
    expect(stage.eraser.x).toBe(-ERASER_LEAD);
    expect(hazardAt(stage, 0)).toBeNull();
    stage.eraser.moving = true;
    stepStage(stage, 10);
    expect(hazardAt(stage, 0)).toBe('eraser');
  });

  it('walks bugs back and forth inside their word', () => {
    const stage = buildStage(3);
    const bug = stage.bugs[0];
    for (let i = 0; i < 200; i++) {
      stepStage(stage, 0.1);
      expect(bug.x).toBeGreaterThanOrEqual(bug.from);
      expect(bug.x).toBeLessThanOrEqual(bug.to);
    }
  });
});
