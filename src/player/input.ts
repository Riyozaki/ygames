// Keyboard + pointer-lock mouse input. Pure state; the controller reads it.

export class Input {
  readonly keys = new Set<string>();
  locked = false;
  /** when true (debug console open) key/mouse input is swallowed */
  capture = false;
  onLockChange: ((locked: boolean) => void) | null = null;

  private mouseDX = 0;
  private mouseDY = 0;
  private readonly canvas: HTMLElement;

  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    canvas.addEventListener('mousemove', this.onMouseMove);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.capture) return;
    this.keys.add(e.code);
    if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.locked || this.capture) return;
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };

  private onPointerLockChange = (): void => {
    this.locked = document.pointerLockElement === this.canvas;
    if (!this.locked) this.keys.clear();
    this.onLockChange?.(this.locked);
  };

  down(code: string): boolean {
    return this.keys.has(code);
  }

  /** any sprint key */
  get sprinting(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  requestLock(): void {
    void this.canvas.requestPointerLock();
  }

  exitLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** consume accumulated mouse delta since last call */
  consumeMouse(): { dx: number; dy: number } {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }
}
