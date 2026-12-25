/**
 * The arcade shell: owns the keyboard, the vim status line, the command line
 * and the sound engine, and swaps "screens" (the lobby, a game, the quit
 * screen) in and out of one page.
 *
 * A screen is `(host, api) => { onEvent, onCommand, setPaused, destroy }`.
 */

import {
  VimKeys,
  DEFAULT_MOTIONS,
  parseCommand,
  bellSetting,
} from './vim-keys.js';
import { ArcadeAudio } from './audio.js';

const ARROW_HINT = 'No arrow keys in here.  h ←   j ↓   k ↑   l →';

/**
 * @param {object} options
 * @param {HTMLElement} options.root
 * @param {Record<string, Function>} options.screens name → screen factory
 *   (may be async, so games can be lazy-loaded)
 * @param {string} options.start name of the first screen
 * @param {string} options.home where `:q` inside a game leads
 */
export function boot({ root, screens, start, home = start }) {
  root.innerHTML = `
    <div class="vma">
      <main class="vma-screen"></main>
      <footer class="vma-bar">
        <div class="vma-status">
          <span class="vma-mode" data-mode="NORMAL">NORMAL</span>
          <span class="vma-file"></span>
          <span class="vma-spacer"></span>
          <span class="vma-showcmd"></span>
          <span class="vma-right"></span>
        </div>
        <div class="vma-cmd">
          <span class="vma-cmd-text" role="status"></span>
          <span class="vma-hints">
            <button type="button" data-keys=":help">:help + Enter</button>
            <button type="button" data-keys=":q">:q + Enter</button>
          </span>
        </div>
      </footer>
      <div class="vma-toast" role="status"></div>
      <button type="button" class="vma-focus"><span>Click to play</span></button>
    </div>`;

  const $ = (sel) => root.querySelector(sel);
  const host = $('.vma-screen');
  const modeEl = $('.vma-mode');
  const fileEl = $('.vma-file');
  const showcmdEl = $('.vma-showcmd');
  const rightEl = $('.vma-right');
  const cmdEl = $('.vma-cmd-text');
  const toastEl = $('.vma-toast');
  const focusEl = $('.vma-focus');

  const parser = new VimKeys();
  const audio = new ArcadeAudio();
  let screen = null;
  let screenName = '';
  let toastTimer = 0;
  let navToken = 0;

  const ui = {
    setFile(text) {
      fileEl.textContent = text;
    },
    setRight(text) {
      rightEl.textContent = text;
    },
    /** Show a line where vim shows messages. kind: 'info' | 'error' | '' */
    message(text, kind = '') {
      cmdEl.textContent = text;
      cmdEl.dataset.kind = kind;
    },
    toast(text, ms = 1800) {
      toastEl.textContent = text;
      toastEl.classList.add('is-on');
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(
        () => toastEl.classList.remove('is-on'),
        ms
      );
    },
  };

  const api = {
    audio,
    ui,
    home,
    go,
    /** Leave the current game: back to the lobby, or the quit screen. */
    exit() {
      go(home === screenName ? 'quit' : home);
    },
    /** Type keys on the player's behalf (on-screen buttons). */
    typeKeys,
    /** A game names the motion keys it uses; the next screen starts afresh. */
    setMotions(motions) {
      parser.motions = new Set(motions);
    },
  };

  async function go(name, params = {}) {
    const token = ++navToken;
    if (screen) {
      screen.destroy?.();
      screen = null;
    }
    parser.reset();
    parser.motions = new Set(DEFAULT_MOTIONS);
    host.innerHTML = '';
    ui.setRight('');
    syncBar();
    screenName = name;
    const factory = name === 'quit' ? createQuitScreen : screens[name];
    const made = await factory(host, api, params);
    if (token !== navToken) {
      made.destroy?.();
      return;
    }
    screen = made;
    screen.setPaused?.(!document.hasFocus());
  }

  function syncBar() {
    const typing = parser.mode === 'cmdline';
    const mode = typing ? 'COMMAND' : 'NORMAL';
    modeEl.textContent = mode;
    modeEl.dataset.mode = mode;
    showcmdEl.textContent = parser.pending;
    if (typing) {
      cmdEl.textContent = ':' + parser.cmdText;
      cmdEl.dataset.kind = 'typing';
    } else if (cmdEl.dataset.kind === 'typing') {
      ui.message('');
    }
  }

  function runCommand(ev) {
    audio.cmdRun();
    const cmd = parseCommand(ev.text);
    if (!cmd.name) {
      return;
    }
    if (ev.keys) {
      ui.message(ev.keys, 'info');
    }
    if (cmd.name === 'mute' || cmd.name === 'unmute') {
      audio.setMuted(cmd.name === 'mute' ? !audio.muted : false);
      ui.message(audio.muted ? 'sound off' : 'sound on', 'info');
      return;
    }
    const bells = cmd.name === 'set' ? bellSetting(cmd.args) : null;
    if (bells !== null) {
      audio.setMuted(!bells);
      ui.message(bells ? 'sound on' : 'sound off', 'info');
      return;
    }
    if (cmd.name === 'music') {
      audio.setMusicOn(!audio.musicOn);
      ui.message(audio.musicOn ? 'music on' : 'music off', 'info');
      return;
    }
    if (screen?.onCommand?.(cmd)) {
      return;
    }
    audio.error();
    ui.message(`E492: Not an editor command: ${cmd.raw}`, 'error');
  }

  function handle(ev) {
    const wasTyping = cmdEl.dataset.kind === 'typing';
    syncBar();
    switch (ev.type) {
      case 'cmdline':
        if (wasTyping) {
          audio.cmdKey();
        } else {
          audio.cmdOpen();
          screen?.setPaused?.(true, 'command');
        }
        return;
      case 'cmdline-cancel':
        audio.cmdCancel();
        screen?.setPaused?.(false, 'command');
        return;
      case 'command':
        screen?.setPaused?.(false, 'command');
        runCommand(ev);
        return;
      case 'count':
        audio.countTick(Number(ev.text.slice(-1)));
        break;
      case 'arrow':
        audio.nope();
        ui.toast(ARROW_HINT, 2400);
        break;
      case 'motion':
        ui.message('');
        break;
      default:
        break;
    }
    screen?.onEvent?.(ev);
  }

  function typeKeys(keys) {
    audio.unlock();
    for (const key of keys) {
      const ev = parser.feed(key);
      if (ev) {
        handle(ev);
      }
    }
  }

  function onKeyDown(e) {
    audio.unlock();
    const ev = parser.feed(e.key, {
      ctrl: e.ctrlKey,
      meta: e.metaKey,
      alt: e.altKey,
    });
    if (!ev) {
      return;
    }
    e.preventDefault();
    handle(ev);
  }

  function onFocusChange() {
    const focused = document.hasFocus();
    focusEl.classList.toggle('is-on', !focused);
    screen?.setPaused?.(!focused, 'focus');
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('focus', onFocusChange);
  window.addEventListener('blur', onFocusChange);
  window.addEventListener('pointerdown', () => audio.unlock());
  focusEl.addEventListener('click', () => {
    window.focus();
    onFocusChange();
  });
  root.querySelector('.vma-hints').addEventListener('click', (e) => {
    const keys = e.target.closest('button')?.dataset.keys;
    if (keys) {
      typeKeys([...keys, 'Enter']);
    }
  });

  /** The screen `:q` leads to when there is nowhere further back to go. */
  function createQuitScreen(hostEl) {
    const standalone = home !== 'lobby';
    audio.stopMusic();
    audio.quit();
    ui.setFile('[No Name]');
    ui.message('');
    hostEl.innerHTML = `
      <section class="quit">
        <div class="blok"></div>
        <h1>You <b>quit vim.</b></h1>
        <p>${
          standalone
            ? 'Level closed. That <kbd>:q</kbd> <kbd>Enter</kbd> you just typed is the most searched-for vim command there is, and now it lives in your fingers.'
            : 'Arcade closed. That <kbd>:q</kbd> <kbd>Enter</kbd> you just typed is the most searched-for vim command there is, and now it lives in your fingers.'
        }</p>
        <p>Press <kbd>Enter</kbd> to ${standalone ? 'play again' : 'open the arcade again'}.${
          standalone
            ? ' Or visit <a href="../index.html">the full arcade</a>.'
            : ''
        }</p>
      </section>`;
    return {
      onEvent(ev) {
        if (ev.type === 'enter') {
          go(start);
        }
      },
      onCommand(cmd) {
        if (cmd.name === 'q' || cmd.name === 'wq') {
          ui.message('Already out. Press Enter to come back in.', 'info');
          return true;
        }
        return false;
      },
    };
  }

  onFocusChange();
  go(start);
  return api;
}
