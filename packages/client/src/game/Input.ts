// Teclado: movimiento con repetición mientras se mantiene la tecla y un
// comando en cola para que las pulsaciones rápidas no se pierdan.
import { MOVE_COOLDOWN_MS, type PlayerCommand } from '@dungeon/shared';
import { movementBindings, type KeyScheme } from './controls';

/** Hueco de la barra de habilidades (0 a 3) de cada tecla; qué habilidad es depende de la clase. */
const SKILL_SLOTS: Record<string, number> = {
  Digit1: 0,
  Numpad1: 0,
  Space: 0,
  Digit2: 1,
  Numpad2: 1,
  Digit3: 2,
  Numpad3: 2,
  Digit4: 3,
  Numpad4: 3,
};

/** Pausa entre pasos enviados (algo mayor que el enfriamiento del servidor). */
const STEP_INTERVAL_MS = MOVE_COOLDOWN_MS + 10;
const TURN_INTERVAL_MS = 140;
const MAX_QUEUE = 3;

export interface InputCallbacks {
  isTyping(): boolean;
  focusChat(): void;
  /** M: activa o silencia el sonido. */
  toggleSound(): void;
  sendMovement(cmd: PlayerCommand): void;
  sendAction(cmd: PlayerCommand): void;
  /** Tecla de habilidad: hueco 0 a 3. */
  useSkillSlot(slot: number): void;
}

export class Input {
  private held: string[] = [];
  /** Cola corta: pulsaciones rápidas (girar + avanzar) no se pierden. */
  private queued: PlayerCommand[] = [];
  private nextAt = 0;
  private moveKeys: Record<string, PlayerCommand>;

  /** `signal`: al abortarlo deja de escuchar (la partida no llegó a empezar). */
  constructor(private readonly cb: InputCallbacks, canvas: HTMLCanvasElement, scheme: KeyScheme, signal: AbortSignal) {
    this.moveKeys = movementBindings(scheme);
    window.addEventListener('keydown', (e) => this.onKeyDown(e), { signal });
    window.addEventListener('keyup', (e) => {
      this.held = this.held.filter((k) => k !== e.code);
    }, { signal });
    window.addEventListener('blur', () => {
      this.held = [];
    }, { signal });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0) this.cb.sendAction({ type: 'INTERACT' });
    }, { signal });
  }

  setScheme(scheme: KeyScheme): void {
    this.moveKeys = movementBindings(scheme);
    this.held = [];
  }

  /** Encola un comando de movimiento (teclado o d-pad). */
  queue(cmd: PlayerCommand): void {
    if (this.queued.length >= MAX_QUEUE) this.queued.shift();
    this.queued.push(cmd);
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (this.cb.isTyping()) return;
    if (e.code === 'Enter') {
      e.preventDefault();
      this.cb.focusChat();
      return;
    }
    const move = this.moveKeys[e.code];
    if (move) {
      e.preventDefault();
      if (!e.repeat) {
        this.queue(move);
        if (!this.held.includes(e.code)) this.held.push(e.code);
      }
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyF') {
      this.cb.sendAction({ type: 'INTERACT' });
      return;
    }
    if (e.code === 'KeyM') {
      this.cb.toggleSound();
      return;
    }
    const slot = SKILL_SLOTS[e.code];
    if (slot !== undefined) {
      e.preventDefault();
      this.cb.useSkillSlot(slot);
    }
  }

  /** Llamar en cada frame. */
  update(now: number): void {
    if (this.cb.isTyping()) {
      this.held = [];
      return;
    }
    if (now < this.nextAt) return;
    let cmd = this.queued.shift() ?? null;
    if (!cmd) {
      const last = this.held[this.held.length - 1];
      cmd = last ? (this.moveKeys[last] ?? null) : null;
    }
    if (!cmd) return;
    this.cb.sendMovement(cmd);
    this.nextAt = now + (cmd.type === 'TURN' ? TURN_INTERVAL_MS : STEP_INTERVAL_MS);
  }
}
