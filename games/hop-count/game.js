/**
 * Hop Count: the screen. Rendering, sound and input on top of `model.js`.
 *
 * Teaches: h j k l, then counts (`3k`) with relative line numbers.
 *
 * Every stage opens as a vim split: a briefing window on top and an empty
 * buffer below. `:new` opens the stage in that buffer and starts the clock.
 * `:h` opens help in the top window, and `:q` closes it, as in vim.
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
  takeSpring,
  parKeys,
  saveAt,
  onPad,
  respawnPoint,
  KEY_UNLOCKS,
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
const RULER = 0.8; // height of the column ruler under the board, in cells
const START_LIVES = 3;
const MAX_LIVES = 5;
const TIME_BONUS = 100; // a small bonus: some stages reward patience
const BONUS_SECONDS = 45; // how long the time bonus takes to run out
const BONUS_GRACE = 15; // seconds (plus one a par key) before it starts to
const FLAWLESS = 100; // for clearing the stage without being hit
const STEP_TIME = 0.08;
const LEAP_TIME = 0.17;
const BEST_KEY = 'vma.hop-count.best';
const STAGES_KEY = 'vma.hop-count.stages';
const LINE_POINTS = 20; // for each new line landed on; leapt lines earn none
const COIN_POINTS = 100;
const ALL_COINS = 300;
const KEY_BONUS = 300; // at par, less 20 for every key over it
const TALLY_STEP = 0.38; // seconds between tally rows
const TALLY_HOLD = 60; // seconds the finished tally waits before moving on

/** What each key does and which finger of the right hand presses it. */
const KEY_INFO = {
  h: ['left', 'index finger, reaching left'],
  j: ['down', 'index finger, at rest'],
  k: ['up', 'middle finger'],
  l: ['right', 'ring finger'],
  0: ['start of the line', ''],
  $: ['end of the line', ''],
};

const kbd = (s) => `<kbd>${s}</kbd>`;
const keys = (...list) => list.map(kbd).join('');
/** A command with the Enter that runs it: `:q` `Enter`. */
const cmd = (name) => `${kbd(':' + name)} ${kbd('Enter')}`;
/** A short command spelled key by key, for people new to it. */
const spell = (name) =>
  `${kbd(':')}${[...name].map(kbd).join('')}${kbd('Enter')}`;

const LATE_TIPS = [
  () =>
    `A leap needs a spring. One waits on the line before each firewall, and it carries exactly far enough.`,
  () =>
    `Coins are worth far more than speed. Take every road one line at a time.`,
  () => `Typed the wrong number? ${kbd('Esc')} clears it.`,
  (d) =>
    `Don't count lines yourself. The gutter already did: read it, type it, press ${kbd(d)}.`,
  () =>
    `Every safe line is a save gate. It opens on ${cmd('w')}, and a hit then costs you less ground.`,
  () =>
    `Need a breather? ${cmd('help')} pauses. Finished? ${cmd('wq')} saves and quits.`,
  () =>
    `${kbd('0')} jumps to the start of the line and ${kbd('$')} to the end.`,
];

/**
 * The coach line. It depends on where the player is standing, so stage 1 can
 * walk a beginner through moving, saving and leaping one step at a time.
 */
function tipFor(stage, pos, commandMode) {
  const d = stage.dirKey;
  if (commandMode) {
    return `Command mode: keys are text now, and the traffic waits. ${kbd('Enter')} runs what you typed, ${kbd('Esc')} backs out.`;
  }
  if (pos.row === stage.goalRow) {
    return onPad(stage, pos)
      ? `Last line. Save to finish the stage: ${spell('w')}`
      : `Almost. Get onto the ${kbd(':w')} pad, then save to finish.`;
  }
  const here = stage.rows[pos.row];
  if (here.gate && !here.saved) {
    return stage.n === 1
      ? `A save gate. Hold ${kbd('Shift')} and tap ${kbd(';')} with your pinky to type ${kbd(':')} then press ${kbd('w')} and ${kbd('Enter')}.`
      : `A save gate. Nothing gets past it until you save: ${spell('w')}`;
  }
  if (stage.n === 1) {
    if (stage.rows[pos.row + 1]?.type === 'wall') {
      return `Saved, and you picked up a spring. It powers one leap over the firewall: type ${kbd('2')} then ${kbd('j')}.`;
    }
    if (here.gate) {
      return `Saved. A hit now sends you back here, not to the top. Carry on with ${kbd('j')}.`;
    }
    if (pos.row === 0) {
      return `You are in Normal mode: keys are moves. Rest your right index finger on ${kbd('j')} and press it to step down.`;
    }
    return `Only ${kbd('j')} works here, so it's all timing. Wait for a gap, then go. Each coin is worth 100.`;
  }
  switch (stage.n) {
    case 2:
      return `Follow the coins from top right to the pad bottom left. Your index finger reaches from ${kbd('j')} to ${kbd('h')} and comes straight back.`;
    case 3:
      return `Now the way back along the coins, with two new fingers: middle on ${kbd('k')} to go up, ring on ${kbd('l')} to go right. ${kbd('h')} and ${kbd('j')} still work.`;
    case 4:
      return `All four keys, one finger each: ${kbd('h')}${kbd('j')}${kbd('k')}${kbd('l')}. There is a coin on every road, so cross them one line at a time.`;
    case 5:
      return `Step on the spring before the firewall. The gutter now counts lines away from you: read the number on the line you want, type it, then ${kbd(d)}.`;
    case 6:
      return `Thicker firewalls, each with its own spring. Every safe line is a save gate: ${cmd('w')} there and a hit costs you less ground.`;
    case 7:
      return `A firewall standing upright. Sideways counts need no spring: try ${kbd('3')}${kbd('h')} or ${kbd('3')}${kbd('l')}.`;
    default:
      return LATE_TIPS[(stage.n - 8) % LATE_TIPS.length](d);
  }
}

/** A big prompt for the middle of the board, or null. */
function promptFor(stage, pos) {
  const save = [':', 'w', 'Enter'];
  if (pos.row === stage.goalRow) {
    return stage.n <= 3 && onPad(stage, pos)
      ? { keys: save, label: 'save to finish the stage' }
      : null;
  }
  const row = stage.rows[pos.row];
  if (row.gate && !row.saved && stage.n <= 3) {
    return { keys: save, label: 'save your progress to open the gate' };
  }
  if (stage.n !== 1) {
    return null;
  }
  if (stage.rows[pos.row + 1]?.type === 'wall') {
    return { keys: ['2', 'j'], label: 'spring loaded: leap over the firewall' };
  }
  return null;
}

