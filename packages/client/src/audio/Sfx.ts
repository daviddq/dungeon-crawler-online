// Sonido procedural con Web Audio: todo se sintetiza en el navegador (ruido
// filtrado y osciladores con envolvente), sin archivos que descargar.
// Los sonidos con posición se atenúan con la distancia y se panoramizan según
// hacia dónde mira el jugador.
import { DIR_VECTORS, type Direction, type DungeonMap, type EnemyType } from '@dungeon/shared';

const MUTE_KEY = 'dungeon.muted';
/** Más allá de esta distancia (casillas) no se oye nada. */
const MAX_HEAR_TILES = 11;

export interface Pos {
  x: number;
  y: number;
}

interface ToneOpts {
  type?: OscillatorType;
  f0: number;
  f1?: number;
  dur: number;
  gain: number;
  attack?: number;
  delay?: number;
  /** Filtro paso bajo opcional (Hz). */
  lowpass?: number;
}

interface NoiseOpts {
  dur: number;
  gain: number;
  filter?: BiquadFilterType;
  f0?: number;
  f1?: number;
  q?: number;
  attack?: number;
  delay?: number;
}

/** Peso de las pisadas de cada enemigo (y si suenan a hueso). */
const ENEMY_STEP: Record<EnemyType, number> = { SKELETON: 0.7, RAT: 0.35, OGRE: 1.6, CULTIST: 0.8 };

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private listener: { x: number; y: number; facing: Direction } = { x: 0, y: 0, facing: 'N' };
  private positions = new Map<string, Pos>();
  private torches: Pos[] = [];
  private nextDrip = 0;
  private nextCrackle = 0;
  muted: boolean;

  constructor() {
    this.muted = localStorage.getItem(MUTE_KEY) === '1';
    // Los navegadores solo dejan arrancar el audio tras un gesto del usuario.
    const resume = () => this.resumeAudio();
    window.addEventListener('pointerdown', resume);
    window.addEventListener('keydown', resume);
  }

  private resumeAudio(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
      this.noiseBuf = this.makeNoise();
      this.startAmbience();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  /** Posiciones de palancas, placas, puertas, cofres, objetos y antorchas. */
  setMap(map: DungeonMap): void {
    this.positions.clear();
    this.torches = [];
    for (const row of map.tiles) {
      for (const t of row) {
        if (t.wall?.leverId) this.positions.set(t.wall.leverId, { x: t.x, y: t.y });
        if (t.wall?.hasTorch) this.torches.push({ x: t.x, y: t.y });
        if (t.floor?.plateId) this.positions.set(t.floor.plateId, { x: t.x, y: t.y });
      }
    }
    for (const d of map.doors.values()) this.positions.set(d.id, { x: d.x, y: d.y });
    for (const c of map.chests.values()) this.positions.set(c.id, { x: c.x, y: c.y });
    for (const it of map.items.values()) this.positions.set(it.id, { x: it.x, y: it.y });
  }

  posOf(id: string): Pos | undefined {
    return this.positions.get(id);
  }

  setListener(x: number, y: number, facing: Direction): void {
    this.listener = { x, y, facing };
  }

  // ------------------------------------------------------------ primitivas
  private makeNoise(): AudioBuffer {
    const ctx = this.ctx as AudioContext;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** Salida para un sonido en `at` (o sin posición). null si está demasiado lejos o no hay audio. */
  private out(at?: Pos): AudioNode | null {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return null;
    if (!at) return this.master;
    const rx = at.x - this.listener.x;
    const ry = at.y - this.listener.y;
    const d = Math.hypot(rx, ry);
    if (d > MAX_HEAR_TILES) return null;
    const gain = ctx.createGain();
    gain.gain.value = 1 / (1 + 0.3 * d * d);
    const f = DIR_VECTORS[this.listener.facing];
    // Derecha del oyente: el vector de mirada girado 90° (y crece hacia el sur).
    const pan = d < 0.5 ? 0 : Math.max(-1, Math.min(1, (rx * -f.dy + ry * f.dx) / d)) * 0.8;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    gain.connect(panner).connect(this.master);
    return gain;
  }

  private tone(out: AudioNode, o: ToneOpts): void {
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + o.dur);
    const env = ctx.createGain();
    const attack = o.attack ?? 0.005;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(o.gain, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    let node: AudioNode = osc;
    if (o.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = o.lowpass;
      node = node.connect(lp);
    }
    node.connect(env).connect(out);
    osc.start(t);
    osc.stop(t + o.dur + 0.05);
  }

  private noise(out: AudioNode, o: NoiseOpts): void {
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter ?? 'lowpass';
    filter.frequency.setValueAtTime(o.f0 ?? 1000, t);
    if (o.f1 !== undefined) filter.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    filter.Q.value = o.q ?? 0.7;
    const env = ctx.createGain();
    const attack = o.attack ?? 0.004;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(o.gain, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(filter).connect(env).connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + o.dur + 0.05);
  }

  // ------------------------------------------------------------ ambiente
  private startAmbience(): void {
    const ctx = this.ctx as AudioContext;
    const amb = ctx.createGain();
    amb.gain.value = 0.05;
    amb.connect(this.master as GainNode);
    // Zumbido grave de la roca: dos senos casi iguales que baten despacio.
    for (const f of [55, 55.6, 110.3]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = f > 100 ? 0.25 : 0.5;
      osc.connect(g).connect(amb);
      osc.start();
    }
    // Corriente de aire: ruido muy filtrado que sube y baja.
    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuf;
    air.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    const g = ctx.createGain();
    g.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.35;
    lfo.connect(lfoGain).connect(g.gain);
    air.connect(lp).connect(g).connect(amb);
    air.start();
    lfo.start();
  }

  /** Llamar en cada frame: goteos al azar y el chisporroteo de las antorchas cercanas. */
  update(nowMs: number): void {
    if (!this.ctx || this.muted) return;
    if (nowMs >= this.nextDrip) {
      this.nextDrip = nowMs + 3000 + Math.random() * 7000;
      const at = { x: this.listener.x + (Math.random() * 8 - 4), y: this.listener.y + (Math.random() * 8 - 4) };
      const out = this.out(at);
      if (out) {
        const f = 1400 + Math.random() * 1400;
        this.tone(out, { f0: f, f1: f * 0.45, dur: 0.12, gain: 0.07 });
        if (Math.random() < 0.5) this.tone(out, { f0: f * 1.2, f1: f * 0.6, dur: 0.08, gain: 0.03, delay: 0.09 });
      }
    }
    if (nowMs >= this.nextCrackle) {
      this.nextCrackle = nowMs + 70 + Math.random() * 260;
      let best: Pos | null = null;
      let bestD = Infinity;
      for (const t of this.torches) {
        const d = Math.hypot(t.x - this.listener.x, t.y - this.listener.y);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      if (best && bestD < 4) {
        const out = this.out(best);
        if (out) this.noise(out, { dur: 0.02 + Math.random() * 0.03, gain: 0.05 + Math.random() * 0.08, filter: 'bandpass', f0: 1500 + Math.random() * 2500, q: 2 });
      }
    }
  }

  // ------------------------------------------------------------ sonidos
  /** Pisada; `weight` 1 = jugador, más = más pesado. */
  step(at?: Pos, weight = 1): void {
    const out = this.out(at);
    if (!out) return;
    this.noise(out, { dur: 0.13, gain: 0.3 * weight, filter: 'lowpass', f0: 380 / Math.sqrt(weight), f1: 120 });
    this.tone(out, { f0: 95 / weight, f1: 50 / weight, dur: 0.09, gain: 0.22 * weight });
  }

  enemyStep(type: EnemyType, at: Pos): void {
    const out = this.out(at);
    if (!out) return;
    if (type === 'RAT') {
      for (let i = 0; i < 3; i++) this.noise(out, { dur: 0.025, gain: 0.08, filter: 'highpass', f0: 3000, delay: i * 0.05 });
      return;
    }
    if (type === 'SKELETON') this.noise(out, { dur: 0.04, gain: 0.12, filter: 'bandpass', f0: 2200, q: 3, delay: 0.03 });
    this.step(at, ENEMY_STEP[type]);
  }

  bump(): void {
    const out = this.out();
    if (!out) return;
    this.tone(out, { f0: 75, f1: 40, dur: 0.2, gain: 0.5 });
    this.noise(out, { dur: 0.1, gain: 0.25, filter: 'lowpass', f0: 500 });
  }

  swing(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.noise(out, { dur: 0.24, gain: 0.3, filter: 'bandpass', f0: 350, f1: 2600, q: 1.4, attack: 0.06 });
  }

  hit(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.noise(out, { dur: 0.16, gain: 0.5, filter: 'lowpass', f0: 1600, f1: 250 });
    this.tone(out, { f0: 130, f1: 55, dur: 0.14, gain: 0.45 });
  }

  clang(at?: Pos, gain = 1): void {
    const out = this.out(at);
    if (!out) return;
    for (const [f, g] of [[520, 0.12], [1340, 0.09], [2210, 0.06], [3170, 0.04]] as const) {
      this.tone(out, { type: 'triangle', f0: f, dur: 0.7, gain: g * gain });
    }
    this.noise(out, { dur: 0.05, gain: 0.25 * gain, filter: 'highpass', f0: 3000 });
  }

  /** Bendición: un acorde limpio que se abre. */
  ward(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    [523.3, 659.3, 987.8].forEach((f, i) => this.tone(out, { f0: f, dur: 0.9, gain: 0.07, attack: 0.06, delay: i * 0.05 }));
    this.noise(out, { dur: 0.6, gain: 0.05, filter: 'bandpass', f0: 2500, f1: 6000, q: 1.5, attack: 0.15 });
  }

  /** Embestida o paso atrás: aire y dos pisadas rápidas. */
  dash(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.noise(out, { dur: 0.22, gain: 0.25, filter: 'bandpass', f0: 900, f1: 300, q: 0.9, attack: 0.03 });
    for (const delay of [0.02, 0.12]) this.tone(out, { f0: 90, f1: 48, dur: 0.1, gain: 0.35, delay });
  }

  /** Salto del mago: un silbido que se encoge y reaparece. */
  blink(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.tone(out, { f0: 1500, f1: 240, dur: 0.16, gain: 0.1 });
    this.tone(out, { f0: 300, f1: 1800, dur: 0.22, gain: 0.08, delay: 0.1 });
    this.noise(out, { dur: 0.25, gain: 0.1, filter: 'bandpass', f0: 4000, f1: 900, q: 2 });
  }

  /** Hacha o flecha. */
  throwWeapon(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.tone(out, { type: 'triangle', f0: 240, f1: 110, dur: 0.1, gain: 0.16 });
    this.noise(out, { dur: 0.3, gain: 0.22, filter: 'bandpass', f0: 2600, f1: 800, q: 1.6, attack: 0.02 });
  }

  cast(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.tone(out, { type: 'sawtooth', f0: 280, f1: 1300, dur: 0.3, gain: 0.08, lowpass: 2500 });
    this.tone(out, { f0: 880, f1: 1760, dur: 0.25, gain: 0.07 });
    this.noise(out, { dur: 0.3, gain: 0.1, filter: 'bandpass', f0: 2000, f1: 5000, q: 2 });
  }

  zap(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.noise(out, { dur: 0.25, gain: 0.3, filter: 'bandpass', f0: 3200, f1: 700, q: 1.5 });
    this.tone(out, { type: 'square', f0: 210, f1: 70, dur: 0.16, gain: 0.07 });
  }

  darkBolt(at: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.tone(out, { type: 'triangle', f0: 180, f1: 620, dur: 0.38, gain: 0.14 });
    this.noise(out, { dur: 0.35, gain: 0.12, filter: 'bandpass', f0: 700, f1: 1900, q: 3 });
  }

  heal(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    for (let i = 0; i < 5; i++) {
      const f = 320 + Math.random() * 380;
      this.tone(out, { f0: f, f1: f * 1.6, dur: 0.07, gain: 0.1, delay: i * 0.06 });
    }
    this.tone(out, { f0: 1320, dur: 0.6, gain: 0.06, delay: 0.3 });
    this.tone(out, { f0: 1980, dur: 0.5, gain: 0.035, delay: 0.34 });
  }

  windup(type: EnemyType | undefined, at: Pos): void {
    const out = this.out(at);
    if (!out) return;
    switch (type) {
      case 'RAT':
        this.tone(out, { f0: 1800, f1: 2700, dur: 0.12, gain: 0.08 });
        this.tone(out, { f0: 2600, f1: 1500, dur: 0.12, gain: 0.07, delay: 0.11 });
        break;
      case 'OGRE':
        this.tone(out, { type: 'sawtooth', f0: 90, f1: 62, dur: 0.65, gain: 0.3, attack: 0.08, lowpass: 450 });
        this.noise(out, { dur: 0.5, gain: 0.15, filter: 'lowpass', f0: 300, attack: 0.1 });
        break;
      case 'CULTIST':
        this.tone(out, { type: 'triangle', f0: 220, dur: 0.7, gain: 0.08, attack: 0.15 });
        this.tone(out, { type: 'triangle', f0: 329.6, dur: 0.7, gain: 0.06, attack: 0.15 });
        this.noise(out, { dur: 0.6, gain: 0.06, filter: 'bandpass', f0: 1500, q: 2, attack: 0.2 });
        break;
      default:
        // Esqueleto: traqueteo de huesos.
        for (let i = 0; i < 6; i++) this.noise(out, { dur: 0.03, gain: 0.16, filter: 'bandpass', f0: 1800 + Math.random() * 1500, q: 4, delay: i * 0.045 });
    }
  }

  death(isPlayer: boolean, at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    if (isPlayer) {
      this.tone(out, { f0: 220, f1: 98, dur: 1.2, gain: 0.14 });
      this.tone(out, { f0: 330, f1: 147, dur: 1.2, gain: 0.08 });
      this.hit(at);
      return;
    }
    this.tone(out, { type: 'sawtooth', f0: 300, f1: 55, dur: 0.6, gain: 0.08, lowpass: 1200 });
    this.noise(out, { dur: 0.55, gain: 0.3, filter: 'lowpass', f0: 900, f1: 90, delay: 0.1 });
  }

  respawn(): void {
    const out = this.out();
    if (!out) return;
    [523.3, 659.3, 784].forEach((f, i) => this.tone(out, { f0: f, dur: 0.45, gain: 0.07, delay: i * 0.1 }));
  }

  lever(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.noise(out, { dur: 0.05, gain: 0.3, filter: 'bandpass', f0: 1500, q: 2 });
    this.tone(out, { type: 'square', f0: 150, f1: 90, dur: 0.07, gain: 0.08 });
    this.tone(out, { f0: 95, f1: 55, dur: 0.14, gain: 0.35, delay: 0.09 });
    this.noise(out, { dur: 0.08, gain: 0.2, filter: 'lowpass', f0: 600, delay: 0.09 });
  }

  plate(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.noise(out, { dur: 0.1, gain: 0.35, filter: 'lowpass', f0: 700 });
    this.tone(out, { f0: 170, f1: 100, dur: 0.1, gain: 0.3 });
    this.noise(out, { dur: 0.03, gain: 0.12, filter: 'bandpass', f0: 2500, q: 3, delay: 0.06 });
  }

  door(kind: 'DOOR' | 'PORTCULLIS' | 'WALL', isOpen: boolean, at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    if (kind === 'WALL') {
      // Piedra arrastrada: rumor grave durante todo el movimiento y algún chasquido.
      this.noise(out, { dur: 2.6, gain: 0.55, filter: 'lowpass', f0: 280, attack: 0.3 });
      this.tone(out, { f0: 46, f1: 40, dur: 2.6, gain: 0.3, attack: 0.3 });
      for (let i = 0; i < 7; i++) {
        this.noise(out, { dur: 0.06, gain: 0.15, filter: 'bandpass', f0: 500 + Math.random() * 900, q: 2, delay: 0.2 + Math.random() * 2.2 });
      }
      this.tone(out, { f0: 70, f1: 38, dur: 0.4, gain: 0.4, delay: 2.5 });
      return;
    }
    if (kind === 'PORTCULLIS') {
      // Cadenas: un tren de chasquidos metálicos; al caer, un golpe de hierro.
      const n = isOpen ? 16 : 6;
      for (let i = 0; i < n; i++) {
        this.tone(out, { type: 'triangle', f0: 1800 + Math.random() * 2200, dur: 0.05, gain: 0.05, delay: i * (isOpen ? 0.07 : 0.03) });
      }
      if (!isOpen) {
        this.clang(at, 1.2);
        this.tone(out, { f0: 80, f1: 45, dur: 0.3, gain: 0.4, delay: 0.02 });
      }
      return;
    }
    if (isOpen) {
      // Chirrido de goznes: diente de sierra filtrado que sube despacio.
      this.tone(out, { type: 'sawtooth', f0: 120, f1: 210, dur: 0.9, gain: 0.07, attack: 0.1, lowpass: 900 });
      this.tone(out, { type: 'sawtooth', f0: 181, f1: 300, dur: 0.7, gain: 0.04, attack: 0.15, lowpass: 1200 });
    } else {
      this.tone(out, { f0: 85, f1: 42, dur: 0.3, gain: 0.55 });
      this.noise(out, { dur: 0.18, gain: 0.35, filter: 'lowpass', f0: 900, f1: 200 });
    }
  }

  chest(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.tone(out, { type: 'sawtooth', f0: 190, f1: 330, dur: 0.5, gain: 0.06, attack: 0.08, lowpass: 1000 });
    this.tone(out, { f0: 110, f1: 70, dur: 0.15, gain: 0.25, delay: 0.45 });
  }

  coins(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    for (let i = 0; i < 7; i++) {
      const f = 2000 + Math.random() * 1800;
      this.tone(out, { f0: f, dur: 0.18, gain: 0.06, delay: i * 0.035 + Math.random() * 0.03 });
      this.tone(out, { f0: f * 1.5, dur: 0.1, gain: 0.025, delay: i * 0.035 });
    }
  }

  keyPickup(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.tone(out, { type: 'triangle', f0: 1760, dur: 0.25, gain: 0.08 });
    this.tone(out, { type: 'triangle', f0: 2349, dur: 0.3, gain: 0.07, delay: 0.08 });
    this.noise(out, { dur: 0.04, gain: 0.1, filter: 'highpass', f0: 4000, delay: 0.02 });
  }

  bottle(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.tone(out, { f0: 2600, dur: 0.22, gain: 0.07 });
    this.tone(out, { f0: 3150, dur: 0.18, gain: 0.05, delay: 0.05 });
  }

  unlock(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.noise(out, { dur: 0.03, gain: 0.2, filter: 'highpass', f0: 3000 });
    this.tone(out, { type: 'square', f0: 620, f1: 310, dur: 0.06, gain: 0.06, delay: 0.05 });
    this.tone(out, { f0: 120, f1: 70, dur: 0.12, gain: 0.3, delay: 0.12 });
  }

  spikes(at?: Pos): void {
    const out = this.out(at);
    if (!out) return;
    this.noise(out, { dur: 0.22, gain: 0.3, filter: 'highpass', f0: 2500, f1: 6000 });
    this.tone(out, { type: 'triangle', f0: 1900, dur: 0.25, gain: 0.05 });
  }

  victory(): void {
    const out = this.out();
    if (!out) return;
    [523.3, 659.3, 784, 1046.5].forEach((f, i) =>
      this.tone(out, { type: 'triangle', f0: f, dur: i === 3 ? 1.2 : 0.35, gain: 0.1, delay: i * 0.13 }),
    );
  }
}
