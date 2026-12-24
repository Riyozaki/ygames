// Click-to-lock overlay + crosshair visibility.

import { Input } from '../player/input';

export class Overlay {
  constructor(input: Input) {
    const el = document.getElementById('lock-overlay');
    if (!el) throw new Error('#lock-overlay missing');

    el.addEventListener('click', () => input.requestLock());

    input.onLockChange = (locked: boolean) => {
      el.classList.toggle('hidden', locked);
      document.body.classList.toggle('locked', locked);
    };
  }
}
