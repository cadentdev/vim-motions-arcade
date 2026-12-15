/**
 * The lobby: a game picker that behaves like a vim buffer. `j`/`k` (with
 * counts), `gg` and `G` move the cursor, Enter opens a game, `:q` quits.
 */

import { GAMES } from './registry.js';

const HELP =
  'j down · k up · 3j three down · gg top · G bottom · Enter play · :q then Enter quits · :set noeb mutes';

export function createLobby(host, api, params = {}) {
  const { audio, ui } = api;
  let selected = Math.max(
    0,
    GAMES.findIndex((g) => g.id === params.focus)
  );

  host.innerHTML = `
    <section class="lobby">
      <div class="lobby-glyphs" aria-hidden="true">
        <i style="left:-3%;top:-12%">h</i>
        <i style="left:30%;top:48%;animation-delay:-6s">j</i>
        <i style="right:22%;top:-18%;animation-delay:-11s">k</i>
        <i style="right:-2%;top:40%;animation-delay:-3s">l</i>
      </div>
      <div class="lobby-hero">
        <p class="lobby-kicker">${GAMES.length} games · one keyboard · no mouse</p>
        <h1>
          <span>Vim</span>
          <span class="is-hollow">Motions</span>
          <span class="is-keys">Arcade</span>
        </h1>
        <p class="lobby-lede">Arcade games you steer with vim keys. Play until
        your fingers know the moves without asking you first.</p>
        <div class="lobby-how">
          <kbd>j</kbd><kbd>k</kbd><em>choose</em>
          <kbd>Enter</kbd><em>play</em>
          <kbd>:q</kbd><kbd>Enter</kbd><em>quit</em>
        </div>
      </div>
      <ol class="lobby-list">
        ${GAMES.map(
          (game, i) => `
          <li class="lobby-item ${game.load ? 'is-ready' : ''}" data-index="${i}">
            <span class="lobby-num"></span>
            <span class="lobby-slot"></span>
            <div>
              <h2 class="lobby-name">${game.name}</h2>
              <span class="lobby-keys">${game.keys}</span>
            </div>
            <span class="lobby-state">${game.load ? 'Play' : 'Soon'}</span>
            <p class="lobby-desc">${game.desc}</p>
          </li>`
        ).join('')}
        <li class="blok lobby-blok" aria-hidden="true"></li>
      </ol>
    </section>`;

  const items = [...host.querySelectorAll('.lobby-item')];
  const blok = host.querySelector('.lobby-blok');
  const list = host.querySelector('.lobby-list');

  function render() {
    items.forEach((item, i) => {
      const isSelected = i === selected;
      item.classList.toggle('is-selected', isSelected);
      // Hybrid line numbers, as with `:set number relativenumber`.
      item.querySelector('.lobby-num').textContent = isSelected
        ? i + 1
        : Math.abs(i - selected);
    });
    placeBlok();
    ui.setFile('arcade/');
    ui.setRight(`${selected + 1}:1`);
  }

  function placeBlok() {
    const item = items[selected];
    blok.style.transform = `translateY(${item.offsetTop + 7}px)`;
    item.scrollIntoView({ block: 'nearest' });
  }

  function moveTo(index) {
    const next = Math.max(0, Math.min(GAMES.length - 1, index));
    if (next === selected) {
      audio.bump();
      return;
    }
    selected = next;
    audio.menuMove(GAMES.length - selected);
    render();
  }

  async function open() {
    const game = GAMES[selected];
    if (!game.load) {
      audio.error();
      ui.message(
        `E484: Can't open file ${game.id}: still in the workshop`,
        'error'
      );
      const item = items[selected];
      item.classList.remove('is-shaking');
      void item.offsetWidth;
      item.classList.add('is-shaking');
      return;
    }
    audio.launch();
    api.go(game.id);
  }

  function onClick(e) {
    const item = e.target.closest('.lobby-item');
    if (!item) {
      return;
    }
    const index = Number(item.dataset.index);
    if (index === selected) {
      open();
    } else {
      moveTo(index);
    }
  }

  list.addEventListener('click', onClick);
  // The description opening changes row heights, so re-seat the cursor.
  list.addEventListener('transitionend', placeBlok);
  window.addEventListener('resize', placeBlok);

  render();
  ui.message('');
  audio.startMusic({ tempo: 96, intensity: 0 });

  return {
    onEvent(ev) {
      if (ev.type === 'motion') {
        switch (ev.key) {
          case 'j':
            moveTo(selected + ev.count);
            break;
          case 'k':
            moveTo(selected - ev.count);
            break;
          case 'gg':
            moveTo(ev.hasCount ? ev.count - 1 : 0);
            break;
          case 'G':
            moveTo(ev.hasCount ? ev.count - 1 : GAMES.length - 1);
            break;
          case 'l':
            open();
            break;
          default:
            audio.bump();
        }
      } else if (ev.type === 'enter') {
        open();
      } else if (ev.type === 'unknown') {
        audio.nope();
      }
    },
    onCommand(cmd) {
      if (cmd.name === 'q' || cmd.name === 'wq') {
        api.go('quit');
        return true;
      }
      if (cmd.name === 'help') {
        ui.message(HELP, 'info');
        return true;
      }
      return false;
    },
    destroy() {
      window.removeEventListener('resize', placeBlok);
    },
  };
}
