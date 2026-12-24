import { describe, expect, it } from 'vitest';
import { Rng, hashString, mulberry32 } from './rng';

describe('mulberry32', () => {
  it('is deterministic for the same seed', () => {
    const a = mulberry32(1234);
    const b = mulberry32(1234);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });

  it('produces different streams for different seeds', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    const seqA = Array.from({ length: 10 }, a);
    const seqB = Array.from({ length: 10 }, b);
    expect(seqA).not.toEqual(seqB);
  });

  it('stays in [0, 1)', () => {
    const r = mulberry32(99);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('hashString', () => {
  it('is stable and non-trivial', () => {
    expect(hashString('level-0')).toBe(hashString('level-0'));
    expect(hashString('level-0')).not.toBe(hashString('level-1'));
    expect(hashString('')).toBe(2166136261);
  });
});

describe('Rng', () => {
  it('accepts string seeds deterministically', () => {
    const a = new Rng('психованный-сид');
    const b = new Rng('психованный-сид');
    expect([a.float(), a.float(), a.float()]).toEqual([b.float(), b.float(), b.float()]);
  });

  it('int() stays within inclusive bounds', () => {
    const r = new Rng(7);
    for (let i = 0; i < 500; i++) {
      const v = r.int(3, 9);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(9);
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  it('range() stays within bounds', () => {
    const r = new Rng(11);
    for (let i = 0; i < 500; i++) {
      const v = r.range(-2.5, 4.5);
      expect(v).toBeGreaterThanOrEqual(-2.5);
      expect(v).toBeLessThan(4.5);
    }
  });

  it('pick() returns an element of the array', () => {
    const r = new Rng(5);
    const arr = ['a', 'b', 'c'];
    for (let i = 0; i < 100; i++) expect(arr).toContain(r.pick(arr));
  });

  it('shuffle() preserves elements', () => {
    const r = new Rng(42);
    const src = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = r.shuffle(src);
    expect(out).toHaveLength(src.length);
    expect([...out].sort((x, y) => x - y)).toEqual(src);
    expect(src).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); // input untouched
  });

  it('chance() roughly respects its probability', () => {
    const r = new Rng(1);
    let hits = 0;
    for (let i = 0; i < 10000; i++) if (r.chance(0.3)) hits++;
    expect(hits).toBeGreaterThan(2600);
    expect(hits).toBeLessThan(3400);
  });
});
