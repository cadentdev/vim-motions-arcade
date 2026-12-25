/**
 * Ledge Runner: the screen. Rendering, sound and input on top of `model.js`.
 *
 * Teaches: w e b, then W E B.
 *
 * One long line of text scrolls sideways. Words are ledges and spaces are
 * pits. Like Hop Count, every stage opens as a split: `:new` opens the stage
 * and starts the clock, and `:w` on the last ledge finishes it.
 */

import {
  buildStage,
  stepStage,
  resolveMove,
  motionTarget,
  runsOf,
  hazardAt,
  resetEraser,
  bitAt,
  liveBits,
  onGoal,
  saveAt,
  respawnCol,
  parKeys,
} from './model.js';

const C = {
  ink: '#17132e',
  pane: '#2c2552',
  stone: '#463c7a',
  text: '#f1ecff',
  muted: '#6b6399',
  tangerine: '#ff8a3d',
  mint: '#5ef2c2',
  butter: '#ffd95a',
  rose: '#ff4d7a',
};
const MONO = '"Martian Mono", ui-monospace, Menlo, Consolas, monospace';
const MOTIONS = ['w', 'e', 'b', 'W', 'E', 'B', 'h', 'l'];

const START_LIVES = 3;
const MAX_LIVES = 5;
const COIN_POINTS = 100;
const ALL_COINS = 300;
const KEY_BONUS = 300; // at par, less 20 for every key over it
const FLAWLESS = 100;
const TIME_BONUS = 100;
const BONUS_SECONDS = 45;
const BONUS_GRACE = 15;
const TALLY_STEP = 0.38;
const TALLY_HOLD = 60;
const BEST_KEY = 'vma.ledge-runner.best';
const STAGES_KEY = 'vma.ledge-runner.stages';

/** What each key does and which finger of the left hand presses it. */
const KEY_INFO = {
  w: ['forward to the start of the next word', 'ring finger'],
  e: ['forward to the end of a word', 'middle finger'],
  b: ['back to the start of a word', 'index finger, reaching down'],
  W: ['like w, but only spaces end a WORD', 'Shift + w'],
  E: ['like e, to the end of a WORD', 'Shift + e'],
  B: ['like b, back a whole WORD', 'Shift + b'],
  h: ['one letter left', 'mind the pits'],
  l: ['one letter right', 'mind the pits'],
};

const TIPS = {
  1: (k) =>
    `${k('w')} jumps to the first letter of the next word. Ring finger of your left hand.`,
  2: (k) =>
    `Red letters burn. ${k('e')} lands on the last letter of a word, so it skips a hot first letter.`,
  3: (k) =>
    `This one runs right to left. ${k('b')} jumps back to the first letter of the word behind you. Watch the bugs.`,
  4: (k) =>
    `Fetch the key at the far end, then come home. ${k('e')} on the way out, ${k('b')} on the way back.`,
  5: (k) =>
    `${k('w')} stops on every punctuation stone. ${k('3')}${k('w')} goes further. Keep ahead of the red eraser.`,
  6: (k) =>
    `Punctuation burns here. Capital ${k('W')} ${k('E')} ${k('B')} only stop at spaces, so they fly over it.`,
  7: (k) =>
    `Right to left again. ${k('B')} flies back a whole WORD, punctuation and all.`,
};
const LATE_TIP = (k) =>
  `Small ${k('w')} ${k('e')} ${k('b')} stop at punctuation. Capital ${k('W')} ${k('E')} ${k('B')} only stop at spaces.`;

const kbd = (s) => `<kbd>${s}</kbd>`;
const keys = (...list) => list.map(kbd).join('');
const cmd = (name) => `${kbd(':' + name)} ${kbd('Enter')}`;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const fmt = (v) => v.toLocaleString('en-US');

