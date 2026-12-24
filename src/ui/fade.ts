// Fullscreen fade — used for the rare sharp transition (п.3: резкие редко)
// and for death/checkpoint returns later (п.41).

export class Fade {
  private readonly el: HTMLDivElement;

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'fade';
    document.body.appendChild(this.el);
  }

  /** fade to black, resolves when done */
  toBlack(ms = 600): Promise<void> {
    return this.transition(1, ms);
  }

  /** fade from black, resolves when done */
  toClear(ms = 600): Promise<void> {
    return this.transition(0, ms);
  }

  private transition(target: number, ms: number): Promise<void> {
    this.el.style.transition = `opacity ${ms}ms ease`;
    this.el.style.opacity = String(target);
    return new Promise((resolve) => window.setTimeout(resolve, ms + 30));
  }
}