/** Each stage's last and best score: `{ [n]: { last, best } }`. */
function loadStageScores() {
  try {
    const scores = JSON.parse(window.localStorage.getItem(STAGES_KEY));
    return scores && typeof scores === 'object' ? scores : {};
  } catch {
    return {};
  }
}

function saveStageScores(scores) {
  try {
    window.localStorage.setItem(STAGES_KEY, JSON.stringify(scores));
  } catch {
    // storage can be unavailable; the game works without it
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
        <div class="hc-stat"><small>coins</small><b data-el="coins">0/0</b></div>
        <div class="hc-lives" data-el="lives" aria-label="lives"></div>
        <div class="hc-bonus" title="time bonus"><i data-el="bonus"></i></div>
        <div class="hc-stat hc-score"><small>score</small><b data-el="score">0</b></div>
      </header>
      <div class="hc-board">
        <canvas></canvas>
        <div class="hc-top" data-el="top" data-mode="closed">
          <div class="hc-top-body" data-el="topBody"></div>
          <div class="hc-winbar">
            <b data-el="topName">briefing.txt</b>
            <span data-el="topFlags"></span>
          </div>
        </div>
        <div class="hc-prompt" data-el="prompt" hidden></div>
        <div class="hc-overlay" data-el="overlay"></div>
      </div>
      <footer class="hc-coach">
        <p class="hc-tip" data-el="tip"></p>
        <div class="hc-caps" data-el="caps">
          <button type="button" class="is-count" data-key="2">2</button>
          <button type="button" class="is-count" data-key="3">3</button>
          <button type="button" class="is-count" data-key="4">4</button>
          <button type="button" data-key="h" data-arrow="←"><b>h</b><small>reach</small></button>
          <button type="button" data-key="j" data-arrow="↓"><b>j</b><small>index</small></button>
          <button type="button" data-key="k" data-arrow="↑"><b>k</b><small>middle</small></button>
          <button type="button" data-key="l" data-arrow="→"><b>l</b><small>ring</small></button>
          <button type="button" data-key=":" data-arrow=":"><b>;</b><small>pinky</small></button>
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
    phase: 'ready', // ready | playing | dying | clear | over
    phaseT: 0,
    paused: false,
    commandMode: false,
    help: false,
    seenHelp: false, // stage 1 asks for :h before it offers :new
    lastResult: null, // the stage just cleared, for the next briefing
    promptKey: '',
    dirty: false, // moved since the last save
    tipHtml: '',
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
    stageScores: loadStageScores(),
    progress: 0,
    lines: new Set(), // lines landed on this stage
    shownScore: 0, // the HUD counts up towards the score
    tally: null,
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
    el.stage.textContent = String(g.stage.n).padStart(2, '0');
    const shown = Math.max(START_LIVES, g.lives);
    el.lives.innerHTML =
      g.stage.n === 1
        ? '<span>free tries</span>'
        : Array.from(
            { length: shown },
            (_, i) => `<i class="${i < g.lives ? '' : 'is-lost'}"></i>`
          ).join('');
    if (popScore) {
      el.score.classList.remove('is-pop');
      void el.score.offsetWidth;
      el.score.classList.add('is-pop');
    }
    const bits = g.stage.bits;
    el.coins.textContent = `${bits.filter((b) => b.taken).length}/${bits.length}`;
    ui.setRight(`${g.pos.row + 1}:${g.pos.col + 1}`);
  }

  function setTip(html) {
    g.tipHtml = html;
    el.tip.innerHTML = html;
    el.tip.classList.remove('is-new');
    void el.tip.offsetWidth;
    el.tip.classList.add('is-new');
  }

  /** Re-read the coach line for where the player now stands. */
  function refreshTip() {
    const waiting = g.phase === 'ready' || g.help;
    // Stage 1 turns the coach line into a callout for the command line.
    el.tip.classList.toggle('is-callout', waiting && g.stage.n === 1);
    let html;
    if (!waiting) {
      html = tipFor(g.stage, g.pos, g.commandMode);
    } else if (g.stage.n === 1) {
      html = g.commandMode
        ? `There it is. Your command is appearing on the line just below. ${kbd('Enter')} runs it, ${kbd('Esc')} backs out.`
        : `Watch the very bottom line. Whatever you type after ${kbd(':')} shows up down there, and vim answers there too.`;
    } else if (g.help) {
      html = `Help is its own window. Close it with ${spell('q')}`;
    } else {
      html = `The buffer is empty. ${spell('new')} opens the stage in it and starts the clock.`;
    }
    if (html !== g.tipHtml) {
      setTip(html);
    }
    refreshPrompt();
  }

  /** The big prompt sits in the half of the board the player is not in. */
  function refreshPrompt() {
    let p = g.phase === 'playing' && !g.help ? promptFor(g.stage, g.pos) : null;
    if (g.phase === 'playing' && !g.help && g.missHint) {
      // Ahead of the save prompt: saving here would make the miss permanent.
      p = { keys: ['u'], label: 'missed a coin: undo back to your last save' };
    }
    const key = p ? p.keys.join('') + p.label : '';
    el.prompt.classList.toggle('is-low', g.pos.row < g.stage.rows.length / 2);
    if (key === g.promptKey) {
      return;
    }
    g.promptKey = key;
    el.prompt.hidden = !p;
    if (p) {
      el.prompt.innerHTML = `<div class="hc-big">${keys(...p.keys)}</div><p>${p.label}</p>`;
    }
  }

  function showCard(html) {
    el.overlay.innerHTML = `<div class="hc-card">${html}</div>`;
  }

  /** The top window before a stage opens: what is coming, and how to start. */
  function showBriefing() {
    const stage = g.stage;
    const r = g.lastResult;
    const helpFirst = stage.n === 1 && !g.seenHelp;
    const result = r
      ? `<p class="hc-brief-result"><b>"${r.file}" written</b>
           <span>stage score ${r.total.toLocaleString('en-US')}</span>
           ${r.extraLife ? '<span>extra life</span>' : ''}</p>`
      : '';
    const go = helpFirst
      ? `<div class="hc-big">${keys(':', 'h', 'Enter')}</div>
         <p>New here? Open the help first. Type it one key at a time.</p>`
      : `<div class="hc-big">${keys(':', 'n', 'e', 'w', 'Enter')}</div>
         <p>opens the stage in the empty buffer below and starts the clock</p>
         ${stage.n === 1 ? '' : `<p class="hc-brief-more">${spell('h')} opens help for this stage</p>`}`;
    el.topName.textContent = 'briefing.txt';
    el.topFlags.textContent = `stage ${stage.n}`;
    el.topBody.innerHTML = `
      <div class="hc-brief">
        ${result}
        <div class="hc-brief-head">
          <b>${String(stage.n).padStart(2, '0')}</b>
          <div>
            <h2>${stage.name}</h2>
            <p>keys in this stage ${keys(...stage.keys)} ${kbd(':')}</p>
          </div>
        </div>
        ${go}
      </div>`;
    el.top.dataset.mode = 'briefing';
  }

  /** `:h`. Help opens in the top window and pauses the game. */
  function showHelp() {
    const stage = g.stage;
    const d = stage.dirKey;
    const moves = stage.keys
      .map((key) => {
        const [what, finger] = KEY_INFO[key];
        return `<tr><td>${kbd(key)}</td><td>${what}${finger ? ` <small>${finger}</small>` : ''}</td></tr>`;
      })
      .join('');
    const home = ['h', 'j', 'k', 'l', ';']
      .map((key) => {
        const finger = { h: 'reach', j: 'index', k: 'middle', l: 'ring' }[key];
        const off = key !== ';' && !stage.keys.includes(key);
        return `<span class="${off ? 'is-off' : ''}${key === 'j' ? ' is-home' : ''}"><b>${key}</b><small>${finger || 'pinky'}</small></span>`;
      })
      .join('');
    g.help = true;
    el.topName.textContent = 'help.txt';
    el.topFlags.textContent = '[Help][RO]';
    el.topBody.innerHTML = `
      <div class="hc-help">
        <header>
          <h2>Stage ${stage.n} help</h2>
          <div class="hc-help-close">
            <span>Close this window</span>
            <div class="hc-big">${keys(':', 'q', 'Enter')}</div>
          </div>
        </header>
        <div class="hc-help-cols">
          <section>
            <h3>Your right hand</h3>
            <div class="hc-home">${home}</div>
            <p>Rest your index finger on ${kbd('j')}, the key with the little
              bump. Middle finger on ${kbd('k')}, ring on ${kbd('l')}, pinky on
              ${kbd(';')}. The index finger reaches left for ${kbd('h')} and
              comes straight back.</p>
            <h3>Moves in this stage</h3>
            <table>
              ${moves}
              <tr><td>${keys('2', d)}</td><td>leap 2 lines in one move <small>needs a spring: step on the yellow arrows first</small></td></tr>
              <tr><td>score</td><td>${LINE_POINTS} a line you land on, ${COIN_POINTS} a coin <small>plus bonuses for speed and for using few keys</small></td></tr>
              <tr><td>${kbd('Esc')}</td><td>forget a half-typed count or command</td></tr>
              <tr><td>${kbd('u')}</td><td>undo: go back to your last save</td></tr>
            </table>
          </section>
          <section>
            <h3>Commands</h3>
            <p>${kbd(':')} is ${kbd('Shift')} + ${kbd(';')}, under your pinky.
              Type the command, then ${kbd('Enter')} to run it.</p>
            <table>
              <tr><td>${cmd('new')}</td><td>open the stage, start the clock</td></tr>
              <tr><td>${cmd('w')}</td><td>save <small>every safe line is a gate that opens when you save</small></td></tr>
              <tr><td>${cmd('q')}</td><td>close a window, or quit if saved</td></tr>
              <tr><td>${cmd('wq')}</td><td>save your score and quit</td></tr>
              <tr><td>${cmd('q!')}</td><td>quit and throw the score away</td></tr>
              <tr><td>${cmd('e!')}</td><td>reload this stage and play it again</td></tr>
              <tr><td>${cmd('set noeb')}</td><td>sound off <small>${kbd(':set eb')} turns it back on</small></td></tr>
            </table>
          </section>
        </div>
      </div>`;
    el.top.dataset.mode = 'help';
    audio.reveal();
    ui.message('help.txt [Help][RO]', 'info');
    refreshTip();
  }

  /** `:q` in the help window closes only that window. */
  function closeHelp() {
    g.help = false;
    g.seenHelp = true;
    if (g.phase === 'ready') {
      showBriefing();
    } else {
      el.top.dataset.mode = 'closed';
    }
    audio.cmdRun();
    ui.message('');
    refreshTip();
  }

  /** `:new`. The stage appears in the empty buffer and the clock starts. */
  function openStage() {
    const n = g.stage.n;
    g.help = false;
    g.phase = 'playing';
    g.phaseT = 0;
    g.stageT = 0;
    g.stage.time = 0;
    g.lastResult = null;
    el.top.dataset.mode = 'closed';
    ui.setFile(g.stage.file);
    audio.launch();
    if (n === 5) {
      ui.message(':set relativenumber', 'info');
    } else {
      ui.message(`"${g.stage.file}" opened. The clock is running.`, 'info');
    }
    audio.startMusic({
      tempo: Math.min(152, 100 + n * 4),
      intensity: n >= 6 ? 3 : n >= 3 ? 2 : 1,
    });
    grabSpring();
    snapshot();
    refreshTip();
    updateHud();
  }

  function addScore(points) {
    g.score += points;
    updateHud(true);
  }

  // ---- stage flow --------------------------------------------------------

  function startGame() {
    g.score = 0;
    g.shownScore = 0;
    el.score.textContent = '0';
    g.lives = START_LIVES;
    g.lastResult = null;
    // `?stage=6` on the standalone page drops a level designer into a stage.
    const first = Math.max(1, Math.floor(Number(params.stage)) || 1);
    loadStage(first, { fromBottom: first % 2 === 1 });
  }

  function loadStage(n, from) {
    const stage = buildStage(n, from);
    g.stageStart = { score: g.score, lives: g.lives, from }; // for `:e!`
    g.stage = stage;
    g.stageT = 0;
    g.pos = { row: stage.startRow, col: stage.startCol };
    g.from = { ...g.pos };
    g.hopT = 1;
    g.facing = { x: 0, y: stage.dirKey === 'k' ? -1 : 1 };
    g.progress = 0;
    g.lines = new Set([stage.startRow]);
    g.tally = null;
    g.par = parKeys(stage);
    g.missed = 0;
    g.missHint = false;
    g.keys = 0;
    g.leaps = 0;
    g.stageDeaths = 0;
    g.bitStreak = 0;
    g.pendingCount = 0;
    g.invuln = 0;
    g.dirty = false;
    g.help = false;
    g.seenHelp = n !== 1; // every visit to stage 1 starts with :h
    g.phase = 'ready';
    g.phaseT = 0;
    g.ghosts.length = 0;
    g.particles.length = 0;
    g.floats.length = 0;

    el.overlay.innerHTML = '';
    for (const key of ['h', 'j', 'k', 'l']) {
      el.caps
        .querySelector(`[data-key="${key}"]`)
        .classList.toggle('is-locked', !stage.keys.includes(key));
    }
    showBriefing();
    refreshTip();
    ui.setFile('[No Name]');
    ui.message('');
    // a quiet pulse while the player reads; the full track starts on :new
    audio.startMusic({ tempo: 92, intensity: 0 });
    updateHud();
  }

  /** `:w`. Saves a checkpoint on a safe line, or finishes the stage. */
  function save() {
    if (g.phase !== 'playing') {
      ui.message('Nothing to save right now.', 'info');
      return;
    }
    if (g.hopT < 1) {
      g.hopT = 1;
      onLand();
    }
    const result = saveAt(g.stage, g.pos);
    if (result === 'road') {
      audio.error();
      ui.message("Can't save in traffic. Reach a safe line first.", 'error');
    } else if (result === 'offpad') {
      audio.error();
      ui.message('Stand on the :w pad to finish the stage.', 'error');
    } else if (result === 'goal') {
      g.dirty = false;
      stageClear();
    } else {
      g.dirty = false;
      audio.save();
      burst(g.pos.row, g.pos.col, C.mint, 14, 0.8);
      float(g.pos.row, g.pos.col, 'saved', C.mint);
      snapshot();
      ui.message(`"${g.stage.file}" written at line ${g.pos.row + 1}`, 'info');
    }
    refreshTip();
  }

  /** Share of the time bonus still on offer: full for a while, then draining. */
  function timeLeft(stage, par) {
    const late = stage.time - (BONUS_GRACE + par);
    return clamp01(1 - Math.max(0, late) / BONUS_SECONDS);
  }

  function stageClear() {
    const stage = g.stage;
    g.phase = 'clear';
    g.phaseT = 0;
    const par = parKeys(stage);
    const timeBonus = Math.round((timeLeft(stage, par) * TIME_BONUS) / 10) * 10;
    const keyBonus = Math.max(0, KEY_BONUS - Math.max(0, g.keys - par) * 20);
    const flawless = g.stageDeaths === 0 ? FLAWLESS : 0;
    const lines = g.lines.size - 1; // the start line is free
    const coins = stage.bits.filter((b) => b.taken).length;
    const allCoins = coins === stage.bits.length ? ALL_COINS : 0;
    addScore(timeBonus + keyBonus + flawless);
    audio.clear();
    burst(g.pos.row, g.pos.col, C.mint, 28, 1.3);

    let extraLife = false;
    if (stage.n % 4 === 0 && g.lives < MAX_LIVES) {
      g.lives++;
      extraLife = true;
      updateHud();
    }
    const rows = [
      ['lines', `${lines} × ${LINE_POINTS}`, lines * LINE_POINTS],
      [
        'coins',
        `${coins}/${stage.bits.length}${allCoins ? ' · all' : ''}`,
        coins * COIN_POINTS + allCoins,
      ],
      ['time', `${stage.time.toFixed(1)}s`, timeBonus],
      ['keys', `${g.keys} · par ${par}`, keyBonus],
      ['no hits', flawless ? 'clean run' : `${g.stageDeaths} hit`, flawless],
    ];
    const total = rows.reduce((sum, row) => sum + row[2], 0);
    g.lastResult = { file: stage.file, total, extraLife };

    // The most this stage can pay: every line landed on, every coin, the
    // full time bonus, keys at par and no hits.
    const landable = stage.rows.filter((row) => row.type !== 'wall').length - 1;
    const max =
      landable * LINE_POINTS +
      stage.bits.length * COIN_POINTS +
      ALL_COINS +
      TIME_BONUS +
      KEY_BONUS +
      FLAWLESS;
    const perfect = total >= max;

    // How this run compares with the last time this stage was finished.
    const fmt = (v) => v.toLocaleString('en-US');
    const before = g.stageScores[stage.n];
    const hasBefore = Number.isFinite(before?.last);
    let verdict = perfect ? '<span class="is-perfect">★ perfect</span>' : '';
    let prevRow = '';
    if (hasBefore) {
      const gap = total - before.last;
      verdict +=
        gap > 0
          ? `<span class="is-up">▲ ${fmt(gap)} better</span>`
          : gap < 0
            ? `<span class="is-down">▼ ${fmt(-gap)} lower</span>`
            : '<span>same as last time</span>';
      const best =
        total > before.best ? 'a new best' : `best ${fmt(before.best)}`;
      prevRow = `<tr class="is-prev"><td>last time</td><td>${best}</td><td>${fmt(before.last)}</td></tr>`;
    }
    g.stageScores[stage.n] = {
      last: total,
      best: Math.max(total, hasBefore ? before.best : 0),
    };
    saveStageScores(g.stageScores);
    g.tally = {
      shown: 0,
      totalRow: rows.length,
      count: rows.length + (hasBefore ? 3 : 2),
      total,
      value: 0,
    };
    showCard(`
      <h2>Saved.</h2>
      <p class="is-written">"${stage.file}" written</p>
      <table class="hc-tally">
        ${rows
          .map(
            ([label, detail, points]) =>
              `<tr><td>${label}</td><td>${detail}</td><td>+${points}</td></tr>`
          )
          .join('')}
        <tr class="is-total"><td>stage</td><td>${verdict}${extraLife ? ' <span>extra life</span>' : ''}</td><td data-el="tallyTotal">0</td></tr>
        ${prevRow}
        <tr class="is-prev${perfect ? ' is-maxed' : ''}"><td>maximum</td><td>${perfect ? 'you got every point' : `${fmt(max - total)} still out there`}</td><td>${fmt(max)}</td></tr>
      </table>
      <p class="is-foot">${kbd('Enter')} next stage &nbsp; ${cmd('e!')} replay this one</p>`);
    ui.message(`"${stage.file}" written`, 'info');
    refreshPrompt();
  }

  /** Reveal the tally a row at a time, then count the total up. */
  function stepTally() {
    const t = g.tally;
    const rows = el.overlay.querySelectorAll('.hc-tally tr');
    const due = Math.min(t.count, Math.floor(g.phaseT / TALLY_STEP));
    while (t.shown < due) {
      rows[t.shown]?.classList.add('is-on');
      if (t.shown === t.totalRow && g.lastResult.extraLife) {
        audio.extraLife();
      } else {
        audio.countTick(t.shown + 1);
      }
      t.shown++;
    }
    if (t.shown > t.totalRow && t.value !== t.total) {
      const gap = t.total - t.value;
      t.value = calm ? t.total : t.value + Math.ceil(gap * 0.2);
      el.overlay.querySelector('[data-el="tallyTotal"]').textContent =
        t.value.toLocaleString('en-US');
    }
    if (g.phaseT > t.count * TALLY_STEP + TALLY_HOLD) {
      nextStage();
    }
  }

  /** Remember the run as it stands, for `u` to come back to. */
  function snapshot() {
    g.saved = {
      pos: { ...g.pos },
      score: g.score,
      taken: g.stage.bits.map((bit) => bit.taken),
      lines: [...g.lines],
      charge: g.stage.charge,
      keys: g.keys,
      progress: g.progress,
    };
  }

  /**
   * `u`. Undo everything since the last save: you are back on that line, and
   * the coins, score and keys since then are as they were. Lives lost stay
   * lost, and the clock keeps running.
   */
  function undo() {
    if (!g.dirty) {
      audio.nope();
      ui.message('Already at oldest change', 'info');
      return;
    }
    const was = g.saved;
    g.pos = { ...was.pos };
    g.from = { ...was.pos };
    g.hopT = 1;
    g.score = was.score;
    g.stage.bits.forEach((bit, i) => {
      bit.taken = was.taken[i];
    });
    g.lines = new Set(was.lines);
    g.stage.charge = was.charge;
    g.keys = was.keys;
    g.progress = was.progress;
    g.pendingCount = 0;
    g.dirty = false;
    g.ghosts.length = 0;
    g.missed = missedCoins();
    g.missHint = false;
    audio.reveal();
    burst(g.pos.row, g.pos.col, C.mint, 12, 0.8);
    ui.message(
      g.stage.checkpoint
        ? `Undone. Back to your last save, line ${g.pos.row + 1}.`
        : 'Undone. Nothing saved yet, so back to the first line.',
      'info'
    );
    refreshTip();
    updateHud();
  }

  /**
   * `:e!`. Reload the stage as it was first opened: what it earned is taken
   * back and it starts again from its first line. Lives lost stay lost.
   */
  function replayStage() {
    const start = g.stageStart;
    g.score = start.score;
    g.lives = Math.min(g.lives, start.lives);
    loadStage(g.stage.n, start.from);
    openStage();
    ui.message(`"${g.stage.file}" reloaded. The clock is running.`, 'info');
  }

  function nextStage() {
    loadStage(g.stage.n + 1, {
      fromBottom: g.pos.row !== 0,
      startCol: g.pos.col,
    });
  }

  function die(car) {
    g.missHint = false; // respawning puts the coin back in reach
    g.phase = 'dying';
    g.phaseT = 0;
    refreshPrompt();
    const freeTries = g.stage.n === 1;
    if (!freeTries) {
      g.lives--;
    }
    g.stageDeaths++;
    g.pendingCount = 0;
    g.shake = 0.45;
    audio.die();
    burst(g.pos.row, g.pos.col, C.tangerine, 30, 1.6);
    burst(g.pos.row, g.pos.col, C.text, 10, 1);
    const back = g.stage.checkpoint ? 'Back to your last save.' : '';
    const left = freeTries
      ? 'Stage 1 has free tries.'
      : g.lives > 0
        ? `${g.lives} left.`
        : '';
    ui.message(`Run over by ${car.label}. ${back} ${left}`, 'error');
    updateHud();
  }

  function respawn() {
    g.pos = respawnPoint(g.stage);
    g.from = { ...g.pos };
    g.hopT = 1;
    g.invuln = 1.3;
    g.dirty = false;
    g.phase = 'playing';
    g.missed = missedCoins();
    g.missHint = false;
    grabSpring();
    ui.message('');
    refreshTip();
    updateHud();
  }

  function gameOver() {
    g.phase = 'over';
    g.dirty = false;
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
      <p class="is-foot">${cmd('e!')} play again &nbsp; ${cmd('q')} quit</p>`);
  }

  /** Keep the best score. `:q!` skips this, as it would in vim. */
  function bankScore() {
    if (g.score > g.best) {
      g.best = g.score;
      saveBest(g.best);
    }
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

    const vertical = step.y !== 0;
    const res = resolveMove(g.stage, g.pos, ev.key, ev.count);
    if (res.blocked === 'locked') {
      audio.nope();
      const allowed = g.stage.keys.filter((k) => 'hjkl'.includes(k));
      ui.message(
        `${ev.key} unlocks at stage ${KEY_UNLOCKS[ev.key]}. This stage uses ${allowed.join(' and ')}.`,
        'info'
      );
      return;
    }
    if (res.blocked) {
      audio.bump();
      g.shake = Math.max(g.shake, 0.12);
      if (res.blocked === 'far') {
        ui.message(
          `${ev.count}${ev.key} is too far. The longest leap is ${MAX_LEAP}.`,
          'error'
        );
      } else if (res.blocked === 'nospring') {
        ui.message(
          `${ev.count}${ev.key} needs a spring. Step on the yellow arrows before a firewall.`,
          'error'
        );
      } else if (res.blocked === 'reach') {
        ui.message(
          `${ev.count}${ev.key} is too far. This spring carries ${g.stage.charge} lines.`,
          'error'
        );
      } else if (res.blocked === 'gate') {
        sparks(g.pos.row + step.y * 0.5, g.pos.col, C.butter);
        ui.message('Save first to open the gate:  :w  then Enter', 'error');
      } else if (res.blocked === 'wall') {
        const need = leapNeeded(g.stage, g.pos, ev.key);
        sparks(g.pos.row + step.y * 0.5, g.pos.col + step.x * 0.5, C.rose);
        if (ev.hasCount) {
          ui.message(
            `${ev.count}${ev.key} lands inside the firewall.`,
            'error'
          );
        } else if (need && vertical && g.stage.springs && !g.stage.charge) {
          ui.message(
            'Firewall. Step on the spring on this line, then leap it.',
            'error'
          );
        } else if (need) {
          ui.message(`Firewall. Leap it: type ${need}${ev.key}`, 'error');
        }
      }
      return;
    }

    const isLeap = res.distance >= 2;
    if (isLeap && vertical) {
      g.stage.charge = 0; // a spring powers one leap
    }
    g.from = { ...g.pos };
    g.pos = { row: res.row, col: res.col };
    g.hopT = 0;
    g.hopDist = res.distance;
    g.hopDur = isLeap ? LEAP_TIME : STEP_TIME;
    g.dirty = true;

    // Only lines you land on score, so short hops beat one long leap.
    const progress = Math.abs(res.row - g.stage.startRow);
    g.progress = Math.max(g.progress, progress);
    if (!g.lines.has(res.row)) {
      g.lines.add(res.row);
      addScore(LINE_POINTS);
    }

    if (isLeap) {
      audio.leap(res.distance, vertical ? progress : 3);
      if (ev.hasCount) {
        g.leaps++;
        float(res.row, res.col, `${ev.count}${ev.key}`, C.butter);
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

  /** Coins this stage's keys can no longer reach from where the player is. */
  function missedCoins() {
    const { keys, dirKey, bits } = g.stage;
    const ahead = dirKey === 'j' ? 1 : -1;
    const canGoBack = keys.includes(dirKey === 'j' ? 'k' : 'j');
    return bits.filter(
      (bit) =>
        !bit.taken &&
        ((!canGoBack && (bit.row - g.pos.row) * ahead < 0) ||
          (!keys.includes('l') && bit.col > g.pos.col) ||
          (!keys.includes('h') && bit.col < g.pos.col))
    ).length;
  }

  /** The moment a coin slips out of reach is the moment to teach `u`. */
  function noteMissed() {
    const missed = missedCoins();
    g.missHint = missed > g.missed;
    g.missed = missed;
    if (g.missHint) {
      audio.nope();
      ui.message(
        'Missed a coin. u goes back to your last save, :e! + Enter replays the stage.',
        'info'
      );
    }
  }

  /** Standing on a spring charges one leap. */
  function grabSpring() {
    const spring = takeSpring(g.stage, g.pos);
    if (spring) {
      audio.reveal();
      burst(g.pos.row, g.pos.col, C.butter, 10, 0.7);
      float(
        g.pos.row,
        g.pos.col,
        `spring  ${spring.reach}${g.stage.dirKey}`,
        C.butter
      );
    }
  }

  function onLand() {
    const bit = bitAt(g.stage, g.pos.row, g.pos.col);
    if (bit) {
      bit.taken = true;
      audio.bit(g.bitStreak++);
      addScore(COIN_POINTS);
      burst(g.pos.row, g.pos.col, C.butter, 12, 0.9);
      float(g.pos.row, g.pos.col, `+${COIN_POINTS}`, C.butter);
      if (g.stage.bits.every((b) => b.taken)) {
        addScore(ALL_COINS);
        float(g.pos.row - 0.6, g.pos.col, `ALL COINS  +${ALL_COINS}`, C.mint);
      }
    }
    noteMissed();
    grabSpring();
    refreshTip();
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
    if (g.phase === 'ready') {
      // nothing moves and the clock waits until :new
      stepEffects(dt);
      return;
    }
    g.stageT += dt;
    g.shake = Math.max(0, g.shake - dt);

    if (g.commandMode) {
      // Command mode freezes the traffic but not the clock, so a quick
      // pinky still earns a better time bonus.
      if (g.phase === 'playing') {
        g.stage.time += dt;
      }
    } else {
      g.invuln = Math.max(0, g.invuln - dt);
      stepStage(g.stage, g.phase === 'playing' ? dt : dt * 0.6);
      if (g.phase !== 'playing') {
        // stepStage advanced the stage clock; only play time should count
        g.stage.time -= dt * 0.6;
      }
      stepPhase(dt);
    }

    stepEffects(dt);
  }

  function stepPhase(dt) {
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
      stepTally();
    }
  }

  function stepEffects(dt) {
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

    if (g.shownScore !== g.score) {
      const gap = g.score - g.shownScore;
      g.shownScore =
        calm || Math.abs(gap) < 2
          ? g.score
          : g.shownScore + Math.sign(gap) * Math.ceil(Math.abs(gap) * dt * 9);
      el.score.textContent = g.shownScore.toLocaleString('en-US');
    }
    el.bonus.style.transform = `scaleX(${timeLeft(g.stage, g.par)})`;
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
          Math.min(
            (view.w - 20) / (COLS + GUTTER),
            (view.h - 20) / (rows + RULER)
          )
        )
      )
    );
    view.cell = cell;
    view.ox = Math.round((view.w - (COLS + GUTTER) * cell) / 2 + GUTTER * cell);
    view.oy = Math.round((view.h - (rows + RULER) * cell) / 2);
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
        const gateShut = row.gate && !row.saved;
        const pulse = 0.5 + 0.5 * Math.sin(g.time * 5);
        ctx.fillStyle = gateShut
          ? `rgba(255,217,90,${0.16 + 0.1 * pulse})`
          : isGoal
            ? 'rgba(94,242,194,0.1)'
            : row.saved
              ? 'rgba(94,242,194,0.1)'
              : 'rgba(241,236,255,0.06)';
        roundRect(ctx, x, y + 2, width, cell - 4, cell * 0.2);
        ctx.fill();
        ctx.font = `800 ${Math.round(cell * 0.32)}px ${MONO}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const mid = y + cell / 2 + 1;
        if (isGoal) {
          // the save pad: the cells where `:w` finishes the stage
          const [c0, c1] = g.stage.pad ?? [0, COLS - 1];
          const px = x + c0 * cell;
          const pw = (c1 - c0 + 1) * cell;
          ctx.fillStyle = `rgba(94,242,194,${0.22 + 0.12 * pulse})`;
          roundRect(ctx, px, y + 2, pw, cell - 4, cell * 0.2);
          ctx.fill();
          ctx.fillStyle = C.mint;
          const labels = g.stage.pad ? 1 : 3;
          for (let i = 0; i < labels; i++) {
            ctx.fillText(':w', px + (pw * (i + 0.5)) / labels, mid);
          }
        } else if (gateShut) {
          ctx.fillStyle = C.butter;
          ctx.fillText('save gate   :w', x + width / 2, mid);
        } else if (row.saved) {
          ctx.fillStyle = 'rgba(94,242,194,0.55)';
          ctx.fillText('saved', x + width / 2, mid);
        } else if (row.role !== 'start') {
          ctx.fillStyle = 'rgba(241,236,255,0.2)';
          ctx.fillText('safe   :w saves', x + width / 2, mid);
        }
        if (g.stage.checkpoint?.row === r) {
          ctx.fillStyle = C.mint;
          roundRect(
            ctx,
            x - cell * 0.22,
            y + cell * 0.2,
            cell * 0.1,
            cell * 0.6,
            9
          );
          ctx.fill();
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
    drawVwall();
  }

  /** A firewall standing upright: tokens pass through, the cursor cannot. */
  function drawVwall() {
    const band = g.stage.vwall;
    if (!band) {
      return;
    }
    const { cell, ox, oy } = view;
    const x = ox + band.col * cell + 3;
    const w = band.thick * cell - 6;
    const h = g.stage.rows.length * cell;
    ctx.save();
    ctx.globalAlpha = calm ? 0.7 : clamp01(g.stageT / 0.4) * 0.7;
    roundRect(ctx, x, oy, w, h, cell * 0.16);
    ctx.clip();
    ctx.fillStyle = C.rose;
    ctx.fillRect(x, oy, w, h);
    ctx.strokeStyle = 'rgba(23,19,46,0.28)';
    ctx.lineWidth = cell * 0.22;
    const gap = cell * 0.7;
    const slide = calm ? 0 : (g.time * cell * 0.5) % gap;
    for (let dy = -cell + slide; dy < h + cell; dy += gap) {
      ctx.beginPath();
      ctx.moveTo(x - 2, oy + dy + cell);
      ctx.lineTo(x + w + 2, oy + dy + cell - w);
      ctx.stroke();
    }
    ctx.restore();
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

  /**
   * The column ruler along the bottom edge. Where the stage can move
   * sideways it counts columns away from the player, ready to type as a
   * count (`4h`); the player's own column shows its real number.
   */
  function drawRuler() {
    const { cell, ox, oy } = view;
    const sideways = g.stage.keys.includes('h') || g.stage.keys.includes('l');
    const size = Math.round(cell * 0.32);
    const top = oy + g.stage.rows.length * cell;
    const y = top + cell * RULER * 0.56;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.strokeStyle = C.muted;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= COLS; c++) {
      ctx.moveTo(ox + c * cell + 0.5, top + cell * 0.08);
      ctx.lineTo(ox + c * cell + 0.5, top + cell * 0.2);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    for (let c = 0; c < COLS; c++) {
      const away = Math.abs(c - g.pos.col);
      const x = ox + c * cell + cell / 2;
      if (away === 0) {
        ctx.font = `800 ${size}px ${MONO}`;
        ctx.fillStyle = C.tangerine;
        ctx.fillText(String(c + 1), x, y);
        continue;
      }
      const hot = sideways && g.pendingCount === away;
      ctx.font = `${hot ? 800 : 400} ${hot ? Math.round(size * 1.25) : size}px ${MONO}`;
      ctx.fillStyle = hot ? C.butter : C.muted;
      ctx.globalAlpha = sideways && away > MAX_LEAP && !hot ? 0.45 : 1;
      ctx.fillText(String(sideways ? away : c + 1), x, y);
    }
    ctx.globalAlpha = 1;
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

  /** Springs: chevrons pointing the way the leap goes. */
  function drawSprings() {
    const { cell, ox, oy } = view;
    const dir = g.stage.dirKey === 'k' ? -1 : 1;
    for (const spring of g.stage.springs) {
      const held = g.stage.charge >= spring.reach;
      const x = ox + spring.col * cell;
      const y = oy + spring.row * cell;
      const pulse = calm || held ? 0 : Math.sin(g.time * 6) * 0.5 + 0.5;
      ctx.globalAlpha = held ? 0.3 : 0.75 + pulse * 0.25;
      ctx.strokeStyle = C.butter;
      ctx.lineWidth = Math.max(2, cell * 0.07);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      roundRect(
        ctx,
        x + cell * 0.1,
        y + cell * 0.1,
        cell * 0.8,
        cell * 0.8,
        cell * 0.2
      );
      ctx.stroke();
      for (const k of [-0.5, 0.5]) {
        const cy = y + cell * (0.5 + dir * (0.17 * k * 2 + pulse * 0.04));
        ctx.beginPath();
        ctx.moveTo(x + cell * 0.3, cy - dir * cell * 0.12);
        ctx.lineTo(x + cell * 0.5, cy + dir * cell * 0.08);
        ctx.lineTo(x + cell * 0.7, cy - dir * cell * 0.12);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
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

          // exhaust: dots that drift back from the token and fade out
          const tail = row.dir > 0 ? x - cell * 0.16 : x + w + cell * 0.16;
          const puffs = row.express ? 4 : 3;
          const flow = calm ? 0.5 : (g.time * (1.2 + row.speed * 0.45)) % 1;
          ctx.fillStyle = tint;
          [0.32, 0.68].forEach((frac, lane) => {
            for (let i = 0; i < puffs; i++) {
              const d = (i + ((flow + lane * 0.5) % 1)) / puffs;
              ctx.globalAlpha = appear * 0.6 * (1 - d);
              ctx.beginPath();
              ctx.arc(
                tail - row.dir * d * puffs * cell * 0.2,
                top + h * frac,
                cell * 0.055 * (1 - d * 0.5),
                0,
                Math.PI * 2
              );
              ctx.fill();
            }
          });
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

  /** The lower window before `:new`: an empty vim buffer. */
  function drawEmptyBuffer() {
    const line = 24;
    const top = Math.round(view.h * 0.58) + 14;
    ctx.font = `600 13px ${MONO}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    if (Math.floor(g.time * 2) % 2 === 0 || calm) {
      ctx.fillStyle = C.tangerine;
      ctx.fillRect(40, top - 2, 9, 18);
    }
    ctx.fillStyle = C.muted;
    ctx.fillText('1', 16, top);
    for (let y = top + line; y < view.h - 8; y += line) {
      ctx.fillText('~', 16, y);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, view.w, view.h);
    if (g.phase === 'ready') {
      drawEmptyBuffer();
      return;
    }
    layout();
    ctx.save();
    if (g.shake > 0 && !calm) {
      const amp = g.shake * view.cell * 0.5;
      ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    }
    drawRows();
    drawGutter();
    drawRuler();
    drawSprings();
    drawBits();
    drawCars();
    drawCountPreview();
    drawPlayer();
    drawEffects();
    ctx.restore();

    if (g.paused || g.help) {
      ctx.fillStyle = 'rgba(23,19,46,0.55)';
      ctx.fillRect(0, 0, view.w, view.h);
    } else if (g.commandMode) {
      // a warm tint and a label make the change of mode hard to miss
      ctx.fillStyle = 'rgba(255,217,90,0.08)';
      ctx.fillRect(0, 0, view.w, view.h);
      ctx.font = `800 12px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = 'COMMAND MODE  ·  traffic waits';
      const tw = ctx.measureText(label).width + 28;
      ctx.fillStyle = C.butter;
      roundRect(ctx, view.w / 2 - tw / 2, 12, tw, 26, 13);
      ctx.fill();
      ctx.fillStyle = C.ink;
      ctx.fillText(label, view.w / 2, 26);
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
      if (ev.type === 'arrow') {
        el.caps.classList.remove('is-nope');
        void el.caps.offsetWidth;
        el.caps.classList.add('is-nope');
        return;
      }
      const pressed = ['motion', 'unknown', 'enter', 'cancel'].includes(
        ev.type
      );
      if (g.help) {
        if (pressed) {
          audio.nope();
          ui.message(
            ev.type === 'cancel'
              ? 'Esc goes back to Normal mode. To close help type  :q  then Enter'
              : 'Help is a window. Close it with  :q  then Enter',
            'info'
          );
        }
        return;
      }
      if (g.phase === 'over') {
        if (ev.type === 'enter') {
          startGame();
        }
        return;
      }
      if (g.phase === 'ready') {
        if (pressed && ev.type !== 'cancel') {
          audio.nope();
          ui.message(
            g.stage.n === 1 && !g.seenHelp
              ? 'Nothing to move in yet. Type  :h  then Enter for help'
              : 'The buffer is empty. Type  :new  then Enter to open the stage',
            'info'
          );
        }
        return;
      }
      if (g.phase === 'clear') {
        if (ev.type === 'enter' && g.phaseT > 0.4) {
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
          if (ev.key === 'u') {
            undo();
            break;
          }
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

    onCommand(command) {
      if (g.help) {
        // the help window has the focus, so commands act on it first
        if (command.name === 'q' || command.name === 'wq') {
          closeHelp();
          return true;
        }
        if (command.name === 'w') {
          audio.error();
          ui.message(
            "E45: 'readonly' option is set (add ! to override)",
            'error'
          );
          return true;
        }
        if (command.name === 'help') {
          return true;
        }
      }
      switch (command.name) {
        case 'q':
          // From stage 2 on, vim's own rule applies: no quitting over
          // unsaved changes without a bang.
          if (!command.bang && g.dirty && g.stage.n >= 2) {
            audio.error();
            ui.message(
              'E37: No write since last change (add ! to override)',
              'error'
            );
            setTip(
              `You have moved since your last save. ${cmd('wq')} saves your score and quits. ${cmd('q!')} quits without saving.`
            );
            return true;
          }
          if (!command.bang) {
            bankScore();
          }
          api.exit();
          return true;
        case 'wq':
          bankScore();
          api.exit();
          return true;
        case 'help':
          showHelp();
          return true;
        case 'e':
          // `:e!` reloads the file: this stage starts again. After a game
          // over there is nothing to reload, so it starts a new game.
          if (g.phase === 'over') {
            startGame();
            return true;
          }
          if (!command.bang) {
            audio.error();
            ui.message(
              'E37: No write since last change (add ! to override)',
              'error'
            );
            setTip(`${cmd('e!')} throws this stage away and starts it again.`);
            return true;
          }
          if (g.phase === 'ready') {
            audio.nope();
            ui.message(
              'Nothing to reload yet. Open the stage with :new',
              'info'
            );
            return true;
          }
          replayStage();
          return true;
        case 'restart': // not a vim command; kept as a quiet alias
          startGame();
          return true;
        case 'new':
        case 'enew':
          if (g.phase === 'ready') {
            openStage();
          } else if (g.phase === 'over') {
            startGame();
          } else {
            audio.nope();
            ui.message(
              `"${g.stage.file}" is already open. :e! reloads it.`,
              'info'
            );
          }
          return true;
        case 'w':
          save();
          return true;
        case 'set': {
          const on = ['rnu', 'relativenumber'].includes(command.args);
          const off = ['nornu', 'norelativenumber'].includes(command.args);
          if (!on && !off) {
            return false;
          }
          g.stage.relnum = on;
          audio.reveal();
          return true;
        }
        default:
          return false;
      }
    },

    /** reason 'command': the command line opened or closed. */
    setPaused(paused, reason) {
      if (reason === 'command') {
        g.commandMode = paused;
        if (paused) {
          flashCap(':');
        }
        refreshTip();
      } else {
        g.paused = paused;
      }
      lastFrame = window.performance.now();
    },

    destroy() {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
      audio.stopMusic();
    },
  };
}
