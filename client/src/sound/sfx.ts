// Declare table sounds, synthesised with the Web Audio API (oscillators, noise
// buffers, gain envelopes). No audio files, no AudioWorklet, no blob:/eval, so
// the site's CSP needs no change.
//
// Note: the iOS hardware silent switch mutes Web Audio. Nothing here can
// override it; the table menu should say so.

export type SfxName =
  | 'deal'
  | 'draw'
  | 'place'
  | 'flip'
  | 'swap'
  | 'eliminate'
  | 'penalty'
  | 'yourTurn'
  | 'tick'
  | 'win'
  | 'lose';

export interface PlayOpts {
  /** Seconds from now (on the audio clock) to start this sound. */
  at?: number;
}

const STORAGE_KEY = 'declare.sound';
const MASTER_GAIN = 0.25;
const MAX_VOICES = 4;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let voices: Array<{ start: number; end: number }> = [];
let installed = false;
const listeners = new Set<() => void>();

function getCtor(): (new () => AudioContext) | null {
  const g = globalThis as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

function ensureContext(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const Ctor = getCtor();
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(ctx.destination);
    return ctx;
  } catch {
    ctx = null;
    master = null;
    return null;
  }
}

/** Create or resume the AudioContext. Call from a user gesture. Never throws. */
export function unlockAudio(): void {
  try {
    const c = ensureContext();
    if (!c) return;
    // "interrupted" is iOS-only and not in the TS lib's state union.
    const state = c.state as string;
    if (state === 'suspended' || state === 'interrupted') {
      const p = c.resume();
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    }
  } catch {
    /* ignore */
  }
}

/**
 * Adds gesture listeners that unlock audio. Safe to call repeatedly.
 * Touch `pointerdown` is not a user activation, so we listen for the events
 * that are (pointerup, touchend, click, keydown) and keep listening until the
 * context is actually running: a failed or not-yet-allowed resume() leaves
 * the listeners in place for the next gesture.
 */
export function installAudioUnlock(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const events = ['pointerup', 'touchend', 'click', 'keydown'] as const;
  const remove = () => {
    events.forEach((e) => document.removeEventListener(e, handler, true));
    installed = false;
  };
  const handler = () => {
    unlockAudio();
    const c = ensureContext();
    if (!c) return remove(); // no Web Audio: nothing to unlock
    const check = () => {
      if ((c.state as string) === 'running') remove();
    };
    if ((c.state as string) === 'running') return remove();
    // resume() settles asynchronously; re-check once it has.
    try {
      const p = c.resume();
      if (p && typeof p.then === 'function') p.then(check, () => undefined);
    } catch {
      /* ignore */
    }
  };
  events.forEach((e) => document.addEventListener(e, handler, true));
}

// ---- mute ----

function readMuted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'off';
  } catch {
    return false;
  }
}

export function isMuted(): boolean {
  return readMuted();
}

export function setMuted(muted: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, muted ? 'off' : 'on');
  } catch {
    /* storage unavailable: still notify */
  }
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      /* ignore */
    }
  });
}

