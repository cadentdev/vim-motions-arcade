/**
 * Hop Count: the screen. Rendering, sound and input on top of `model.js`.
 *
 * Teaches: h j k l, then counts (`3k`) with relative line numbers.
 */

import {
  COLS,
  buildStage,
  stepStage,
  carOffsets,
  carAt,
  resolveMove,
  MAX_LEAP,
  leapNeeded,
  bitAt,
} from './model.js';

const C = {
  ink: '#17132e',
  text: '#f1ecff',
  muted: '#6b6399',
  tangerine: '#ff8a3d',
  mint: '#5ef2c2',
  butter: '#ffd95a',
  rose: '#ff4d7a',
};
const CAR_TINTS = ['#6cc7ff', '#b69cff', '#5ef2c2', '#f1ecff'];
const MONO = '"Martian Mono", ui-monospace, Menlo, Consolas, monospace';

const GUTTER = 2.6; // width of the line-number gutter, in cells
const START_LIVES = 3;
const MAX_LIVES = 5;
const BONUS_SECONDS = 25;
const STEP_TIME = 0.08;
const LEAP_TIME = 0.17;
const BEST_KEY = 'vma.hop-count.best';

const kbd = (s) => `<kbd>${s}</kbd>`;

const LATE_TIPS = [
  () => `A counted leap is one move. Nothing can touch you in the air.`,
  () => `Typed the wrong number? ${kbd('Esc')} clears it.`,
  (d) =>
    `Don't count lines yourself. The gutter already did: read it, type it, press ${kbd(d)}.`,
  () =>
    `Need a breather? ${kbd(':help')} pauses. Finished? ${kbd(':q')} quits.`,
  () =>
    `${kbd('0')} jumps to the start of the line and ${kbd('$')} to the end.`,
];

function tipFor(stage) {
  const d = stage.dirKey;
  switch (stage.n) {
    case 1:
      return `Press ${kbd('k')} to move up a line. Dodge the tokens and reach the ${kbd(':w')} line to save.`;
    case 2:
      return `Now back down with ${kbd('j')}. ${kbd('h')} and ${kbd('l')} slide sideways: grab the gold bits.`;
    case 3:
      return `Traffic is speeding up. Rest four fingers on ${kbd('h')}${kbd('j')}${kbd('k')}${kbd('l')} and don't look down.`;
    case 4:
      return `The gutter now counts lines away from you. Firewalls can't be walked on, so leap: type ${kbd('2')} then ${kbd(d)}.`;
    case 5:
      return `Thicker firewalls. Read the gutter number on the line you want, type it, then ${kbd(d)}.`;
    case 6:
      return `Counts work sideways too. Try ${kbd('5')}${kbd('l')} to cross a road in one move.`;
    default:
      return LATE_TIPS[(stage.n - 7) % LATE_TIPS.length](d);
  }
}

