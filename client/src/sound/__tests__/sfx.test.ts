import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as sfx from '../sfx';

interface FakeNode {
  connect: ReturnType<typeof vi.fn>;
  [k: string]: unknown;
}

let instances: FakeCtx[] = [];
let startCalls: number[] = [];

class FakeCtx {
  static startState = 'running';
  static resumeWorks = true;
  state = FakeCtx.startState;
  currentTime = 10;
  sampleRate = 8000;
  destination = {};
  resume = vi.fn(() => {
    if (FakeCtx.resumeWorks) this.state = 'running';
    return Promise.resolve();
  });
  constructor() {
    instances.push(this);
  }
  private param() {
    return {
      value: 0,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    };
  }
  createGain() {
    return { gain: this.param(), connect: vi.fn() } as FakeNode;
  }
  createOscillator() {
    return {
      type: 'sine',
      frequency: this.param(),
      connect: vi.fn(),
      start: vi.fn((t: number) => startCalls.push(t)),
      stop: vi.fn(),
    } as FakeNode;
  }
  createBiquadFilter() {
    return { type: 'bandpass', frequency: this.param(), Q: { value: 0 }, connect: vi.fn() } as FakeNode;
  }
  createBuffer(_ch: number, len: number) {
    return { getChannelData: () => new Float32Array(len) };
  }
  createBufferSource() {
    return {
      buffer: null,
      connect: vi.fn(),
      start: vi.fn((t: number) => startCalls.push(t)),
      stop: vi.fn(),
    } as FakeNode;
  }
}

function setHidden(h: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
}

beforeEach(() => {
  instances = [];
  startCalls = [];
  localStorage.clear();
  sfx.__resetSfxForTests();
  setHidden(false);
  (globalThis as Record<string, unknown>).AudioContext = FakeCtx;
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).AudioContext;
  setHidden(false);
});

describe('mute', () => {
  it('defaults to on (not muted)', () => {
    expect(sfx.isMuted()).toBe(false);
  });
  it('persists in localStorage as "on"/"off" and notifies subscribers', () => {
    const cb = vi.fn();
    const off = sfx.subscribeMuted(cb);
    sfx.setMuted(true);
    expect(localStorage.getItem('declare.sound')).toBe('off');
    expect(sfx.isMuted()).toBe(true);
    sfx.setMuted(false);
    expect(localStorage.getItem('declare.sound')).toBe('on');
    expect(cb).toHaveBeenCalledTimes(2);
    off();
    sfx.setMuted(true);
    expect(cb).toHaveBeenCalledTimes(2);
  });
  it('plays nothing while muted', () => {
    sfx.unlockAudio();
    sfx.setMuted(true);
    sfx.playSfx('draw');
    expect(startCalls).toHaveLength(0);
  });
});

describe('unlock', () => {
  it('creates the context lazily and resumes a suspended one', () => {
    expect(instances).toHaveLength(0);
    sfx.unlockAudio();
    expect(instances).toHaveLength(1);
    instances[0].state = 'suspended';
    sfx.unlockAudio();
    expect(instances[0].resume).toHaveBeenCalledTimes(1);
  });
  it('resumes an iOS "interrupted" context', () => {
    sfx.unlockAudio();
    instances[0].state = 'interrupted';
    sfx.unlockAudio();
    expect(instances[0].resume).toHaveBeenCalledTimes(1);
  });
  it('does not play while suspended, but tries to resume', () => {
    sfx.unlockAudio();
    instances[0].state = 'suspended';
    sfx.playSfx('draw');
    expect(startCalls).toHaveLength(0);
    expect(instances[0].resume).toHaveBeenCalled();
  });
  it('installAudioUnlock unlocks on a real activation gesture, not touch pointerdown', () => {
    sfx.installAudioUnlock();
    expect(instances).toHaveLength(0);
    document.dispatchEvent(new Event('pointerdown'));
    expect(instances).toHaveLength(0);
    document.dispatchEvent(new Event('pointerup'));
    expect(instances).toHaveLength(1);
  });
  it('installAudioUnlock keeps listening until the context is running', async () => {
    // Browser refuses the first resume: the context stays suspended
    FakeCtx.startState = 'suspended';
    FakeCtx.resumeWorks = false;
    try {
      sfx.installAudioUnlock();
      document.dispatchEvent(new Event('touchend'));
      const ctx = instances[0];
      await Promise.resolve(); await Promise.resolve();
      expect(ctx.state).toBe('suspended');
      // A later gesture tries again, and once it works the listeners go away
      FakeCtx.resumeWorks = true;
      const before = ctx.resume.mock.calls.length;
      document.dispatchEvent(new Event('click'));
      expect(ctx.resume.mock.calls.length).toBeGreaterThan(before);
      await Promise.resolve(); await Promise.resolve();
      expect(ctx.state).toBe('running');
      const after = ctx.resume.mock.calls.length;
      document.dispatchEvent(new Event('keydown'));
      expect(ctx.resume.mock.calls.length).toBe(after);
    } finally {
      FakeCtx.startState = 'running';
      FakeCtx.resumeWorks = true;
    }
  });
});

describe('playback', () => {
  it('caps concurrent voices at 4', () => {
    sfx.unlockAudio();
    for (let i = 0; i < 8; i++) sfx.playSfx('place');
    // place = 1 oscillator + 1 noise source per voice
    expect(startCalls).toHaveLength(4 * 2);
  });
  it('allows staggered voices that do not overlap', () => {
    sfx.unlockAudio();
    for (let i = 0; i < 8; i++) sfx.playSfx('tick', { at: i * 0.2 });
    expect(startCalls).toHaveLength(8);
  });
  it('passes the at offset to start()', () => {
    sfx.unlockAudio();
    sfx.playSfx('tick', { at: 0.5 });
    expect(startCalls[0]).toBeCloseTo(10.5);
  });
  it('plays only yourTurn while the tab is hidden', () => {
    sfx.unlockAudio();
    setHidden(true);
    sfx.playSfx('draw');
    sfx.playSfx('win');
    expect(startCalls).toHaveLength(0);
    sfx.playSfx('yourTurn');
    expect(startCalls.length).toBeGreaterThan(0);
  });
  it('plays every named sound without throwing', () => {
    sfx.unlockAudio();
    const names = ['deal', 'draw', 'place', 'flip', 'swap', 'eliminate', 'penalty', 'yourTurn', 'tick', 'win', 'lose'] as const;
    for (const n of names) {
      instances[0].currentTime += 5;
      const before = startCalls.length;
      expect(() => sfx.playSfx(n)).not.toThrow();
      expect(startCalls.length).toBeGreaterThan(before);
    }
  });
});

describe('unavailable AudioContext', () => {
  it('is a silent no-op', () => {
    delete (globalThis as Record<string, unknown>).AudioContext;
    expect(() => {
      sfx.unlockAudio();
      sfx.playSfx('draw');
      sfx.playSfx('yourTurn', { at: 1 });
    }).not.toThrow();
    expect(instances).toHaveLength(0);
  });
  it('swallows a throwing constructor', () => {
    (globalThis as Record<string, unknown>).AudioContext = function () {
      throw new Error('nope');
    };
    expect(() => sfx.playSfx('draw')).not.toThrow();
  });
});