function loadJson(key, fallback) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage can be unavailable; the game works without it
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function createLedgeRunner(host, api, params = {}) {
  const { audio, ui } = api;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  api.setMotions?.(MOTIONS);

  host.innerHTML = `
    <section class="hc lr">
      <header class="hc-hud">
        <h1 class="hc-title">Ledge <span>Runner</span></h1>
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
          <button type="button" data-key="b" data-arrow="←"><b>b</b><small>back</small></button>
          <button type="button" data-key="w" data-arrow="→"><b>w</b><small>next</small></button>
          <button type="button" data-key="e" data-arrow="⇥"><b>e</b><small>end</small></button>
          <button type="button" data-key="B" data-arrow="←"><b>B</b><small>WORD</small></button>
          <button type="button" data-key="W" data-arrow="→"><b>W</b><small>WORD</small></button>
          <button type="button" data-key="E" data-arrow="⇥"><b>E</b><small>WORD</small></button>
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
    lastResult: null,
    promptKey: '',
    dirty: false,
    stage: null,
    words: [], // the line cut into vim words, for drawing
    col: 0,
    fromCol: 0,
    hopT: 1,
    hopDur: 0.12,
    facing: 1,
    fell: false, // the last death was a fall into a pit
    cam: 0,
    score: 0,
    shownScore: 0,
    lives: START_LIVES,
    best: Number(loadJson(BEST_KEY, 0)) || 0,
    stageScores: loadJson(STAGES_KEY, {}) || {},
    stageStart: null,
    saved: null,
    tally: null,
    par: 0,
    keys: 0,
    stageDeaths: 0,
    bitStreak: 0,
    pendingCount: 0,
    invuln: 0,
    shake: 0,
    time: 0,
    particles: [],
    floats: [],
  };

  const view = { w: 0, h: 0, cell: 32, lineY: 0 };
  let raf = 0;
  let lastFrame = 0;

  // ---- HUD and overlays --------------------------------------------------

  function updateHud(popScore = false) {
    const stage = g.stage;
    el.stage.textContent = String(stage.n).padStart(2, '0');
    const shown = Math.max(START_LIVES, g.lives);
    el.lives.innerHTML =
      stage.n === 1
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
    el.coins.textContent = `${stage.bits.filter((b) => b.taken).length}/${stage.bits.length}`;
    ui.setRight(`1:${g.col + 1}`);
  }

  function setTip(html) {
    if (html === el.tip.innerHTML) {
      return;
    }
    el.tip.innerHTML = html;
    el.tip.classList.remove('is-new');
    void el.tip.offsetWidth;
    el.tip.classList.add('is-new');
  }

  function refreshTip() {
    const stage = g.stage;
    if (g.help) {
      setTip(`Help is its own window. Close it with ${cmd('q')}`);
    } else if (g.phase === 'ready') {
      setTip(
        `The buffer is empty. ${cmd('new')} opens the stage in it and starts the clock.`
      );
    } else if (onGoal(stage, g.col) && (!stage.fetch || stage.fetch.taken)) {
      setTip(`Last ledge. Save to finish the stage: ${cmd('w')}`);
    } else if (
      stage.fetch &&
      !stage.fetch.taken &&
      g.keys > 0 &&
      onGoal(stage, g.col)
    ) {
      setTip('Home is locked until you fetch the key from the far end.');
    } else {
      setTip((TIPS[stage.n] ?? LATE_TIP)(kbd));
    }
    refreshPrompt();
  }

  /** A big prompt when there is exactly one thing to type. */
  function refreshPrompt() {
    const stage = g.stage;
    let p = null;
    if (g.phase === 'playing' && !g.help) {
      const done = !stage.fetch || stage.fetch.taken;
      if (onGoal(stage, g.col) && done && stage.n <= 3) {
        p = { keys: [':', 'w', 'Enter'], label: 'save to finish the stage' };
      } else if (stage.n === 1 && g.keys === 0) {
        p = { keys: ['w'], label: 'jump to the next word' };
      }
    }
    const key = p ? p.keys.join('') + p.label : '';
    if (key === g.promptKey) {
      return;
    }
    g.promptKey = key;
    el.prompt.hidden = !p;
    el.prompt.classList.add('is-low');
    if (p) {
      el.prompt.innerHTML = `<div class="hc-big">${keys(...p.keys)}</div><p>${p.label}</p>`;
    }
  }

  function showCard(html) {
    el.overlay.innerHTML = `<div class="hc-card">${html}</div>`;
  }

  function showBriefing() {
    const stage = g.stage;
    const r = g.lastResult;
    const result = r
      ? `<p class="hc-brief-result"><b>"${r.file}" written</b>
           <span>stage score ${fmt(r.total)}</span>
           ${r.extraLife ? '<span>extra life</span>' : ''}</p>`
      : '';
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
        <div class="hc-big">${keys(':', 'n', 'e', 'w', 'Enter')}</div>
        <p>opens the stage in the empty buffer below and starts the clock</p>
        <p class="hc-brief-more">${cmd('h')} opens help for this stage</p>
      </div>`;
    el.top.dataset.mode = 'briefing';
  }

  function showHelp() {
    const stage = g.stage;
    const moves = stage.keys
      .map((key) => {
        const [what, finger] = KEY_INFO[key];
        return `<tr><td>${kbd(key)}</td><td>${what} <small>${finger}</small></td></tr>`;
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
            <h3>Words are ledges</h3>
            <p>The line is one long row of text. Each word is a ledge and each
              space is a pit. Your left hand does the jumping: ring finger on
              ${kbd('w')}, middle on ${kbd('e')}, index reaching down for
              ${kbd('b')}.</p>
            <h3>Moves in this stage</h3>
            <table>
              ${moves}
              <tr><td>${keys('3', stage.dirKey)}</td><td>a number first repeats the jump <small>the small numbers over the ledges count them for you</small></td></tr>
              <tr><td>${kbd('u')}</td><td>undo: go back to your last save</td></tr>
              <tr><td>${kbd('Esc')}</td><td>forget a half-typed count or command</td></tr>
            </table>
          </section>
          <section>
            <h3>word and WORD</h3>
            <p>To vim, <b>foo.bar</b> is three words: <b>foo</b>, the dot, and
              <b>bar</b>. It is one WORD, because a WORD only ends at a space.
              Small keys move by words, capitals by WORDs.</p>
            <h3>Commands</h3>
            <table>
              <tr><td>${cmd('new')}</td><td>open the stage, start the clock</td></tr>
              <tr><td>${cmd('w')}</td><td>save <small>on the last ledge, or on a green save ledge</small></td></tr>
              <tr><td>${cmd('q')}</td><td>close a window, or quit if saved</td></tr>
              <tr><td>${cmd('wq')}</td><td>save your score and quit</td></tr>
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

  function closeHelp() {
    g.help = false;
    if (g.phase === 'ready') {
      showBriefing();
    } else {
      el.top.dataset.mode = 'closed';
    }
    audio.cmdRun();
    ui.message('');
    refreshTip();
  }

  // ---- stage flow --------------------------------------------------------

  function startGame() {
    g.score = 0;
    g.shownScore = 0;
    el.score.textContent = '0';
    g.lives = START_LIVES;
    g.lastResult = null;
    loadStage(Math.max(1, Math.floor(Number(params.stage)) || 1));
  }

  function loadStage(n) {
    const stage = buildStage(n);
    g.stageStart = { score: g.score, lives: g.lives }; // for `:e!`
    g.stage = stage;
    g.words = runsOf(stage.text);
    g.col = stage.startCol;
    g.fromCol = g.col;
    g.hopT = 1;
    g.facing = stage.dir;
    g.cam = g.col;
    g.tally = null;
    g.par = parKeys(stage);
    g.keys = 0;
    g.stageDeaths = 0;
    g.bitStreak = 0;
    g.pendingCount = 0;
    g.invuln = 0;
    g.dirty = false;
    g.help = false;
    g.phase = 'ready';
    g.phaseT = 0;
    g.particles.length = 0;
    g.floats.length = 0;
    el.overlay.innerHTML = '';
    el.caps.querySelectorAll('[data-key]').forEach((cap) => {
      const key = cap.dataset.key;
      if (MOTIONS.includes(key)) {
        cap.classList.toggle('is-locked', !stage.keys.includes(key));
      }
    });
    showBriefing();
    refreshTip();
    ui.setFile('[No Name]');
    ui.message('');
    audio.startMusic({ tempo: 92, intensity: 0 });
    updateHud();
  }

  /** `:new`. The stage appears in the empty buffer and the clock starts. */
  function openStage() {
    const n = g.stage.n;
    g.help = false;
    g.phase = 'playing';
    g.phaseT = 0;
    g.stage.time = 0;
    g.lastResult = null;
    el.top.dataset.mode = 'closed';
    ui.setFile(g.stage.file);
    audio.launch();
    ui.message(`"${g.stage.file}" opened. The clock is running.`, 'info');
    audio.startMusic({
      tempo: Math.min(156, 104 + n * 4),
      intensity: n >= 6 ? 3 : n >= 3 ? 2 : 1,
    });
    snapshot();
    refreshTip();
    updateHud();
  }

  function addScore(points) {
    g.score += points;
    updateHud(true);
  }

  /** `:w`. Finish on the last ledge, or set a checkpoint on a save ledge. */
  function save() {
    if (g.phase !== 'playing' || g.hopT < 1) {
      audio.nope();
      ui.message(
        g.phase === 'ready'
          ? 'Nothing to save yet. Open the stage with :new'
          : '',
        'info'
      );
      return;
    }
    const result = saveAt(g.stage, g.col);
    if (result === 'goal') {
      g.dirty = false;
      stageClear();
    } else if (result === 'locked') {
      audio.error();
      ui.message(
        'E45: home is locked. Fetch the key from the far end first.',
        'error'
      );
    } else if (result === 'save') {
      g.dirty = false;
      audio.save();
      burst(g.col, -0.6, C.mint, 14, 0.8);
      float(g.col, 'saved', C.mint);
      resetEraser(g.stage, g.col);
      snapshot();
      ui.message(`"${g.stage.file}" written at column ${g.col + 1}`, 'info');
    } else if (result === 'saved') {
      audio.nope();
      ui.message('Already saved here.', 'info');
    } else {
      audio.error();
      ui.message(
        'Nothing to save here. Save on a green ledge, or on the last one.',
        'error'
      );
    }
    refreshTip();
  }

  function timeLeft() {
    const late = g.stage.time - (BONUS_GRACE + g.par);
    return clamp01(1 - Math.max(0, late) / BONUS_SECONDS);
  }

  function stageClear() {
    const stage = g.stage;
    g.phase = 'clear';
    g.phaseT = 0;
    const timeBonus = Math.round((timeLeft() * TIME_BONUS) / 10) * 10;
    const keyBonus = Math.max(0, KEY_BONUS - Math.max(0, g.keys - g.par) * 20);
    const flawless = g.stageDeaths === 0 ? FLAWLESS : 0;
    const coins = stage.bits.filter((b) => b.taken).length;
    const allCoins = coins === stage.bits.length ? ALL_COINS : 0;
    addScore(timeBonus + keyBonus + flawless);
    audio.clear();
    burst(g.col, -0.6, C.mint, 28, 1.3);

    let extraLife = false;
    if (stage.n % 3 === 0 && g.lives < MAX_LIVES) {
      g.lives++;
      extraLife = true;
      updateHud();
    }
    const rows = [
      [
        'coins',
        `${coins}/${stage.bits.length}${allCoins ? ' · all' : ''}`,
        coins * COIN_POINTS + allCoins,
      ],
      ['time', `${stage.time.toFixed(1)}s`, timeBonus],
      ['keys', `${g.keys} · par ${g.par}`, keyBonus],
      ['no hits', flawless ? 'clean run' : `${g.stageDeaths} hit`, flawless],
    ];
    const total = rows.reduce((sum, row) => sum + row[2], 0);
    const max =
      stage.bits.length * COIN_POINTS +
      ALL_COINS +
      TIME_BONUS +
      KEY_BONUS +
      FLAWLESS;
    const perfect = total >= max;
    g.lastResult = { file: stage.file, total, extraLife };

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
    saveJson(STAGES_KEY, g.stageScores);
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
      el.overlay.querySelector('[data-el="tallyTotal"]').textContent = fmt(
        t.value
      );
    }
    if (g.phaseT > t.count * TALLY_STEP + TALLY_HOLD) {
      nextStage();
    }
  }

  /** Remember the run as it stands, for `u` to come back to. */
  function snapshot() {
    g.saved = {
      col: g.col,
      score: g.score,
      taken: g.stage.bits.map((bit) => bit.taken),
      fetched: g.stage.fetch?.taken ?? false,
      keys: g.keys,
    };
  }

  function undo() {
    if (!g.dirty) {
      audio.nope();
      ui.message('Already at oldest change', 'info');
      return;
    }
    const was = g.saved;
    g.col = was.col;
    g.fromCol = was.col;
    g.hopT = 1;
    g.score = was.score;
    g.stage.bits.forEach((bit, i) => {
      bit.taken = was.taken[i];
    });
    if (g.stage.fetch) {
      g.stage.fetch.taken = was.fetched;
    }
    g.keys = was.keys;
    g.pendingCount = 0;
    g.dirty = false;
    resetEraser(g.stage, g.col);
    audio.reveal();
    burst(g.col, -0.6, C.mint, 12, 0.8);
    ui.message(
      g.stage.checkpoint === null
        ? 'Undone. Nothing saved yet, so back to the first ledge.'
        : 'Undone. Back to your last save.',
      'info'
    );
    refreshTip();
    updateHud();
  }

  /** `:e!`. Reload the stage as it was first opened. */
  function replayStage() {
    g.score = g.stageStart.score;
    g.lives = Math.min(g.lives, g.stageStart.lives);
    loadStage(g.stage.n);
    openStage();
    ui.message(`"${g.stage.file}" reloaded`, 'info');
  }

  function nextStage() {
    loadStage(g.stage.n + 1);
  }

  const DEATHS = {
    pit: 'Fell into the gap.',
    hot: 'Burned on a hot letter.',
    bug: 'Bitten by a bug.',
    eraser: 'Erased.',
  };

  function die(cause) {
    g.phase = 'dying';
    g.phaseT = 0;
    g.fell = cause === 'pit';
    const freeTries = g.stage.n === 1;
    if (!freeTries) {
      g.lives--;
    }
    g.stageDeaths++;
    g.pendingCount = 0;
    g.shake = 0.45;
    audio.die();
    burst(g.col, -0.6, cause === 'pit' ? C.muted : C.rose, 26, 1.5);
    const left = freeTries
      ? 'Stage 1 has free tries.'
      : g.lives > 0
        ? `${g.lives} left.`
        : '';
    ui.message(`${DEATHS[cause]}  ${left}`, 'error');
    refreshPrompt();
    updateHud();
  }

  function respawn() {
    g.col = respawnCol(g.stage);
    g.fromCol = g.col;
    g.hopT = 1;
    g.facing = g.stage.dir;
    g.invuln = 1.3;
    g.dirty = false;
    g.phase = 'playing';
    resetEraser(g.stage, g.col);
    refreshTip();
    updateHud();
  }

  function gameOver() {
    g.phase = 'over';
    g.dirty = false;
    audio.stopMusic();
    audio.gameOver();
    const isBest = g.score > g.best;
    bankScore();
    showCard(`
      <h2>Game over</h2>
      <p>${isBest ? 'A new personal best.' : 'The line won this round.'}</p>
      <dl>
        <div><dt>score</dt><dd>${fmt(g.score)}</dd></div>
        <div><dt>best</dt><dd>${fmt(g.best)}</dd></div>
        <div><dt>stage</dt><dd>${g.stage.n}</dd></div>
      </dl>
      <p class="is-foot">${cmd('e!')} play again &nbsp; ${cmd('q')} quit</p>`);
  }

  function bankScore() {
    if (g.score > g.best) {
      g.best = g.score;
      saveJson(BEST_KEY, g.best);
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
    if (g.hopT < 1) {
      return; // one jump at a time
    }
    const stage = g.stage;
    g.pendingCount = 0;
    flashCap(ev.key);
    const res = resolveMove(stage, g.col, ev.key, ev.count);
    if (res.blocked === 'locked') {
      audio.nope();
      const big = 'WEB'.includes(ev.key);
      ui.message(
        big
          ? `Capital ${ev.key} unlocks at stage 6. This stage uses ${stage.keys.join(' ')}.`
          : `${ev.key} is not in this stage. It uses ${stage.keys.join(' ')}.`,
        'info'
      );
      return;
    }
    if (res.blocked) {
      audio.bump();
      g.shake = 0.12;
      ui.message('That is the end of the line.', 'info');
      return;
    }
    g.keys += ev.hasCount ? String(ev.count).length + 1 : 1;
    g.fromCol = g.col;
    g.col = res.col;
    g.facing = Math.sign(res.col - g.fromCol) || g.facing;
    const distance = Math.abs(res.col - g.fromCol);
    g.hopT = 0;
    g.hopDur = Math.min(0.26, 0.09 + distance * 0.012);
    g.dirty = true;
    g.landsInPit = res.pit;
    if (stage.eraser) {
      stage.eraser.moving = true;
    }
    if (ev.key === 'h' || ev.key === 'l') {
      audio.slide(g.facing);
    } else if (distance > 6 || ev.hasCount) {
      audio.leap(Math.min(8, Math.ceil(distance / 3)), 3);
    } else {
      audio.hop(Math.min(7, distance));
    }
    if (ev.hasCount) {
      float(res.col, `${ev.count}${ev.key}`, C.butter);
    }
    updateHud();
  }

  function onLand() {
    const stage = g.stage;
    if (g.landsInPit) {
      die('pit');
      return;
    }
    const hurt = g.invuln === 0 ? hazardAt(stage, g.col) : null;
    if (hurt) {
      die(hurt);
      return;
    }
    const bit = bitAt(stage, g.col);
    if (bit) {
      bit.taken = true;
      audio.bit(g.bitStreak++);
      addScore(COIN_POINTS);
      burst(g.col, -0.6, C.butter, 12, 0.9);
      float(g.col, `+${COIN_POINTS}`, C.butter);
      if (stage.bits.every((b) => b.taken)) {
        addScore(ALL_COINS);
        float(g.col, `ALL COINS  +${ALL_COINS}`, C.mint, -0.7);
      }
    }
    if (stage.fetch && !stage.fetch.taken && stage.fetch.col === g.col) {
      stage.fetch.taken = true;
      g.facing = -stage.dir;
      audio.extraLife();
      burst(g.col, -0.6, C.butter, 24, 1.2);
      float(g.col, 'key!  now head home', C.butter);
      ui.message(
        'Got the key. More coins have appeared on the way home.',
        'info'
      );
    }
    refreshTip();
  }

  // ---- effects -----------------------------------------------------------

  /** Particles live in cells: x is a column, y is cells above the ledge. */
  function burst(col, y, color, amount, power) {
    const n = calm ? Math.ceil(amount / 4) : amount;
    for (let i = 0; i < n; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (2 + Math.random() * 7) * power;
      g.particles.push({
        x: col + 0.5,
        y,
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

  function float(col, text, color, dy = 0) {
    g.floats.push({ x: col + 0.5, y: -1.5 + dy, text, color, life: 1, max: 1 });
  }

  // ---- update ------------------------------------------------------------

  function update(dt) {
    g.time += dt;
    stepEffects(dt);
    if (g.phase === 'ready') {
      return;
    }
    g.shake = Math.max(0, g.shake - dt);
    if (g.commandMode) {
      if (g.phase === 'playing') {
        g.stage.time += dt; // the clock runs, the hazards wait
      }
      return;
    }
    g.invuln = Math.max(0, g.invuln - dt);
    if (g.phase === 'playing') {
      stepStage(g.stage, dt);
      if (g.hopT < 1) {
        g.hopT = Math.min(1, g.hopT + dt / g.hopDur);
        if (g.hopT === 1) {
          onLand();
        }
      } else if (g.invuln === 0) {
        const hurt = hazardAt(g.stage, g.col);
        if (hurt) {
          die(hurt);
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
    if (g.shownScore !== g.score) {
      const gap = g.score - g.shownScore;
      g.shownScore =
        calm || Math.abs(gap) < 2
          ? g.score
          : g.shownScore + Math.sign(gap) * Math.ceil(Math.abs(gap) * dt * 9);
      el.score.textContent = fmt(g.shownScore);
    }
    el.bonus.style.transform = `scaleX(${g.phase === 'ready' ? 1 : timeLeft()})`;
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

  /** Where the player is drawn: between two columns while a jump is on. */
  function playerX() {
    const t = g.hopT;
    const ease = t * t * (3 - 2 * t);
    return g.fromCol + (g.col - g.fromCol) * ease;
  }

  function layout(dt) {
    view.cell = Math.max(18, Math.min(52, Math.floor(view.w / 24)));
    view.lineY = Math.round(view.h * 0.58);
    const cols = view.w / view.cell;
    const len = g.stage.text.length;
    // look a little ahead of the player, and never past the ends
    let want = playerX() + 0.5 + g.facing * Math.min(5, cols * 0.18) - cols / 2;
    want =
      len + 4 <= cols
        ? (len - cols) / 2
        : Math.max(-2, Math.min(len + 2 - cols, want));
    g.cam = calm ? want : g.cam + (want - g.cam) * Math.min(1, dt * 7);
  }

  const sx = (col) => (col - g.cam) * view.cell;

  function drawBackdrop() {
    const { cell, lineY } = view;
    ctx.font = `600 13px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(107,99,153,0.5)';
    for (let y = lineY - cell * 3; y > 10; y -= cell * 1.1) {
      ctx.fillText('~', 14, y);
    }
    ctx.fillStyle = C.tangerine;
    ctx.fillText('1', 12, lineY + cell * 0.5);
    // faint posts so the scrolling can be felt even over a long pit
    ctx.fillStyle = 'rgba(107,99,153,0.16)';
    const from = Math.floor(g.cam / 4) * 4;
    for (let col = from; col < g.cam + view.w / cell + 1; col += 4) {
      ctx.fillRect(sx(col), lineY + cell * 2.4, 2, view.h);
    }
  }

  function drawLedges() {
    const stage = g.stage;
    const { cell, lineY } = view;
    const eraser = stage.eraser;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const run of g.words) {
      const x = sx(run.from);
      const w = (run.to - run.from + 1) * cell;
      if (x + w < -cell || x > view.w + cell) {
        continue;
      }
      // what the eraser has passed is gone
      const erased =
        eraser &&
        (eraser.x - (stage.dir === 1 ? run.to : run.from)) * stage.dir >= 0.5;
      if (erased) {
        continue;
      }
      const goal = onGoal(stage, run.from);
      const saveLedge = stage.saves.find(
        (s) => run.from >= s.from && run.to <= s.to
      );
      const hot = stage.hot.has(run.from) && run.punct;
      const top = run.punct ? lineY + cell * 0.14 : lineY;
      const height = cell * 1.2 - (top - lineY);
      // a pillar under the ledge, fading into the dark
      const fade = ctx.createLinearGradient(0, lineY + cell, 0, view.h);
      fade.addColorStop(
        0,
        goal ? 'rgba(94,242,194,0.22)' : 'rgba(70,60,122,0.5)'
      );
      fade.addColorStop(1, 'rgba(23,19,46,0)');
      ctx.fillStyle = fade;
      ctx.fillRect(x + cell * 0.18, lineY + cell, w - cell * 0.36, view.h);

      ctx.fillStyle = goal
        ? '#2d6f66'
        : hot
          ? C.rose
          : saveLedge
            ? saveLedge.saved
              ? '#2d6f66'
              : '#34506b'
            : run.punct
              ? C.stone
              : C.pane;
      roundRect(ctx, x + 1.5, top, w - 3, height, cell * 0.22);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      roundRect(ctx, x + 1.5, top, w - 3, Math.max(3, cell * 0.1), cell * 0.22);
      ctx.fill();
      if (saveLedge || goal) {
        ctx.strokeStyle = C.mint;
        ctx.lineWidth = 2;
        ctx.setLineDash(saveLedge && !saveLedge.saved ? [5, 5] : []);
        roundRect(ctx, x + 1.5, top, w - 3, height, cell * 0.22);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.font = `700 ${Math.round(cell * 0.62)}px ${MONO}`;
      for (let col = run.from; col <= run.to; col++) {
        const cx = sx(col) + cell / 2;
        const burning = stage.hot.has(col);
        if (burning && !hot) {
          // one hot letter on an ordinary ledge
          ctx.fillStyle = C.rose;
          roundRect(ctx, sx(col) + 2, top, cell - 4, height, cell * 0.2);
          ctx.fill();
        }
        ctx.fillStyle = burning ? C.ink : goal ? C.mint : C.text;
        ctx.fillText(stage.text[col], cx, top + height * 0.52);
        if (burning && !calm) {
          const flick = Math.sin(g.time * 9 + col * 2.1) * 0.5 + 0.5;
          ctx.fillStyle = `rgba(255,138,61,${0.35 + flick * 0.5})`;
          ctx.beginPath();
          ctx.moveTo(cx - cell * 0.2, top);
          ctx.lineTo(cx, top - cell * (0.2 + flick * 0.22));
          ctx.lineTo(cx + cell * 0.2, top);
          ctx.fill();
        }
      }
      if (goal || (saveLedge && !saveLedge.saved)) {
        ctx.font = `800 ${Math.round(Math.max(10, cell * 0.3))}px ${MONO}`;
        ctx.fillStyle = C.mint;
        const locked = goal && stage.fetch && !stage.fetch.taken;
        ctx.fillText(locked ? 'locked' : ':w', x + w / 2, lineY + cell * 1.55);
      }
    }
  }

  function drawPickups() {
    const stage = g.stage;
    const { cell, lineY } = view;
    for (const bit of liveBits(stage)) {
      if (bit.taken) {
        continue;
      }
      const cx = sx(bit.col) + cell / 2;
      const cy =
        lineY -
        cell * 0.55 +
        (calm ? 0 : Math.sin(g.time * 4 + bit.col) * cell * 0.06);
      const r = cell * 0.2;
      ctx.fillStyle = C.butter;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 1.3);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r * 1.3);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillRect(cx - 1, cy - r * 0.6, 2, r * 1.2);
    }
    if (stage.fetch && !stage.fetch.taken) {
      const cx = sx(stage.fetch.col) + cell / 2;
      const cy =
        lineY - cell * 0.75 + (calm ? 0 : Math.sin(g.time * 3) * cell * 0.08);
      ctx.strokeStyle = C.butter;
      ctx.lineWidth = Math.max(3, cell * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy - cell * 0.22, cell * 0.2, 0, Math.PI * 2);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy + cell * 0.42);
      ctx.moveTo(cx, cy + cell * 0.26);
      ctx.lineTo(cx + cell * 0.18, cy + cell * 0.26);
      ctx.stroke();
    }
  }

  function drawBugs() {
    const { cell, lineY } = view;
    for (const bug of g.stage.bugs) {
      const cx = sx(bug.x) + cell / 2;
      const cy = lineY - cell * 0.3;
      const step = calm ? 0 : Math.sin(g.time * 18) * cell * 0.05;
      ctx.strokeStyle = C.rose;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const side of [-1, 1]) {
        for (const leg of [-0.2, 0, 0.2]) {
          ctx.moveTo(cx + leg * cell, cy);
          ctx.lineTo(
            cx + leg * cell + side * cell * 0.12,
            cy + cell * 0.28 + step * side
          );
        }
      }
      ctx.stroke();
      ctx.fillStyle = C.rose;
      roundRect(
        ctx,
        cx - cell * 0.34,
        cy - cell * 0.26,
        cell * 0.68,
        cell * 0.46,
        cell * 0.2
      );
      ctx.fill();
      ctx.fillStyle = C.ink;
      const look = Math.sign(bug.v) * cell * 0.12;
      ctx.fillRect(
        cx + look - cell * 0.12,
        cy - cell * 0.12,
        cell * 0.08,
        cell * 0.12
      );
      ctx.fillRect(
        cx + look + cell * 0.04,
        cy - cell * 0.12,
        cell * 0.08,
        cell * 0.12
      );
    }
  }

  function drawEraser() {
    const stage = g.stage;
    const eraser = stage.eraser;
    if (!eraser) {
      return;
    }
    const { cell, lineY } = view;
    const edge = sx(eraser.x + (stage.dir === 1 ? 1 : 0));
    const behind = stage.dir === 1 ? [0, edge] : [edge, view.w - edge];
    if (behind[1] > 0) {
      const fade = ctx.createLinearGradient(
        edge - stage.dir * cell * 6,
        0,
        edge,
        0
      );
      fade.addColorStop(0, 'rgba(255,77,122,0)');
      fade.addColorStop(1, 'rgba(255,77,122,0.28)');
      ctx.fillStyle = fade;
      ctx.fillRect(behind[0], 0, behind[1], view.h);
    }
    ctx.fillStyle = C.rose;
    ctx.fillRect(edge - 2, 0, 4, view.h);
    const label = eraser.moving ? 'x x x' : 'waiting';
    ctx.font = `800 ${Math.round(Math.max(10, cell * 0.32))}px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width + 18;
    const lx = edge - stage.dir * (tw / 2 + 6);
    roundRect(
      ctx,
      lx - tw / 2,
      lineY - cell * 2.6,
      tw,
      cell * 0.7,
      cell * 0.35
    );
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.fillText(label, lx, lineY - cell * 2.25);
  }

  /** Small numbers over the next ledges: what to type before the jump key. */
  function drawCounts() {
    const stage = g.stage;
    if (g.phase !== 'playing' || g.hopT < 1) {
      return;
    }
    const { cell, lineY } = view;
    const key = stage.fetch?.taken ? 'b' : stage.dirKey;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let col = g.col;
    for (let n = 1; n <= 6; n++) {
      col = motionTarget(stage.text, col, key);
      if (col === -1) {
        break;
      }
      const on = g.pendingCount === n;
      if (n === 1 && !on) {
        continue;
      }
      ctx.font = `${on ? 800 : 600} ${Math.round(cell * (on ? 0.46 : 0.34))}px ${MONO}`;
      ctx.fillStyle = on ? C.butter : 'rgba(107,99,153,0.9)';
      ctx.fillText(String(n), sx(col) + cell / 2, lineY - cell * 1.45);
    }
    if (stage.n >= 5 || g.pendingCount) {
      ctx.font = `600 ${Math.round(Math.max(10, cell * 0.26))}px ${MONO}`;
      ctx.fillStyle = 'rgba(107,99,153,0.9)';
      ctx.textAlign = stage.dir === 1 ? 'left' : 'right';
      ctx.fillText(
        `× ${key}`,
        sx(g.col) + (stage.dir === 1 ? 0 : cell),
        lineY - cell * 1.45
      );
    }
  }

  function drawPlayer() {
    const { cell, lineY } = view;
    const x = sx(playerX()) + cell / 2;
    let y = lineY - cell * 0.46;
    let alpha = 1;
    if (g.phase === 'dying') {
      if (!g.fell) {
        return; // the burst is all that is left
      }
      y += g.phaseT * g.phaseT * cell * 14;
      alpha = clamp01(1 - g.phaseT);
    } else if (g.hopT < 1) {
      const distance = Math.abs(g.col - g.fromCol);
      y -=
        Math.sin(Math.PI * g.hopT) *
        cell *
        Math.min(2.4, 0.45 + distance * 0.13);
    }
    if (g.invuln > 0 && Math.floor(g.time * 14) % 2 === 0) {
      alpha *= 0.4;
    }
    const s = cell * 0.84;
    const squash =
      g.hopT < 1 ? 1.08 : 1 + (calm ? 0 : Math.sin(g.time * 5) * 0.02);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    if (g.phase !== 'dying') {
      ctx.beginPath();
      ctx.ellipse(x, lineY - 1, s * 0.4, s * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = C.tangerine;
    roundRect(ctx, x - s / 2, y - (s * squash) / 2, s, s * squash, s * 0.26);
    ctx.fill();
    // googly eyes that look where the jump is going
    for (const side of [-1, 1]) {
      const ex = x + side * s * 0.2 + g.facing * s * 0.06;
      const ey = y - s * 0.1;
      ctx.fillStyle = C.text;
      ctx.beginPath();
      ctx.arc(ex, ey, s * 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = C.ink;
      ctx.beginPath();
      ctx.arc(
        ex + g.facing * s * 0.06,
        ey + (g.hopT < 1 ? -s * 0.04 : s * 0.03),
        s * 0.075,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawEffects() {
    const { cell, lineY } = view;
    for (const p of g.particles) {
      const a = clamp01(p.life / p.max);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      const s = p.size * cell * (0.5 + a * 0.5);
      ctx.save();
      ctx.translate(sx(p.x), lineY + p.y * cell);
      ctx.rotate(p.spin * p.life);
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(Math.max(12, cell * 0.4))}px ${MONO}`;
    for (const f of g.floats) {
      ctx.globalAlpha = clamp01(f.life / (f.max * 0.5));
      const x = Math.max(70, Math.min(view.w - 70, sx(f.x)));
      const y = lineY + f.y * cell;
      ctx.lineWidth = 4;
      ctx.strokeStyle = C.ink;
      ctx.strokeText(f.text, x, y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, x, y);
    }
    ctx.globalAlpha = 1;
  }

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

  function draw(dt) {
    ctx.clearRect(0, 0, view.w, view.h);
    if (g.phase === 'ready') {
      drawEmptyBuffer();
      return;
    }
    layout(dt);
    ctx.save();
    if (g.shake > 0 && !calm) {
      const amp = g.shake * view.cell * 0.5;
      ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    }
    drawBackdrop();
    drawLedges();
    drawEraser();
    drawPickups();
    drawBugs();
    drawCounts();
    drawPlayer();
    drawEffects();
    ctx.restore();

    if (g.paused || g.help) {
      ctx.fillStyle = 'rgba(23,19,46,0.55)';
      ctx.fillRect(0, 0, view.w, view.h);
    } else if (g.commandMode) {
      ctx.fillStyle = 'rgba(255,217,90,0.08)';
      ctx.fillRect(0, 0, view.w, view.h);
      ctx.font = `800 12px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = 'COMMAND MODE  ·  the line waits';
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
    draw(dt);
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
      const pressed = ['motion', 'unknown', 'enter'].includes(ev.type);
      if (g.help) {
        if (pressed || ev.type === 'cancel') {
          audio.nope();
          ui.message('Help is a window. Close it with  :q  then Enter', 'info');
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
        if (pressed) {
          audio.nope();
          ui.message(
            'The buffer is empty. Type  :new  then Enter to open the stage',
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
          if ('jk'.includes(ev.key)) {
            ui.message(
              'There is only one line here. Jump along it with w, e and b.',
              'info'
            );
          } else if (ev.key.length === 1 && ev.key !== ' ') {
            ui.message(
              `${ev.key} isn't used in this game. Stick to w e b.`,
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
          if (!command.bang && g.dirty) {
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
        default:
          return false;
      }
    },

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
