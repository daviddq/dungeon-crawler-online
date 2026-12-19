// Menu animations: whatever the player picks in ⚙ and, if they have not chosen,
// what their system asks for (on Windows, “Animation effects”). The CSS reads it
// from `data-motion` on <html>; the map and the bubble, from `motionOn()`.
const KEY = 'dungeon.motion';
const system = window.matchMedia('(prefers-reduced-motion: reduce)');
const listeners: (() => void)[] = [];
let chosen = read();

function read(): boolean | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'on' ? true : v === 'off' ? false : null;
  } catch {
    return null;
  }
}

export const motionOn = (): boolean => chosen ?? !system.matches;

export function setMotion(on: boolean): void {
  chosen = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* no storage: this session only */
  }
  apply();
}

export function onMotionChange(cb: () => void): void {
  listeners.push(cb);
}

function apply(): void {
  document.documentElement.dataset.motion = motionOn() ? 'on' : 'off';
  for (const cb of listeners) cb();
}
system.addEventListener('change', apply);
apply();
