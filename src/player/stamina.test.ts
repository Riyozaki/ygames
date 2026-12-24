import { describe, expect, it } from 'vitest';
import { DEFAULT_STAMINA, Stamina } from './stamina';

describe('Stamina', () => {
  it('starts full', () => {
    const s = new Stamina();
    expect(s.value).toBe(DEFAULT_STAMINA.max);
    expect(s.canSprint).toBe(true);
    expect(s.exhausted).toBe(false);
  });

  it('drains while sprinting', () => {
    const s = new Stamina();
    s.update(1, true);
    expect(s.value).toBeCloseTo(DEFAULT_STAMINA.max - DEFAULT_STAMINA.drainPerSec, 10);
  });

  it('does not regen during the delay after sprint', () => {
    const s = new Stamina();
    s.update(1, true); // drain 14 → 86
    const afterDrain = s.value;
    s.update(1.0, false); // inside regenDelay (1.4s)
    expect(s.value).toBe(afterDrain);
    s.update(0.5, false); // total idle 1.5s > delay → regen kicks in
    expect(s.value).toBeGreaterThan(afterDrain);
  });

  it('latches exhausted at zero and blocks sprint', () => {
    const s = new Stamina();
    for (let i = 0; i < 30 && !s.exhausted; i++) s.update(1, true);
    expect(s.value).toBe(0);
    expect(s.exhausted).toBe(true);
    expect(s.canSprint).toBe(false);
    expect(s.speedMultiplier()).toBeLessThan(1);
  });

  it('recovers only above recoverAt (hysteresis)', () => {
    const s = new Stamina();
    s.set(0.4);
    s.update(0.1, false);
    expect(s.exhausted).toBe(true);
    // regen to just below recoverAt — still exhausted
    s.set(DEFAULT_STAMINA.recoverAt - 1);
    expect(s.exhausted).toBe(true);
    s.set(DEFAULT_STAMINA.recoverAt);
    expect(s.exhausted).toBe(false);
    expect(s.canSprint).toBe(true);
    expect(s.speedMultiplier()).toBe(1);
  });

  it('set() clamps to [0, max]', () => {
    const s = new Stamina();
    s.set(9999);
    expect(s.value).toBe(DEFAULT_STAMINA.max);
    s.set(-5);
    expect(s.value).toBe(0);
  });

  it('reset() restores full stamina', () => {
    const s = new Stamina();
    for (let i = 0; i < 30; i++) s.update(1, true);
    s.reset();
    expect(s.value).toBe(DEFAULT_STAMINA.max);
    expect(s.exhausted).toBe(false);
  });

  it('ignores non-positive dt', () => {
    const s = new Stamina();
    s.update(0, true);
    s.update(-1, true);
    expect(s.value).toBe(DEFAULT_STAMINA.max);
  });
});
