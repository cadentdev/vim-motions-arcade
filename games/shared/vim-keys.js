/**
 * VimKeys: a tiny, pure key parser shared by every arcade game.
 *
 * Feed it one key at a time and it answers with a single event describing
 * what a vim user would expect to happen: a motion with its count, a pending
 * count, command-line editing, or a finished `:command`.
 *
 * It holds no DOM or game state, so it is fully unit-testable.
 */

const IGNORED_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'Tab',
  'Dead',
  'Unidentified',
  'ContextMenu',
  'NumLock',
  'ScrollLock',
  'AltGraph',
  'OS',
]);

const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

const MAX_COUNT_DIGITS = 4;

export const DEFAULT_MOTIONS = ['h', 'j', 'k', 'l', '0', '$', 'gg', 'G'];

export class VimKeys {
  /**
   * @param {{ motions?: string[] }} [options] motions this parser recognises
   */
  constructor({ motions = DEFAULT_MOTIONS } = {}) {
    this.motions = new Set(motions);
    this.reset();
  }

  /** Forget any half-typed count, prefix or command line. */
  reset() {
    this.mode = 'normal';
    this.countText = '';
    this.prefix = '';
    this.cmdText = '';
  }

  /** What vim's `showcmd` would display: the pending count and prefix. */
  get pending() {
    return this.countText + this.prefix;
  }

  /**
   * @param {string} key a KeyboardEvent.key value
   * @param {{ ctrl?: boolean, meta?: boolean, alt?: boolean }} [mods]
   * @returns {object|null} an event, or null when the key is not ours
   */
  feed(key, { ctrl = false, meta = false, alt = false } = {}) {
    if (IGNORED_KEYS.has(key)) {
      return null;
    }
    // Ctrl-[ and Ctrl-c are the classic ways to say Escape.
    if (ctrl && !meta && !alt && (key === '[' || key === 'c')) {
      key = 'Escape';
    } else if (ctrl || meta || alt) {
      return null;
    }
    return this.mode === 'cmdline'
      ? this.feedCmdline(key)
      : this.feedNormal(key);
  }

  feedCmdline(key) {
    if (key === 'Escape') {
      this.reset();
      return { type: 'cmdline-cancel' };
    }
    if (key === 'Enter') {
      const text = this.cmdText;
      this.reset();
      return { type: 'command', text };
    }
    if (key === 'Backspace') {
      // Like vim: backspacing over the colon leaves the command line.
      if (this.cmdText === '') {
        this.reset();
        return { type: 'cmdline-cancel' };
      }
      this.cmdText = this.cmdText.slice(0, -1);
      return { type: 'cmdline', text: this.cmdText };
    }
    if (key.length === 1) {
      this.cmdText += key;
      return { type: 'cmdline', text: this.cmdText };
    }
    return { type: 'cmdline', text: this.cmdText };
  }

  feedNormal(key) {
    if (key === 'Escape') {
      this.reset();
      return { type: 'cancel' };
    }

    if (this.prefix) {
      return this.feedPrefixed(key);
    }

    const isDigit = key.length === 1 && key >= '0' && key <= '9';
    if (isDigit && (key !== '0' || this.countText !== '')) {
      if (this.countText.length < MAX_COUNT_DIGITS) {
        this.countText += key;
      }
      return { type: 'count', text: this.countText };
    }

    if (key === ':') {
      this.reset();
      this.mode = 'cmdline';
      return { type: 'cmdline', text: '' };
    }

    if (key === 'g' && this.motions.has('gg')) {
      this.prefix = 'g';
      return { type: 'pending', text: this.pending };
    }
    if (key === 'Z') {
      this.prefix = 'Z';
      return { type: 'pending', text: this.pending };
    }

    if (this.motions.has(key)) {
      return this.motion(key);
    }

    this.reset();
    if (ARROW_KEYS.has(key)) {
      return { type: 'arrow', key };
    }
    if (key === 'Enter') {
      return { type: 'enter' };
    }
    return { type: 'unknown', key };
  }

  feedPrefixed(key) {
    const prefix = this.prefix;
    if (prefix === 'g' && key === 'g') {
      return this.motion('gg');
    }
    this.reset();
    if (prefix === 'Z' && key === 'Z') {
      return { type: 'command', text: 'x', keys: 'ZZ' };
    }
    if (prefix === 'Z' && key === 'Q') {
      return { type: 'command', text: 'q!', keys: 'ZQ' };
    }
    return { type: 'unknown', key: prefix + key };
  }

  motion(key) {
    const hasCount = this.countText !== '';
    const count = hasCount ? parseInt(this.countText, 10) : 1;
    this.reset();
    return { type: 'motion', key, count, hasCount };
  }
}

const COMMAND_ALIASES = {
  q: 'q',
  quit: 'q',
  qa: 'q',
  qall: 'q',
  wq: 'wq',
  wqa: 'wq',
  x: 'wq',
  xit: 'wq',
  exit: 'wq',
  w: 'w',
  write: 'w',
  h: 'help',
  help: 'help',
  e: 'e',
  edit: 'e',
  se: 'set',
  set: 'set',
};

/**
 * Read a `:set` argument that switches vim's bells, which the arcade uses for
 * its sound effects: `noerrorbells` / `noeb` and `belloff=all` silence them,
 * `errorbells` / `eb` and `belloff=` bring them back.
 * @param {string} args what follows `:set`
 * @returns {boolean | null} true for sound on, false for off, null otherwise
 */
export function bellSetting(args) {
  const arg = args.trim().replace(/\s+/g, '');
  if (['noerrorbells', 'noeb', 'belloff=all'].includes(arg)) {
    return false;
  }
  if (['errorbells', 'eb', 'belloff='].includes(arg)) {
    return true;
  }
  return null;
}

/**
 * Split an Ex command such as `q!` or `set nomusic` into its parts.
 * @param {string} text the command line without its leading colon
 * @returns {{ name: string, bang: boolean, args: string, raw: string }}
 */
export function parseCommand(text) {
  const raw = text.trim().replace(/^:+/, '').trim();
  const match = raw.match(/^([A-Za-z]+)(!?)\s*(.*)$/);
  if (!match) {
    return { name: '', bang: false, args: '', raw };
  }
  const word = match[1];
  return {
    name: COMMAND_ALIASES[word] ?? word,
    bang: match[2] === '!',
    args: match[3].trim(),
    raw,
  };
}
