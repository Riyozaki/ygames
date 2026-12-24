// Block 3 QA: pure audio logic + theme table integrity (no WebAudio in node).

import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { THEMES } from '../gen/themes';
import { nextGentleDelay, nextStingerDelay, pickTake, sliderToGain } from './synth';

describe('sliderToGain (audio-design: square law, silence at 0)', () => {
  it('maps endpoints exactly', () => {
    expect(sliderToGain(0)).toBe(0);
    expect(sliderToGain(1)).toBe(1);
  });

  it('squares the travel (0.5 → 0.25)', () => {
    expect(sliderToGain(0.5)).toBeCloseTo(0.25, 6);
    expect(sliderToGain(0.2)).toBeCloseTo(0.04, 6);
  });

  it('clamps out-of-range', () => {
    expect(sliderToGain(-1)).toBe(0);
    expect(sliderToGain(2)).toBe(1);
  });
});

describe('pickTake (no immediate repeats)', () => {
  it('never returns the same take twice in a row for pools > 1', () => {
    const rng = new Rng(7);
    let last = pickTake(6, -1, rng);
    for (let i = 0; i < 200; i++) {
      const next = pickTake(6, last, rng);
      expect(next).not.toBe(last);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(6);
      last = next;
    }
  });

  it('handles degenerate pools', () => {
    const rng = new Rng(3);
    expect(pickTake(0, -1, rng)).toBe(0);
    expect(pickTake(1, 0, rng)).toBe(0);
  });
});

describe('nextStingerDelay (п.24 редкие звуки, п.31 тишина)', () => {
  it('stays inside 45..130s (×1.6 for quiet zones)', () => {
    const rng = new Rng(11);
    for (let i = 0; i < 100; i++) {
      const loud = nextStingerDelay(rng, false);
      expect(loud).toBeGreaterThanOrEqual(45);
      expect(loud).toBeLessThan(130.001);
      const quiet = nextStingerDelay(rng, true);
      expect(quiet).toBeGreaterThanOrEqual(45 * 1.6 - 0.001);
      expect(quiet).toBeLessThan(130 * 1.6 + 0.001);
    }
  });

  it('quiet zones are strictly rarer on average', () => {
    const rng = new Rng(13);
    let loudSum = 0;
    let quietSum = 0;
    for (let i = 0; i < 200; i++) {
      loudSum += nextStingerDelay(rng, false);
      quietSum += nextStingerDelay(rng, true);
    }
    expect(quietSum).toBeGreaterThan(loudSum * 1.4);
  });
});

describe('nextGentleDelay (эмбиент-события: скрипы/капли)', () => {
  it('fires regularly enough to feel alive (11..34 s)', () => {
    const rng = new Rng(21);
    for (let i = 0; i < 100; i++) {
      const d = nextGentleDelay(rng);
      expect(d).toBeGreaterThanOrEqual(11);
      expect(d).toBeLessThan(34.001);
    }
  });
});

describe('theme audio table (п.25 гул по локациям, п.31 тишина)', () => {
  it('every theme declares hum/drone/quiet coherently', () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(6);
    let quietCount = 0;
    for (const t of THEMES) {
      expect(t.audio).toBeDefined();
      expect(t.audio.hum).toBeGreaterThanOrEqual(0);
      expect(t.audio.hum).toBeLessThanOrEqual(1);
      expect(t.audio.droneHz).toBeGreaterThan(0);
      expect(typeof t.audio.quiet).toBe('boolean');
      if (t.audio.quiet) {
        quietCount++;
        expect(t.audio.hum).toBeLessThan(0.15); // silence zones barely buzz
      }
    }
    expect(quietCount).toBeGreaterThanOrEqual(1); // п.31 exists
  });

  it('hum levels differ between locations (п.25 — своя атмосфера)', () => {
    const hums = THEMES.map((t) => t.audio.hum);
    expect(new Set(hums).size).toBeGreaterThanOrEqual(4);
  });
});
