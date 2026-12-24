// Stamina as a pure state machine — drives sprint and (later) the layered
// degradation conductor (QUESTIONS.md N1). Unit-tested.

export interface StaminaConfig {
  max: number;
  drainPerSec: number;
  regenPerSec: number;
  /** pause before regen starts after letting go of sprint */
  regenDelay: number;
  /** hitting this value latches the exhausted state */
  exhaustedAt: number;
  /** exhausted clears only above this value (hysteresis) */
  recoverAt: number;
}

export const DEFAULT_STAMINA: StaminaConfig = {
  max: 100,
  drainPerSec: 14,
  regenPerSec: 11,
  regenDelay: 1.4,
  exhaustedAt: 0.5,
  recoverAt: 30,
};

export class Stamina {
  readonly cfg: StaminaConfig;
  value: number;
  private sinceSprint = Number.POSITIVE_INFINITY;
  private _exhausted = false;

  constructor(cfg: StaminaConfig = DEFAULT_STAMINA) {
    this.cfg = cfg;
    this.value = cfg.max;
  }

  get exhausted(): boolean {
    return this._exhausted;
  }

  get canSprint(): boolean {
    return !this._exhausted && this.value > 1;
  }

  /** 0..1 */
  get normalized(): number {
    return this.value / this.cfg.max;
  }

  update(dt: number, sprinting: boolean): void {
    if (dt <= 0) return;
    if (sprinting) {
      this.value = Math.max(0, this.value - this.cfg.drainPerSec * dt);
      this.sinceSprint = 0;
    } else {
      this.sinceSprint += dt;
      if (this.sinceSprint >= this.cfg.regenDelay) {
        this.value = Math.min(this.cfg.max, this.value + this.cfg.regenPerSec * dt);
      }
    }

    if (!this._exhausted && this.value <= this.cfg.exhaustedAt) this._exhausted = true;
    if (this._exhausted && this.value >= this.cfg.recoverAt) this._exhausted = false;
  }

  /** walk speed multiplier while exhausted */
  speedMultiplier(): number {
    return this._exhausted ? 0.82 : 1;
  }

  set(v: number): void {
    this.value = Math.max(0, Math.min(this.cfg.max, v));
    // same hysteresis rules as update(): latch low, clear only at recoverAt
    if (this.value <= this.cfg.exhaustedAt) this._exhausted = true;
    else if (this.value >= this.cfg.recoverAt) this._exhausted = false;
  }

  reset(): void {
    this.value = this.cfg.max;
    this._exhausted = false;
    this.sinceSprint = Number.POSITIVE_INFINITY;
  }
}
