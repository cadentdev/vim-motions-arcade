/**
 * Arcade audio: every sound is synthesized with Web Audio, so there are no
 * files to load. One instance is shared by the lobby and all games.
 */

const PENTATONIC = [0, 2, 4, 7, 9];

/** Frequency of a note on a major pentatonic ladder above A3. */
function ladder(step, root = 220) {
  const octave = Math.floor(step / PENTATONIC.length);
  const degree = ((step % PENTATONIC.length) + PENTATONIC.length) % 5;
  return root * Math.pow(2, octave + PENTATONIC[degree] / 12);
}

const midi = (note) => 440 * Math.pow(2, (note - 69) / 12);

// Four bars, one chord each: A minor, F, C, G. Bass root + arpeggio notes.
const PROGRESSION = [
  { bass: 45, arp: [57, 60, 64, 69] },
  { bass: 41, arp: [57, 60, 65, 69] },
  { bass: 48, arp: [55, 60, 64, 67] },
  { bass: 43, arp: [55, 59, 62, 67] },
];

export class ArcadeAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicOn = true;
    this.music = null;
  }

  /** Must be called from a key press or click before any sound plays. */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) {
        return;
      }
      try {
        this.ctx = new Ctx();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      const squash = this.ctx.createDynamicsCompressor();
      this.master.connect(squash).connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.8;
      this.sfxBus.connect(this.master);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.musicOn ? 0.5 : 0;
      this.musicBus.connect(this.master);
      this.noiseBuffer = this.makeNoise();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  makeNoise() {
    const length = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx) {
      this.master.gain.setTargetAtTime(
        muted ? 0 : 0.9,
        this.ctx.currentTime,
        0.02
      );
    }
  }

  setMusicOn(on) {
    this.musicOn = on;
    if (this.ctx) {
      this.musicBus.gain.setTargetAtTime(
        on ? 0.5 : 0,
        this.ctx.currentTime,
        0.05
      );
    }
  }

  // ---- building blocks ---------------------------------------------------

  tone({
    freq,
    to = null,
    dur = 0.1,
    type = 'square',
    vol = 0.2,
    delay = 0,
    attack = 0.004,
    bus = null,
    at = null,
  }) {
    if (!this.ctx) {
      return;
    }
    const t = (at ?? this.ctx.currentTime) + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(bus ?? this.sfxBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noise({
    dur = 0.1,
    vol = 0.2,
    freq = 2000,
    to = null,
    filter = 'bandpass',
    q = 1,
    delay = 0,
    bus = null,
    at = null,
  }) {
    if (!this.ctx) {
      return;
    }
    const t = (at ?? this.ctx.currentTime) + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const biquad = this.ctx.createBiquadFilter();
    biquad.type = filter;
    biquad.Q.value = q;
    biquad.frequency.setValueAtTime(freq, t);
    if (to) {
      biquad.frequency.exponentialRampToValueAtTime(to, t + dur);
    }
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src
      .connect(biquad)
      .connect(gain)
      .connect(bus ?? this.sfxBus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  // ---- sound effects -----------------------------------------------------

  /** One step. `step` climbs a scale so a clean crossing plays a melody. */
  hop(step = 0) {
    const freq = ladder(step + 5);
    this.tone({ freq, to: freq * 1.25, dur: 0.07, type: 'triangle', vol: 0.3 });
    this.noise({ dur: 0.03, vol: 0.05, freq: 3200 });
  }

  /** A sideways shuffle: softer and lower than a hop. */
  slide(dir = 1) {
    const freq = dir > 0 ? 392 : 330;
    this.tone({ freq, to: freq * 1.12, dur: 0.05, type: 'sine', vol: 0.22 });
  }

  /** A counted leap: a fast run of notes, one per line cleared. */
  leap(distance = 2, step = 0) {
    const notes = Math.min(distance, 8);
    for (let i = 0; i < notes; i++) {
      this.tone({
        freq: ladder(step + 5 + i),
        dur: 0.09,
        type: 'square',
        vol: 0.13,
        delay: i * 0.028,
      });
    }
    this.noise({ dur: 0.22, vol: 0.12, freq: 600, to: 5200, q: 2 });
    this.tone({
      freq: ladder(step + 5 + notes) * 2,
      dur: 0.22,
      type: 'triangle',
      vol: 0.2,
      delay: notes * 0.028,
    });
  }

  /** Typing a count digit: higher digits tick higher. */
  countTick(digit = 1) {
    this.tone({ freq: 520 + digit * 70, dur: 0.045, type: 'square', vol: 0.1 });
  }

  bit(streak = 0) {
    const base = ladder(10 + Math.min(streak, 8));
    this.tone({ freq: base, dur: 0.07, type: 'square', vol: 0.14 });
    this.tone({
      freq: base * 1.5,
      dur: 0.16,
      type: 'square',
      vol: 0.14,
      delay: 0.06,
    });
  }

  /** Walking into a firewall or the edge of the file. */
  bump() {
    this.tone({ freq: 140, to: 70, dur: 0.12, type: 'sawtooth', vol: 0.22 });
    this.noise({ dur: 0.07, vol: 0.12, freq: 300, filter: 'lowpass' });
  }

  /** The "not that key" buzzer, for arrow keys and unknown keys. */
  nope() {
    this.tone({ freq: 196, dur: 0.09, type: 'square', vol: 0.13 });
    this.tone({ freq: 147, dur: 0.14, type: 'square', vol: 0.13, delay: 0.09 });
  }

  die() {
    this.noise({ dur: 0.5, vol: 0.4, freq: 2400, to: 90, filter: 'lowpass' });
    this.tone({ freq: 520, to: 45, dur: 0.55, type: 'sawtooth', vol: 0.28 });
    this.tone({
      freq: 260,
      to: 30,
      dur: 0.6,
      type: 'square',
      vol: 0.14,
      delay: 0.04,
    });
  }

  /** Reaching the save line. */
  clear() {
    [0, 2, 4, 5, 7, 9].forEach((s, i) => {
      this.tone({
        freq: ladder(s + 5),
        dur: 0.16,
        type: 'square',
        vol: 0.14,
        delay: i * 0.065,
      });
    });
    this.tone({
      freq: ladder(15),
      dur: 0.5,
      type: 'triangle',
      vol: 0.24,
      delay: 0.4,
    });
    this.noise({
      dur: 0.5,
      vol: 0.06,
      freq: 7000,
      filter: 'highpass',
      delay: 0.4,
    });
  }

  /** `:w` on a safe line: a soft two-note "written". */
  save() {
    this.tone({ freq: 587, dur: 0.09, type: 'triangle', vol: 0.24 });
    this.tone({
      freq: 880,
      dur: 0.22,
      type: 'triangle',
      vol: 0.24,
      delay: 0.08,
    });
    this.noise({ dur: 0.05, vol: 0.06, freq: 6000, filter: 'highpass' });
  }

  /** `:set relativenumber` switching on. */
  reveal() {
    this.tone({ freq: 300, to: 1500, dur: 0.35, type: 'sine', vol: 0.2 });
    this.noise({ dur: 0.35, vol: 0.07, freq: 900, to: 6000, q: 3 });
  }

  extraLife() {
    [0, 4, 7, 12].forEach((semi, i) => {
      this.tone({
        freq: 523 * Math.pow(2, semi / 12),
        dur: 0.12,
        type: 'triangle',
        vol: 0.22,
        delay: i * 0.08,
      });
    });
  }

  gameOver() {
    [9, 7, 4, 2, 0].forEach((s, i) => {
      this.tone({
        freq: ladder(s) * 0.94,
        dur: 0.3,
        type: 'sawtooth',
        vol: 0.14,
        delay: i * 0.17,
      });
    });
    this.tone({ freq: 82, dur: 1.1, type: 'triangle', vol: 0.3, delay: 0.85 });
  }

  // menu and command line
  menuMove(step = 0) {
    this.tone({
      freq: ladder(step + 7),
      dur: 0.06,
      type: 'triangle',
      vol: 0.22,
    });
  }

  launch() {
    this.tone({ freq: 220, to: 880, dur: 0.3, type: 'sawtooth', vol: 0.14 });
    this.noise({ dur: 0.35, vol: 0.1, freq: 500, to: 7000, q: 2 });
    this.tone({
      freq: 1320,
      dur: 0.25,
      type: 'triangle',
      vol: 0.2,
      delay: 0.28,
    });
  }

  cmdOpen() {
    this.tone({ freq: 660, dur: 0.05, type: 'sine', vol: 0.2 });
    this.tone({ freq: 990, dur: 0.07, type: 'sine', vol: 0.16, delay: 0.04 });
  }

  cmdKey() {
    this.noise({ dur: 0.025, vol: 0.12, freq: 4200, q: 4 });
    this.tone({
      freq: 1200 + Math.random() * 200,
      dur: 0.02,
      type: 'square',
      vol: 0.04,
    });
  }

  cmdRun() {
    this.tone({ freq: 880, dur: 0.05, type: 'square', vol: 0.1 });
    this.tone({ freq: 1320, dur: 0.09, type: 'square', vol: 0.1, delay: 0.05 });
  }

  cmdCancel() {
    this.tone({ freq: 500, to: 300, dur: 0.08, type: 'sine', vol: 0.16 });
  }

  /** The `E492` sound: a command vim does not know. */
  error() {
    this.tone({ freq: 233, dur: 0.1, type: 'sawtooth', vol: 0.15 });
    this.tone({ freq: 220, dur: 0.2, type: 'sawtooth', vol: 0.15, delay: 0.1 });
  }

  /** `:q`: the machine powering down. */
  quit() {
    this.tone({ freq: 660, to: 55, dur: 0.6, type: 'triangle', vol: 0.3 });
    this.noise({ dur: 0.6, vol: 0.1, freq: 5000, to: 100, filter: 'lowpass' });
  }

  // ---- music -------------------------------------------------------------

  /**
   * Start (or retune) the looping backing track.
   * @param {{ tempo?: number, intensity?: number }} options intensity 0..3
   */
  startMusic({ tempo = 110, intensity = 1 } = {}) {
    if (!this.ctx) {
      return;
    }
    if (this.music) {
      this.music.tempo = tempo;
      this.music.intensity = intensity;
      return;
    }
    this.music = {
      tempo,
      intensity,
      step: 0,
      next: this.ctx.currentTime + 0.08,
      timer: window.setInterval(() => this.scheduleMusic(), 40),
    };
  }

  stopMusic() {
    if (this.music) {
      window.clearInterval(this.music.timer);
      this.music = null;
    }
  }

  scheduleMusic() {
    const m = this.music;
    if (!m || !this.ctx) {
      return;
    }
    // If the tab slept, skip ahead instead of machine-gunning the backlog.
    if (m.next < this.ctx.currentTime - 0.2) {
      m.next = this.ctx.currentTime + 0.05;
    }
    while (m.next < this.ctx.currentTime + 0.14) {
      this.playStep(m.step, m.next, m.intensity);
      m.next += 60 / m.tempo / 4;
      m.step = (m.step + 1) % 64;
    }
  }

  playStep(step, at, intensity) {
    const bus = this.musicBus;
    const chord = PROGRESSION[Math.floor(step / 16)];
    const beat = step % 16;

    // bass: a bouncing eighth-note line
    if (beat % 2 === 0) {
      const octave = beat % 8 === 6 ? 12 : 0;
      this.tone({
        freq: midi(chord.bass + octave),
        dur: 0.16,
        type: 'sawtooth',
        vol: 0.16,
        bus,
        at,
      });
      this.tone({
        freq: midi(chord.bass - 12),
        dur: 0.2,
        type: 'sine',
        vol: 0.3,
        bus,
        at,
      });
    }
    // kick
    if (intensity >= 1 && beat % 4 === 0) {
      this.tone({
        freq: 150,
        to: 42,
        dur: 0.16,
        type: 'sine',
        vol: 0.55,
        bus,
        at,
      });
    }
    // hats and snare
    if (intensity >= 2) {
      if (beat % 4 === 2) {
        this.noise({
          dur: 0.04,
          vol: 0.09,
          freq: 9000,
          filter: 'highpass',
          bus,
          at,
        });
      }
      if (beat === 4 || beat === 12) {
        this.noise({ dur: 0.12, vol: 0.16, freq: 1800, q: 0.8, bus, at });
      }
    }
    // arpeggio
    if (
      intensity >= 1 &&
      (beat % 4 === 0 || (intensity >= 3 && beat % 2 === 1))
    ) {
      const note = chord.arp[(beat + Math.floor(step / 16)) % chord.arp.length];
      this.tone({
        freq: midi(note + 12),
        dur: 0.2,
        type: 'triangle',
        vol: 0.1,
        bus,
        at,
      });
    }
    // soft pad on the downbeat of each bar, always present
    if (beat === 0) {
      for (const note of chord.arp.slice(0, 3)) {
        this.tone({
          freq: midi(note),
          dur: 1.6,
          type: 'sine',
          vol: 0.05,
          attack: 0.3,
          bus,
          at,
        });
      }
    }
  }
}
