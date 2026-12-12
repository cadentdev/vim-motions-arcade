import { describe, it, expect, beforeEach } from 'vitest';
import {
  VimKeys,
  parseCommand,
  bellSetting,
} from '../../../games/shared/vim-keys.js';

describe('VimKeys', () => {
  let keys;
  const type = (text) => [...text].map((k) => keys.feed(k)).at(-1);

  beforeEach(() => {
    keys = new VimKeys();
  });

  it('turns h j k l into motions with a count of 1', () => {
    for (const key of ['h', 'j', 'k', 'l']) {
      expect(keys.feed(key)).toEqual({
        type: 'motion',
        key,
        count: 1,
        hasCount: false,
      });
    }
  });

  it('collects a count before a motion', () => {
    expect(keys.feed('3')).toEqual({ type: 'count', text: '3' });
    expect(keys.pending).toBe('3');
    expect(keys.feed('k')).toEqual({
      type: 'motion',
      key: 'k',
      count: 3,
      hasCount: true,
    });
    expect(keys.pending).toBe('');
  });

  it('reads 0 as a motion alone but as a digit inside a count', () => {
    expect(keys.feed('0')).toMatchObject({ type: 'motion', key: '0' });
    expect(type('10j')).toMatchObject({ key: 'j', count: 10 });
  });

  it('caps runaway counts at four digits', () => {
    expect(type('123456j')).toMatchObject({ count: 1234 });
  });

  it('Escape forgets a pending count', () => {
    keys.feed('7');
    expect(keys.feed('Escape')).toEqual({ type: 'cancel' });
    expect(keys.feed('j')).toMatchObject({ count: 1, hasCount: false });
  });

  it('treats Ctrl-[ and Ctrl-c as Escape and ignores other chords', () => {
    keys.feed('4');
    expect(keys.feed('[', { ctrl: true })).toEqual({ type: 'cancel' });
    expect(keys.feed('c', { ctrl: true })).toEqual({ type: 'cancel' });
    expect(keys.feed('r', { ctrl: true })).toBeNull();
    expect(keys.feed('l', { meta: true })).toBeNull();
  });

  it('ignores bare modifier keys without losing the count', () => {
    keys.feed('2');
    expect(keys.feed('Shift')).toBeNull();
    expect(keys.feed('j')).toMatchObject({ count: 2 });
  });

  it('supports gg and G, with counts', () => {
    expect(keys.feed('g')).toEqual({ type: 'pending', text: 'g' });
    expect(keys.feed('g')).toMatchObject({ type: 'motion', key: 'gg' });
    expect(type('3gg')).toMatchObject({ key: 'gg', count: 3, hasCount: true });
    expect(keys.feed('G')).toMatchObject({ key: 'G', hasCount: false });
  });

  it('reports arrows, Enter and unknown keys, dropping the count', () => {
    keys.feed('5');
    expect(keys.feed('ArrowUp')).toEqual({ type: 'arrow', key: 'ArrowUp' });
    expect(keys.pending).toBe('');
    expect(keys.feed('Enter')).toEqual({ type: 'enter' });
    expect(keys.feed('w')).toEqual({ type: 'unknown', key: 'w' });
  });

  it('only recognises the motions it was given', () => {
    keys = new VimKeys({ motions: ['j', 'k', 'w'] });
    expect(keys.feed('w')).toMatchObject({ type: 'motion', key: 'w' });
    expect(keys.feed('h')).toEqual({ type: 'unknown', key: 'h' });
    expect(keys.feed('g')).toEqual({ type: 'unknown', key: 'g' });
  });

  describe('command line', () => {
    it('types and runs :q', () => {
      expect(keys.feed(':')).toEqual({ type: 'cmdline', text: '' });
      expect(keys.mode).toBe('cmdline');
      expect(keys.feed('q')).toEqual({ type: 'cmdline', text: 'q' });
      expect(keys.feed('Enter')).toEqual({ type: 'command', text: 'q' });
      expect(keys.mode).toBe('normal');
    });

    it('does not treat letters as motions while typing', () => {
      expect(type(':help')).toEqual({ type: 'cmdline', text: 'help' });
    });

    it('Backspace edits, and leaves the command line when empty', () => {
      type(':qa');
      expect(keys.feed('Backspace')).toEqual({ type: 'cmdline', text: 'q' });
      keys.feed('Backspace');
      expect(keys.feed('Backspace')).toEqual({ type: 'cmdline-cancel' });
      expect(keys.mode).toBe('normal');
    });

    it('Escape cancels', () => {
      type(':wq');
      expect(keys.feed('Escape')).toEqual({ type: 'cmdline-cancel' });
      expect(keys.feed('j')).toMatchObject({ type: 'motion' });
    });

    it('ZZ and ZQ quit like :x and :q!', () => {
      expect(type('ZZ')).toEqual({ type: 'command', text: 'x', keys: 'ZZ' });
      expect(type('ZQ')).toEqual({ type: 'command', text: 'q!', keys: 'ZQ' });
      expect(type('Zj')).toEqual({ type: 'unknown', key: 'Zj' });
    });
  });
});

describe('parseCommand', () => {
  it('normalises the many ways to quit', () => {
    for (const text of ['q', 'quit', 'qa', ':q', '  q  ']) {
      expect(parseCommand(text).name).toBe('q');
    }
    for (const text of ['wq', 'x', 'exit']) {
      expect(parseCommand(text).name).toBe('wq');
    }
  });

  it('reads the bang and arguments', () => {
    expect(parseCommand('q!')).toMatchObject({ name: 'q', bang: true });
    expect(parseCommand('set relativenumber')).toMatchObject({
      name: 'set',
      args: 'relativenumber',
    });
  });

  it('reads :e! as edit with a bang', () => {
    expect(parseCommand('e!')).toMatchObject({ name: 'e', bang: true });
    expect(parseCommand('edit!')).toMatchObject({ name: 'e', bang: true });
    expect(parseCommand('e')).toMatchObject({ name: 'e', bang: false });
  });

  it("maps vim's bell options to sound off and on", () => {
    for (const args of ['noerrorbells', 'noeb', 'belloff=all']) {
      expect(bellSetting(args)).toBe(false);
    }
    for (const args of ['errorbells', 'eb', 'belloff=']) {
      expect(bellSetting(args)).toBe(true);
    }
    expect(bellSetting('relativenumber')).toBeNull();
    expect(bellSetting('')).toBeNull();
  });

  it('keeps unknown commands and tolerates junk', () => {
    expect(parseCommand('frobnicate')).toMatchObject({
      name: 'frobnicate',
      raw: 'frobnicate',
    });
    expect(parseCommand('').name).toBe('');
    expect(parseCommand('42').name).toBe('');
  });
});