export function subscribeMuted(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

// ---- synthesis helpers ----

interface Tone {
  type?: OscillatorType;
  f0: number;
  f1?: number;
  delay?: number;
  dur: number;
  gain?: number;
  attack?: number;
}

function tone(c: AudioContext, out: AudioNode, t0: number, o: Tone): number {
  const start = t0 + (o.delay ?? 0);
  const end = start + o.dur;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f0, start);
  if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(o.f1, end);
  const peak = o.gain ?? 0.5;
  const attack = Math.min(o.attack ?? 0.008, o.dur / 2);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.linearRampToValueAtTime(peak, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(g);
  g.connect(out);
  osc.start(start);
  osc.stop(end + 0.02);
  return end;
}

interface Noise {
  delay?: number;
  dur: number;
  gain?: number;
  filter?: BiquadFilterType;
  f0: number;
  f1?: number;
  q?: number;
}

function getNoise(c: AudioContext): AudioBuffer {
  if (noiseBuf) return noiseBuf;
  const len = Math.max(1, Math.floor(c.sampleRate * 0.5));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  noiseBuf = buf;
  return buf;
}

function noise(c: AudioContext, out: AudioNode, t0: number, o: Noise): number {
  const start = t0 + (o.delay ?? 0);
  const end = start + o.dur;
  const src = c.createBufferSource();
  src.buffer = getNoise(c);
  const f = c.createBiquadFilter();
  f.type = o.filter ?? 'bandpass';
  f.frequency.setValueAtTime(o.f0, start);
  if (o.f1 && o.f1 !== o.f0) f.frequency.exponentialRampToValueAtTime(o.f1, end);
  f.Q.value = o.q ?? 1;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.linearRampToValueAtTime(o.gain ?? 0.4, start + Math.min(0.01, o.dur / 2));
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  src.connect(f);
  f.connect(g);
  g.connect(out);
  src.start(start);
  src.stop(end + 0.02);
  return end;
}

// Note frequencies (Hz).
const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, A4 = 440, D5 = 587.33;

type Recipe = (c: AudioContext, out: AudioNode, t: number) => number;

const RECIPES: Record<SfxName, Recipe> = {
  // Soft card-on-felt tick.
  deal: (c, o, t) =>
    Math.max(
      noise(c, o, t, { dur: 0.07, f0: 2600, f1: 1800, q: 1.2, gain: 0.35 }),
      tone(c, o, t, { type: 'triangle', f0: 380, f1: 260, dur: 0.06, gain: 0.18 }),
    ),
  // Short swish rising.
  draw: (c, o, t) =>
    Math.max(
      noise(c, o, t, { dur: 0.16, f0: 900, f1: 3200, q: 0.9, gain: 0.32 }),
      tone(c, o, t, { type: 'sine', f0: 330, f1: 440, dur: 0.12, gain: 0.12 }),
    ),
  // Low thump with a papery slap.
  place: (c, o, t) =>
    Math.max(
      tone(c, o, t, { type: 'sine', f0: 210, f1: 110, dur: 0.14, gain: 0.5 }),
      noise(c, o, t, { dur: 0.08, f0: 1800, q: 0.8, gain: 0.25 }),
    ),
  // Quick up-chirp flick.
  flip: (c, o, t) =>
    Math.max(
      noise(c, o, t, { dur: 0.09, f0: 3400, f1: 1600, q: 1.5, gain: 0.25 }),
      tone(c, o, t, { type: 'triangle', f0: 520, f1: 880, dur: 0.1, gain: 0.2 }),
    ),
  // Two-note whoosh, one up one down.
  swap: (c, o, t) =>
    Math.max(
      noise(c, o, t, { dur: 0.3, f0: 600, f1: 2400, q: 0.8, gain: 0.26 }),
      tone(c, o, t, { type: 'sine', f0: 392, f1: 523, dur: 0.14, gain: 0.2 }),
      tone(c, o, t, { type: 'sine', f0: 523, f1: 392, delay: 0.15, dur: 0.15, gain: 0.2 }),
    ),
  // Bright two-note pop up.
  eliminate: (c, o, t) =>
    Math.max(
      tone(c, o, t, { type: 'triangle', f0: G5, dur: 0.1, gain: 0.35 }),
      tone(c, o, t, { type: 'triangle', f0: C6, delay: 0.08, dur: 0.2, gain: 0.35 }),
      noise(c, o, t, { dur: 0.05, f0: 4200, q: 1, gain: 0.15 }),
    ),
  // Low descending buzz, not harsh.
  penalty: (c, o, t) =>
    Math.max(
      tone(c, o, t, { type: 'sawtooth', f0: 220, f1: 130, dur: 0.32, gain: 0.2 }),
      tone(c, o, t, { type: 'sine', f0: 110, f1: 70, dur: 0.34, gain: 0.3 }),
    ),
  // Gentle two-note ping.
  yourTurn: (c, o, t) =>
    Math.max(
      tone(c, o, t, { type: 'sine', f0: E5, dur: 0.22, gain: 0.4, attack: 0.01 }),
      tone(c, o, t, { type: 'sine', f0: A4 * 2, delay: 0.12, dur: 0.28, gain: 0.35, attack: 0.01 }),
    ),
  // Dry woodblock tick.
  tick: (c, o, t) =>
    tone(c, o, t, { type: 'square', f0: 1500, f1: 1100, dur: 0.04, gain: 0.14, attack: 0.002 }),
  // Rising major arpeggio with a held top note.
  win: (c, o, t) =>
    Math.max(
      tone(c, o, t, { type: 'triangle', f0: C5, dur: 0.22, gain: 0.35 }),
      tone(c, o, t, { type: 'triangle', f0: E5, delay: 0.14, dur: 0.22, gain: 0.35 }),
      tone(c, o, t, { type: 'triangle', f0: G5, delay: 0.28, dur: 0.22, gain: 0.35 }),
      tone(c, o, t, { type: 'triangle', f0: C6, delay: 0.42, dur: 0.7, gain: 0.4, attack: 0.02 }),
      tone(c, o, t, { type: 'sine', f0: C5, delay: 0.42, dur: 0.7, gain: 0.2, attack: 0.02 }),
    ),
  // Soft falling minor line.
  lose: (c, o, t) =>
    Math.max(
      tone(c, o, t, { type: 'triangle', f0: G5, dur: 0.26, gain: 0.3 }),
      tone(c, o, t, { type: 'triangle', f0: D5, delay: 0.2, dur: 0.3, gain: 0.3 }),
      tone(c, o, t, { type: 'triangle', f0: 294, delay: 0.42, dur: 0.7, gain: 0.3, attack: 0.02 }),
    ),
};

/** Play a named sound. Never throws; silent when muted, unavailable or blocked. */
export function playSfx(name: SfxName, opts: PlayOpts = {}): void {
  try {
    if (isMuted()) return;
    if (typeof document !== 'undefined' && document.hidden && name !== 'yourTurn') return;
    const recipe = RECIPES[name];
    if (!recipe) return;
    const c = ensureContext();
    if (!c || !master) return;

    const state = c.state as string;
    if (state !== 'running') {
      // Needs a gesture (or iOS interrupted). Try to resume; skip this sound
      // rather than queueing it to burst out later.
      unlockAudio();
      return;
    }

    const now = c.currentTime;
    const start = now + Math.max(0, opts.at ?? 0);
    voices = voices.filter((v) => v.end > now);
    const overlapping = voices.filter((v) => v.start <= start && v.end > start).length;
    if (overlapping >= MAX_VOICES) return;

    const end = recipe(c, master, start);
    voices.push({ start, end });
  } catch {
    /* never throw from sound */
  }
}

/** Test helper: forget the context and all module state. */
export function __resetSfxForTests(): void {
  ctx = null;
  master = null;
  noiseBuf = null;
  voices = [];
  installed = false;
  listeners.clear();
}
