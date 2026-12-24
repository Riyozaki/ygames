import { describe, expect, it } from 'vitest';
import { MapData } from './mapdata';

describe('MapData', () => {
  it('auto mode reveals around the player', () => {
    const m = new MapData(20, 10, 'auto');
    m.revealAround(5, 5, 2);
    expect(m.visible(5, 5)).toBe(true);
    expect(m.visible(5, 7)).toBe(true); // within radius
    expect(m.visible(5, 8)).toBe(false); // outside radius
    expect(m.visible(0, 0)).toBe(false);
  });

  it('manual (hard) mode does NOT auto-reveal — only record()', () => {
    const m = new MapData(20, 10, 'manual');
    m.revealAround(5, 5, 3);
    expect(m.visible(5, 5)).toBe(false);
    const n = m.record(5, 5, 4);
    expect(n).toBe(49); // circle r=4 over a 11x11 grid
    expect(m.visible(5, 5)).toBe(true);
    expect(m.visible(5, 9)).toBe(true); // within record radius
    expect(m.visible(15, 5)).toBe(false);
  });

  it('record is idempotent (returns newly revealed count)', () => {
    const m = new MapData(20, 10, 'manual');
    const first = m.record(5, 5, 3);
    const second = m.record(5, 5, 3);
    expect(second).toBe(0);
    expect(first).toBeGreaterThan(0);
  });

  it('clamps at grid borders', () => {
    const m = new MapData(8, 6, 'auto');
    m.revealAround(0, 0, 3);
    expect(m.visible(0, 0)).toBe(true);
    expect(m.visible(-1, 0)).toBe(false);
    expect(m.visible(7, 5)).toBe(false);
  });

  it('serialize roundtrip preserves state', () => {
    const a = new MapData(20, 10, 'auto');
    a.revealAround(5, 5, 2);
    const json = a.toJSON();
    const b = MapData.fromJSON(json, 20, 10, 'auto');
    expect(b.visible(5, 5)).toBe(true);
    expect(b.visible(0, 0)).toBe(false);
  });

  it('knownZones reports zones with any walked cell', () => {
    const m = new MapData(10, 10, 'auto');
    m.revealAround(2, 2, 1);
    const zones = m.knownZones((x) => (x < 5 ? 0 : 1));
    expect(zones.has(0)).toBe(true);
    expect(zones.has(1)).toBe(false);
  });
});