function loadBest() {
  try {
    return Number(window.localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(score) {
  try {
    window.localStorage.setItem(BEST_KEY, String(score));
  } catch {
    // storage can be unavailable; the game works without it
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

export function createHopCount(host, api, params = {}) {
  const { audio, ui } = api;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  host.innerHTML = `
    <section class="hc">
      <header class="hc-hud">
        <h1 class="hc-title">Hop <span>Count</span></h1>
        <div class="hc-stat"><small>stage</small><b data-el="stage">01</b></div>
        <div class="hc-lives" data-el="lives" aria-label="lives"></div>
        <div class="hc-bonus" title="time bonus"><i data-el="bonus"></i></div>
        <div class="hc-stat hc-score"><small>score</small><b data-el="score">0</b></div>
      </header>
      <div class="hc-board">
        <canvas></canvas>
        <div class="hc-overlay" data-el="overlay"></div>
      </div>
      <footer class="hc-coach">
        <p class="hc-tip" data-el="tip"></p>
        <div class="hc-caps" data-el="caps">
          <button type="button" class="is-count" data-key="2">2</button>
          <button type="button" class="is-count" data-key="3">3</button>
          <button type="button" class="is-count" data-key="4">4</button>
          <button type="button" data-key="h"><span>h<small>←</small></span></button>
          <button type="button" data-key="j"><span>j<small>↓</small></span></button>
          <button type="button" data-key="k"><span>k<small>↑</small></span></button>
          <button type="button" data-key="l"><span>l<small>→</small></span></button>
        </div>
      </footer>
    </section>`;

  const el = {};
  host.querySelectorAll('[data-el]').forEach((node) => {
    el[node.dataset.el] = node;
  });
  const board = host.querySelector('.hc-board');
  const canvas = host.querySelector('canvas');
  const ctx = canvas.getContext('2d');

  const g = {
    phase: 'playing',
    phaseT: 0,
    paused: false,
    help: false,
    stage: null,
    stageT: 0,
    pos: { row: 0, col: 0 },
    from: { row: 0, col: 0 },
    hopT: 1,
    hopDur: STEP_TIME,
    hopDist: 0,
    facing: { x: 0, y: -1 },
    score: 0,
    lives: START_LIVES,
    best: loadBest(),
    progress: 0,
    keys: 0,
    leaps: 0,
    stageDeaths: 0,
    bitStreak: 0,
    pendingCount: 0,
    invuln: 0,
    shake: 0,
    time: 0,
    particles: [],
    floats: [],
    ghosts: [],
  };

  const view = { w: 0, h: 0, cell: 32, ox: 0, oy: 0 };
  let raf = 0;
  let lastFrame = 0;

  // ---- HUD and overlays --------------------------------------------------

  function updateHud(popScore = false) {
    el.score.textContent = g.score.toLocaleString('en-US');
    el.stage.textContent = String(g.stage.n).padStart(2, '0');
    const shown = Math.max(START_LIVES, g.lives);
    el.lives.innerHTML = Array.from(
      { length: shown },
      (_, i) => `<i class="${i < g.lives ? '' : 'is-lost'}"></i>`
    ).join('');
    if (popScore) {
      el.score.classList.remove('is-pop');
      void el.score.offsetWidth;
      el.score.classList.add('is-pop');
    }
    ui.setRight(`${g.pos.row + 1}:${g.pos.col + 1}`);
  }

  function setTip(html) {
    el.tip.innerHTML = html;
    el.tip.classList.remove('is-new');
    void el.tip.offsetWidth;
    el.tip.classList.add('is-new');
  }

  function showCard(html) {
    el.overlay.innerHTML = `<div class="hc-card">${html}</div>`;
  }

  function showHelp() {
    g.help = true;
    showCard(`
      <h2>How to hop</h2>
      <table>
        <tr><td>${kbd('h')} ${kbd('j')} ${kbd('k')} ${kbd('l')}</td><td>left, down, up, right</td></tr>
        <tr><td>${kbd('3')}${kbd('k')}</td><td>leap 3 lines up in one move (5 at most)</td></tr>
        <tr><td>${kbd('Esc')}</td><td>forget a half-typed count</td></tr>
        <tr><td>${kbd(':q')} ${kbd('Enter')}</td><td>quit this game</td></tr>
        <tr><td>${kbd(':restart')}</td><td>start over from stage 1</td></tr>
        <tr><td>${kbd(':mute')} ${kbd(':music')}</td><td>sound and music on or off</td></tr>
      </table>
      <p class="is-foot">Paused. Press any key to carry on.</p>`);
  }

  function addScore(points) {
    g.score += points;
    updateHud(true);
  }

  // ---- stage flow --------------------------------------------------------

  function startGame() {
    g.score = 0;
    g.lives = START_LIVES;
    // `?stage=6` on the standalone page drops a level designer into a stage.
    const first = Math.max(1, Math.floor(Number(params.stage)) || 1);
    loadStage(first, first % 2 === 1, Math.floor(COLS / 2));
  }

  function loadStage(n, fromBottom, col) {
    const stage = buildStage(n, fromBottom);
    g.stage = stage;
    g.stageT = 0;
    g.pos = { row: stage.startRow, col };
    g.from = { ...g.pos };
    g.hopT = 1;
    g.facing = { x: 0, y: fromBottom ? -1 : 1 };
    g.progress = 0;
    g.keys = 0;
    g.leaps = 0;
    g.stageDeaths = 0;
    g.bitStreak = 0;
    g.pendingCount = 0;
    g.invuln = 0;
    g.phase = 'playing';
    g.phaseT = 0;
    g.ghosts.length = 0;

    el.overlay.innerHTML = `
      <div class="hc-banner">
        <b>${String(n).padStart(2, '0')}</b><br /><span>${stage.name}</span>
      </div>`;
    el.caps.classList.toggle('has-counts', stage.relnum);
    setTip(tipFor(stage));
    ui.setFile(stage.file);
    if (n === 4) {
      ui.message(':set relativenumber', 'info');
      audio.reveal();
    } else {
      ui.message('');
    }
    audio.startMusic({
      tempo: Math.min(152, 104 + n * 4),
      intensity: n >= 5 ? 3 : n >= 2 ? 2 : 1,
    });
    updateHud();
  }

  function stageClear() {
    const stage = g.stage;
    g.phase = 'clear';
    g.phaseT = 0;
    const timeBonus =
      Math.round((clamp01(1 - stage.time / BONUS_SECONDS) * 300) / 10) * 10;
    const flawless = g.stageDeaths === 0 ? 100 : 0;
    addScore(200 + timeBonus + flawless);
    audio.clear();
    burst(g.pos.row, g.pos.col, C.mint, 28, 1.3);

    let extra = '';
    if (stage.n % 4 === 0 && g.lives < MAX_LIVES) {
      g.lives++;
      extra = '<p class="is-foot">Extra life.</p>';
      window.setTimeout(() => audio.extraLife(), 650);
      updateHud();
    }
    ui.message(`"${stage.file}" written`, 'info');
    showCard(`
      <h2>Saved.</h2>
      <p class="is-written">"${stage.file}" written</p>
      <dl>
        <div><dt>time</dt><dd>${stage.time.toFixed(1)}s</dd></div>
        <div><dt>keys</dt><dd>${g.keys}</dd></div>
        <div><dt>leaps</dt><dd>${g.leaps}</dd></div>
        <div><dt>bonus</dt><dd>+${timeBonus + flawless}</dd></div>
      </dl>${extra}`);
  }

  function nextStage() {
    loadStage(g.stage.n + 1, g.pos.row !== 0, g.pos.col);
  }

  function die(car) {
    g.phase = 'dying';
    g.phaseT = 0;
    g.lives--;
    g.stageDeaths++;
    g.pendingCount = 0;
    g.shake = 0.45;
    audio.die();
    burst(g.pos.row, g.pos.col, C.tangerine, 30, 1.6);
    burst(g.pos.row, g.pos.col, C.text, 10, 1);
    ui.message(
      `Run over by ${car.label}. ${g.lives > 0 ? `${g.lives} left.` : ''}`,
      'error'
    );
    updateHud();
  }

  function respawn() {
    g.pos = { row: g.stage.startRow, col: g.pos.col };
    g.from = { ...g.pos };
    g.hopT = 1;
    g.invuln = 1.3;
    g.phase = 'playing';
    ui.message('');
    updateHud();
  }

  function gameOver() {
    g.phase = 'over';
    audio.stopMusic();
    audio.gameOver();
    const isBest = g.score > g.best;
    if (isBest) {
      g.best = g.score;
      saveBest(g.best);
    }
    showCard(`
      <h2>Game over</h2>
      <p>${isBest ? 'A new personal best.' : 'The traffic won this round.'}</p>
      <dl>
        <div><dt>score</dt><dd>${g.score.toLocaleString('en-US')}</dd></div>
        <div><dt>best</dt><dd>${g.best.toLocaleString('en-US')}</dd></div>
        <div><dt>stage</dt><dd>${g.stage.n}</dd></div>
      </dl>
      <p class="is-foot">${kbd('Enter')} play again &nbsp; ${kbd(':q')} quit</p>`);
  }

  // ---- moving ------------------------------------------------------------

  function flashCap(key) {
    const cap = el.caps.querySelector(`[data-key="${key}"]`);
    if (cap) {
      cap.classList.add('is-hit');
      window.setTimeout(() => cap.classList.remove('is-hit'), 110);
    }
  }

  function tryMove(ev) {
    g.pendingCount = 0;
    g.keys += 1 + (ev.hasCount ? String(ev.count).length : 0);
    flashCap(ev.key);

    if (ev.key === 'gg' || ev.key === 'G') {
      audio.bump();
      ui.message(
        'gg and G are for a later game. Cross this one on foot.',
        'info'
      );
      return;
    }

    const step = {
      h: { x: -1, y: 0 },
      l: { x: 1, y: 0 },
      k: { x: 0, y: -1 },
      j: { x: 0, y: 1 },
      0: { x: -1, y: 0 },
      $: { x: 1, y: 0 },
    }[ev.key];
    g.facing = step;

    const res = resolveMove(g.stage, g.pos, ev.key, ev.count);
    if (res.blocked) {
      audio.bump();
      g.shake = Math.max(g.shake, 0.12);
      if (res.blocked === 'far') {
        ui.message(
          `${ev.count}${ev.key} is too far. The longest leap is ${MAX_LEAP} lines.`,
          'error'
        );
      } else if (res.blocked === 'wall') {
        const need = leapNeeded(g.stage, g.pos, ev.key);
        sparks(g.pos.row + step.y * 0.5, g.pos.col, C.rose);
        if (ev.hasCount) {
          ui.message(
            `${ev.count}${ev.key} lands inside the firewall.`,
            'error'
          );
        } else if (need) {
          ui.message(`Firewall. Leap it: type ${need}${ev.key}`, 'error');
        }
      }
      return;
    }

    const vertical = res.row !== g.pos.row;
    const isLeap = res.distance >= 2;
    g.from = { ...g.pos };
    g.pos = { row: res.row, col: res.col };
    g.hopT = 0;
    g.hopDist = res.distance;
    g.hopDur = isLeap ? LEAP_TIME : STEP_TIME;

    const progress = Math.abs(res.row - g.stage.startRow);
    if (progress > g.progress) {
      addScore((progress - g.progress) * 10);
      g.progress = progress;
    }

    if (isLeap) {
      audio.leap(res.distance, vertical ? progress : 3);
      if (ev.hasCount) {
        const bonus = res.distance * 15;
        g.leaps++;
        addScore(bonus);
        float(res.row, res.col, `${ev.count}${ev.key}  +${bonus}`, C.butter);
      }
      const trail = Math.min(res.distance, 10);
      for (let i = 0; i < trail; i++) {
        const f = i / trail;
        g.ghosts.push({
          row: g.from.row + (res.row - g.from.row) * f,
          col: g.from.col + (res.col - g.from.col) * f,
          life: 0.28 + f * 0.12,
          max: 0.4,
        });
      }
    } else if (vertical) {
      audio.hop(progress);
    } else {
      audio.slide(step.x);
    }
    dust(g.from.row, g.from.col);
    updateHud();
  }

  function onLand() {
    const bit = bitAt(g.stage, g.pos.row, g.pos.col);
    if (bit) {
      bit.taken = true;
      audio.bit(g.bitStreak++);
      addScore(50);
      burst(g.pos.row, g.pos.col, C.butter, 12, 0.9);
      float(g.pos.row, g.pos.col, '+50', C.butter);
      if (g.stage.bits.every((b) => b.taken)) {
        addScore(150);
        float(g.pos.row - 0.6, g.pos.col, 'ALL BITS  +150', C.mint);
      }
    }
    if (g.pos.row === g.stage.goalRow) {
      stageClear();
    }
  }

  // ---- particles ---------------------------------------------------------

  function burst(row, col, color, amount, power) {
    const n = calm ? Math.ceil(amount / 4) : amount;
    for (let i = 0; i < n; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (2 + Math.random() * 7) * power;
      g.particles.push({
        x: col + 0.5,
        y: row + 0.5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.35 + Math.random() * 0.5,
        max: 0.85,
        size: 0.08 + Math.random() * 0.16,
        color,
        spin: Math.random() * 6,
      });
    }
  }

  function sparks(row, col, color) {
    burst(row, col, color, 8, 0.6);
  }

  function dust(row, col) {
    if (calm) {
      return;
    }
    for (let i = 0; i < 3; i++) {
      g.particles.push({
        x: col + 0.5 + (Math.random() - 0.5) * 0.4,
        y: row + 0.5 + (Math.random() - 0.5) * 0.4,
        vx: (Math.random() - 0.5) * 2 - g.facing.x * 2,
        vy: (Math.random() - 0.5) * 2 - g.facing.y * 2,
        life: 0.25,
        max: 0.25,
        size: 0.1,
        color: 'rgba(255,255,255,0.5)',
        spin: 0,
      });
    }
  }

  function float(row, col, text, color) {
    g.floats.push({ x: col + 0.5, y: row, text, color, life: 0.9, max: 0.9 });
  }

  // ---- update ------------------------------------------------------------

  function update(dt) {
    g.time += dt;
    g.stageT += dt;
    g.shake = Math.max(0, g.shake - dt);
    g.invuln = Math.max(0, g.invuln - dt);

    stepStage(g.stage, g.phase === 'playing' ? dt : dt * 0.6);
    if (g.phase !== 'playing') {
      // stepStage advanced the stage clock; only play time should count
      g.stage.time -= dt * 0.6;
    }

    if (g.phase === 'playing') {
      if (g.hopT < 1) {
        g.hopT = Math.min(1, g.hopT + dt / g.hopDur);
        if (g.hopT === 1) {
          onLand();
        }
      }
      if (g.phase === 'playing' && g.hopT === 1 && g.invuln === 0) {
        const car = carAt(g.stage, g.pos.row, g.pos.col);
        if (car) {
          die(car);
        }
      }
    } else if (g.phase === 'dying') {
      g.phaseT += dt;
      if (g.phaseT > 0.9) {
        if (g.lives > 0) {
          respawn();
        } else {
          gameOver();
        }
      }
    } else if (g.phase === 'clear') {
      g.phaseT += dt;
      if (g.phaseT > 1.9) {
        nextStage();
      }
    }

    for (const p of g.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy = p.vy * 0.92 + 9 * dt;
      p.life -= dt;
    }
    g.particles = g.particles.filter((p) => p.life > 0);
    for (const f of g.floats) {
      f.y -= dt * 1.1;
      f.life -= dt;
    }
    g.floats = g.floats.filter((f) => f.life > 0);
    for (const ghost of g.ghosts) {
      ghost.life -= dt;
    }
    g.ghosts = g.ghosts.filter((ghost) => ghost.life > 0);

    el.bonus.style.transform = `scaleX(${clamp01(1 - g.stage.time / BONUS_SECONDS)})`;
  }

  // ---- drawing -----------------------------------------------------------

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = board.clientWidth;
    const h = board.clientHeight;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    view.w = w;
    view.h = h;
  }

  function layout() {
    const rows = g.stage.rows.length;
    const cell = Math.max(
      12,
      Math.min(
        70,
        Math.floor(
          Math.min((view.w - 20) / (COLS + GUTTER), (view.h - 20) / rows)
        )
      )
    );
    view.cell = cell;
    view.ox = Math.round((view.w - (COLS + GUTTER) * cell) / 2 + GUTTER * cell);
    view.oy = Math.round((view.h - rows * cell) / 2);
  }

  function drawRows() {
    const { cell, ox, oy } = view;
    const width = COLS * cell;
    g.stage.rows.forEach((row, r) => {
      const appear = calm ? 1 : easeOut(clamp01((g.stageT - r * 0.03) / 0.28));
      const y = oy + r * cell;
      const x = ox + (1 - appear) * 36 * (r % 2 ? 1 : -1);
      ctx.globalAlpha = appear;

      if (row.type === 'safe') {
        const isGoal = row.role === 'goal';
        ctx.fillStyle = isGoal
          ? `rgba(94,242,194,${0.2 + 0.08 * Math.sin(g.time * 5)})`
          : 'rgba(241,236,255,0.06)';
        roundRect(ctx, x, y + 2, width, cell - 4, cell * 0.2);
        ctx.fill();
        ctx.font = `800 ${Math.round(cell * 0.34)}px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (isGoal) {
          ctx.fillStyle = C.mint;
          for (let i = 0; i < 3; i++) {
            ctx.fillText(':w', x + width * (0.2 + i * 0.3), y + cell / 2 + 1);
          }
        } else if (row.role !== 'start') {
          ctx.fillStyle = 'rgba(241,236,255,0.16)';
          ctx.fillText('~ safe ~', x + width / 2, y + cell / 2 + 1);
        }
      } else if (row.type === 'wall') {
        drawWall(x, y, width, r);
      } else {
        if (row.express) {
          ctx.fillStyle = 'rgba(255,217,90,0.06)';
          ctx.fillRect(x, y, width, cell);
        }
        ctx.fillStyle = 'rgba(241,236,255,0.07)';
        const dash = cell * 0.5;
        const shift =
          ((g.stage.time * row.speed * row.dir * cell * 0.25) % (dash * 2)) -
          dash * 2;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, width, cell);
        ctx.clip();
        for (let dx = shift; dx < width + dash * 2; dx += dash * 2) {
          ctx.fillRect(x + dx, y + cell - 1.5, dash, 1.5);
        }
        ctx.restore();
      }
    });
    ctx.globalAlpha = 1;
  }

  function drawWall(x, y, width, r) {
    const { cell } = view;
    const rows = g.stage.rows;
    const top = rows[r - 1]?.type !== 'wall';
    const bottom = rows[r + 1]?.type !== 'wall';
    const y0 = y + (top ? 3 : 0);
    const h = cell - (top ? 3 : 0) - (bottom ? 3 : 0);
    ctx.save();
    roundRect(ctx, x, y0, width, h, top || bottom ? cell * 0.16 : 0);
    ctx.clip();
    ctx.fillStyle = C.rose;
    ctx.fillRect(x, y, width, cell);
    ctx.strokeStyle = 'rgba(23,19,46,0.28)';
    ctx.lineWidth = cell * 0.22;
    const gap = cell * 0.7;
    const slide = calm ? 0 : (g.time * cell * 0.5) % gap;
    for (let dx = -cell + slide; dx < width + cell; dx += gap) {
      ctx.beginPath();
      ctx.moveTo(x + dx, y + cell);
      ctx.lineTo(x + dx + cell, y);
      ctx.stroke();
    }
    ctx.restore();
    if (top && cell >= 22) {
      ctx.font = `800 ${Math.round(cell * 0.24)}px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = 'FIREWALL';
      const tw = ctx.measureText(label).width + cell * 0.5;
      ctx.fillStyle = C.ink;
      roundRect(
        ctx,
        x + width / 2 - tw / 2,
        y0 + h / 2 - cell * 0.22,
        tw,
        cell * 0.44,
        99
      );
      ctx.fill();
      ctx.fillStyle = C.rose;
      ctx.fillText(label, x + width / 2, y0 + h / 2 + 1);
    }
  }

  function drawGutter() {
    const { cell, ox, oy } = view;
    const rows = g.stage.rows.length;
    const size = Math.round(cell * 0.36);
    ctx.textBaseline = 'middle';
    for (let r = 0; r < rows; r++) {
      const y = oy + r * cell + cell / 2 + 1;
      const away = Math.abs(r - g.pos.row);
      if (away === 0) {
        ctx.font = `800 ${size}px ${MONO}`;
        ctx.fillStyle = C.tangerine;
        ctx.textAlign = g.stage.relnum ? 'left' : 'right';
        const x = g.stage.relnum
          ? ox - GUTTER * cell + cell * 0.35
          : ox - cell * 0.6;
        ctx.fillText(String(r + 1), x, y);
        continue;
      }
      const hot = g.stage.relnum && g.pendingCount === away;
      ctx.font = `${hot ? 800 : 400} ${hot ? Math.round(size * 1.25) : size}px ${MONO}`;
      ctx.fillStyle = hot ? C.butter : C.muted;
      ctx.textAlign = 'right';
      ctx.fillText(String(g.stage.relnum ? away : r + 1), ox - cell * 0.6, y);
    }
  }

  function drawBits() {
    const { cell, ox, oy } = view;
    for (const bit of g.stage.bits) {
      if (bit.taken) {
        continue;
      }
      const cx = ox + (bit.col + 0.5) * cell;
      const cy =
        oy +
        (bit.row + 0.5) * cell +
        Math.sin(g.time * 4 + bit.col) * cell * 0.05;
      const spin = calm ? 1 : Math.cos(g.time * 3.5 + bit.col);
      const r = cell * 0.2;
      ctx.fillStyle = C.butter;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * spin, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r * spin, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillRect(cx - 1, cy - r * 0.5, 2, r);
    }
  }

  function drawCars() {
    const { cell, ox, oy } = view;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, COLS * cell, g.stage.rows.length * cell);
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    g.stage.rows.forEach((row, r) => {
      if (row.type !== 'road') {
        return;
      }
      const appear = calm ? 1 : clamp01((g.stageT - r * 0.03) / 0.28);
      ctx.globalAlpha = appear;
      const y = oy + r * cell;
      ctx.font = `800 ${Math.round(cell * 0.33)}px ${MONO}`;
      for (const car of row.cars) {
        for (const cx of carOffsets(car)) {
          if (cx >= COLS || cx + car.len <= 0) {
            continue;
          }
          const x = ox + cx * cell + cell * 0.07;
          const w = car.len * cell - cell * 0.14;
          const h = cell * 0.72;
          const top = y + (cell - h) / 2;
          const tint = CAR_TINTS[car.tint];

          // speed streaks trailing behind the token
          ctx.strokeStyle = tint;
          ctx.globalAlpha = appear * 0.3;
          ctx.lineWidth = Math.max(1.5, cell * 0.05);
          ctx.lineCap = 'round';
          const tail = row.dir > 0 ? x - cell * 0.12 : x + w + cell * 0.12;
          const reach = cell * (0.2 + row.speed * 0.09) * -row.dir;
          for (const frac of [0.3, 0.7]) {
            ctx.beginPath();
            ctx.moveTo(tail, top + h * frac);
            ctx.lineTo(tail + reach, top + h * frac);
            ctx.stroke();
          }
          ctx.globalAlpha = appear;

          ctx.fillStyle = tint;
          roundRect(ctx, x, top, w, h, h * 0.36);
          ctx.fill();
          ctx.fillStyle = 'rgba(23,19,46,0.14)';
          roundRect(ctx, x, top + h * 0.62, w, h * 0.38, h * 0.36);
          ctx.fill();
          ctx.fillStyle = C.ink;
          ctx.fillText(car.label, x + w / 2, top + h / 2 + 1);
        }
      }
    });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /** While a count is pending, outline where each direction would land. */
  function drawCountPreview() {
    if (!g.pendingCount || g.phase !== 'playing') {
      return;
    }
    const { cell, ox, oy } = view;
    const pulse = 0.6 + 0.4 * Math.sin(g.time * 12);
    ctx.font = `800 ${Math.round(cell * 0.28)}px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const key of ['h', 'j', 'k', 'l']) {
      const res = resolveMove(g.stage, g.pos, key, g.pendingCount);
      // skip moves that are blocked or would be cut short by the file's edge
      if (res.blocked || res.distance !== g.pendingCount) {
        continue;
      }
      const x = ox + res.col * cell;
      const y = oy + res.row * cell;
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = C.butter;
      ctx.lineWidth = 2;
      ctx.setLineDash([cell * 0.16, cell * 0.12]);
      roundRect(
        ctx,
        x + cell * 0.12,
        y + cell * 0.12,
        cell * 0.76,
        cell * 0.76,
        cell * 0.2
      );
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = C.butter;
      ctx.fillText(`${g.pendingCount}${key}`, x + cell / 2, y + cell / 2 + 1);
    }
    ctx.globalAlpha = 1;
  }

  function drawPlayer() {
    const { cell, ox, oy } = view;
    const size = cell * 0.76;

    for (const ghost of g.ghosts) {
      ctx.globalAlpha = (ghost.life / ghost.max) * 0.45;
      ctx.fillStyle = C.tangerine;
      roundRect(
        ctx,
        ox + ghost.col * cell + (cell - size) / 2,
        oy + ghost.row * cell + (cell - size) / 2,
        size,
        size,
        size * 0.24
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (g.phase === 'dying' || g.phase === 'over') {
      return;
    }
    if (g.invuln > 0 && Math.floor(g.time * 14) % 2 === 0) {
      return;
    }

    const t = easeOut(g.hopT);
    const col = g.from.col + (g.pos.col - g.from.col) * t;
    const row = g.from.row + (g.pos.row - g.from.row) * t;
    const air = Math.sin(Math.PI * g.hopT);
    const lift = g.hopDist >= 2 ? 0.34 : 0.12;
    const horizontal = g.from.row === g.pos.row;
    const stretch = calm ? 0 : air * 0.24;
    const scale = 1 + air * lift;
    const sx = scale * (horizontal ? 1 + stretch : 1 - stretch * 0.6);
    const sy = scale * (horizontal ? 1 - stretch * 0.6 : 1 + stretch);
    const cx = ox + (col + 0.5) * cell;
    const cy = oy + (row + 0.5) * cell;

    ctx.save();
    ctx.translate(cx, cy);

    // shadow drops away as the cursor lifts off
    ctx.fillStyle = `rgba(0,0,0,${0.28 - air * 0.12})`;
    roundRect(
      ctx,
      -size / 2 + 2,
      -size / 2 + 5 + air * cell * 0.2,
      size,
      size,
      size * 0.24
    );
    ctx.fill();

    ctx.scale(sx, sy);
    ctx.fillStyle = 'rgba(255,138,61,0.2)';
    roundRect(
      ctx,
      -size / 2 - 4,
      -size / 2 - 4,
      size + 8,
      size + 8,
      size * 0.3
    );
    ctx.fill();
    ctx.fillStyle = C.tangerine;
    roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.24);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, -size / 2, -size / 2, size, size * 0.4, size * 0.24);
    ctx.fill();

    // eyes: they look where you last moved, widen for a pending count
    const blink = g.time % 3.6 < 0.12 ? 0.15 : 1;
    const wide = g.pendingCount ? 1.25 : 1;
    for (const side of [-1, 1]) {
      const ex = side * size * 0.19 + g.facing.x * size * 0.06;
      const ey = -size * 0.04 + g.facing.y * size * 0.08;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.ellipse(
        ex,
        ey,
        size * 0.12 * wide,
        size * 0.15 * wide * blink,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      if (blink === 1) {
        ctx.fillStyle = C.ink;
        ctx.beginPath();
        ctx.arc(
          ex + g.facing.x * size * 0.05,
          ey + g.facing.y * size * 0.06,
          size * 0.065,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawEffects() {
    const { cell, ox, oy } = view;
    for (const p of g.particles) {
      const a = clamp01(p.life / p.max);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      const s = p.size * cell * (0.5 + a * 0.5);
      ctx.save();
      ctx.translate(ox + p.x * cell, oy + p.y * cell);
      ctx.rotate(p.spin * p.life);
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(Math.max(12, cell * 0.36))}px ${MONO}`;
    for (const f of g.floats) {
      ctx.globalAlpha = clamp01(f.life / (f.max * 0.5));
      ctx.lineWidth = 4;
      ctx.strokeStyle = C.ink;
      const x = Math.max(60, Math.min(view.w - 60, ox + f.x * cell));
      ctx.strokeText(f.text, x, oy + f.y * cell);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, x, oy + f.y * cell);
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    ctx.clearRect(0, 0, view.w, view.h);
    layout();
    ctx.save();
    if (g.shake > 0 && !calm) {
      const amp = g.shake * view.cell * 0.5;
      ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    }
    drawRows();
    drawGutter();
    drawBits();
    drawCars();
    drawCountPreview();
    drawPlayer();
    drawEffects();
    ctx.restore();

    if (g.paused || g.help) {
      ctx.fillStyle = 'rgba(23,19,46,0.55)';
      ctx.fillRect(0, 0, view.w, view.h);
    }
  }

  function frame(now) {
    raf = window.requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - lastFrame) / 1000 || 0);
    lastFrame = now;
    if (!g.paused && !g.help) {
      update(dt);
    }
    draw();
  }

  // ---- wiring ------------------------------------------------------------

  const observer = new window.ResizeObserver(resize);
  observer.observe(board);
  el.caps.addEventListener('click', (e) => {
    const key = e.target.closest('button')?.dataset.key;
    if (key) {
      api.typeKeys([key]);
    }
  });

  resize();
  startGame();
  raf = window.requestAnimationFrame(frame);

  return {
    onEvent(ev) {
      if (g.help) {
        g.help = false;
        el.overlay.innerHTML = '';
        return;
      }
      if (ev.type === 'arrow') {
        el.caps.classList.remove('is-nope');
        void el.caps.offsetWidth;
        el.caps.classList.add('is-nope');
        return;
      }
      if (g.phase === 'over') {
        if (ev.type === 'enter') {
          startGame();
        }
        return;
      }
      if (g.phase === 'clear') {
        if ((ev.type === 'motion' || ev.type === 'enter') && g.phaseT > 0.7) {
          nextStage();
        }
        return;
      }
      if (g.phase !== 'playing') {
        return;
      }
      switch (ev.type) {
        case 'count':
          g.pendingCount = parseInt(ev.text, 10);
          break;
        case 'motion':
          tryMove(ev);
          break;
        case 'unknown':
          g.pendingCount = 0;
          audio.nope();
          if (ev.key.length === 1 && ev.key !== ' ') {
            ui.message(
              `${ev.key} isn't used in this game. Stick to h j k l.`,
              'info'
            );
          }
          break;
        default:
          g.pendingCount = 0;
      }
    },

    onCommand(cmd) {
      switch (cmd.name) {
        case 'q':
        case 'wq':
          if (g.score > g.best) {
            saveBest(g.score);
          }
          api.exit();
          return true;
        case 'help':
          showHelp();
          return true;
        case 'restart':
        case 'new':
          el.overlay.innerHTML = '';
          startGame();
          return true;
        case 'w':
          ui.message('Nothing to write yet. Reach the :w line first.', 'info');
          return true;
        case 'set': {
          const on = ['rnu', 'relativenumber'].includes(cmd.args);
          const off = ['nornu', 'norelativenumber'].includes(cmd.args);
          if (!on && !off) {
            return false;
          }
          g.stage.relnum = on;
          el.caps.classList.toggle('has-counts', on);
          audio.reveal();
          return true;
        }
        default:
          return false;
      }
    },

    setPaused(paused) {
      g.paused = paused;
      lastFrame = window.performance.now();
    },

    destroy() {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
      audio.stopMusic();
    },
  };
}
