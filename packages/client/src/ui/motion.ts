// Animaciones del menú: lo que elija el jugador en ⚙ y, si no ha elegido, lo que
// pida su sistema (en Windows, «Efectos de animación»). El CSS lo lee de
// `data-motion` en <html>; el mapa y el globo, de `motionOn()`.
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
    /* sin almacenamiento: solo esta sesión */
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
