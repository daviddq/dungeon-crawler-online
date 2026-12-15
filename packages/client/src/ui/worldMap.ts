// Mapamundi de la pantalla de inicio: terreno por biomas, la mazmorra oficial y
// las mazmorras publicadas en sus parcelas. Se desplaza arrastrando y se acerca
// con la rueda o con `zoomBy`. Las parcelas libres y reservadas solo se ven en
// modo «elegir parcela», donde un clic en una libre la propone para la mazmorra
// del jugador: a quien viene a jugar no le dicen nada.
import { BIOME_LABELS, worldTile, type Biome, type World } from '@dungeon/shared';

export const BIOME_COLORS: Record<Biome, string> = {
  MOUNTAIN: '#6e655a',
  FOREST: '#2f4c2b',
  SNOW: '#c8d2d6',
  VOLCANIC: '#5e2a1b',
  COAST: '#8b7d55',
};

export interface WorldDungeon {
  id: string;
  title: string;
  ownerName: string | null;
  x: number;
  y: number;
}

export interface WorldMapState {
  dungeons: WorldDungeon[];
  /** Parcelas ocupadas (por mazmorras publicadas o no). */
  taken: { x: number; y: number }[];
  /** Mazmorra elegida: id, '' = la oficial, null = ninguna en el mapa. */
  selected: string | null;
  /** Elegir parcela para una mazmorra propia. */
  picking: boolean;
}

interface Callbacks {
  /** Clic en una mazmorra ('' = la oficial). */
  onSelect(id: string): void;
  /** Clic en una parcela libre en modo «elegir parcela». */
  onPick(x: number, y: number): void;
  /** Texto que describe lo que hay bajo el puntero (vacío = nada). */
  onHover(text: string): void;
}

const MAX_SCALE = 28;
const SEA = '#0b161d';

type Hit =
  | { kind: 'official'; x: number; y: number }
  | { kind: 'dungeon'; d: WorldDungeon }
  | { kind: 'plot'; x: number; y: number; taken: boolean };

export class WorldMap {
  private world: World | null = null;
  private terrain: HTMLCanvasElement | null = null;
  private state: WorldMapState = { dungeons: [], taken: [], selected: null, picking: false };
  private takenSet = new Set<string>();
  private plots: { x: number; y: number }[] = [];
  private official: { x: number; y: number } | null = null;
  /** Píxeles de pantalla (CSS) por casilla, y desplazamiento del origen. */
  private scale = 0;
  private ox = 0;
  private oy = 0;
  private hover: Hit | null = null;
  private drag: { x: number; y: number; ox: number; oy: number; moved: boolean } | null = null;
  private frame = 0;
  /** Casilla a enfocar en cuanto haya mundo y tamaño (p. ej., al volver por un portal). */
  private pendingFocus: { x: number; y: number; zoom: number | null } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly cb: Callbacks,
  ) {
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('pointerleave', () => {
      if (this.drag) return;
      this.setHover(null);
    });
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  setWorld(world: World): void {
    this.world = world;
    this.plots = [];
    this.official = null;
    const t = document.createElement('canvas');
    t.width = world.width;
    t.height = world.height;
    const g = t.getContext('2d') as CanvasRenderingContext2D;
    const img = g.createImageData(world.width, world.height);
    for (let i = 0; i < world.biomes.length; i++) {
      const x = i % world.width;
      const y = Math.floor(i / world.width);
      const c = hexRgb(BIOME_COLORS[world.biomes[i] as Biome]);
      // Un leve moteado por casilla para que el terreno no sea plano.
      const k = 0.9 + (((x * 73856093) ^ (y * 19349663)) >>> 0) % 1000 / 1000 * 0.2;
      img.data.set([c[0] * k, c[1] * k, c[2] * k, 255], i * 4);
      if (world.types[i] === 'PLAYER_PLOT') this.plots.push({ x, y });
      if (world.types[i] === 'OFFICIAL_DUNGEON') this.official = { x, y };
    }
    g.putImageData(img, 0, 0);
    this.terrain = t;
    this.scale = 0;
    this.resize();
  }

  setState(s: WorldMapState): void {
    this.state = s;
    this.takenSet = new Set(s.taken.map((t) => `${t.x},${t.y}`));
    this.hover = null;
    this.updateCursor();
    this.redraw();
  }

  /** Acerca la vista (`zoom` veces el encuadre completo) y la centra en una casilla. */
  focus(x: number, y: number, zoom = 4): void {
    if (!this.world || this.canvas.clientWidth === 0 || this.scale === 0) {
      this.pendingFocus = { x, y, zoom };
      return;
    }
    this.pendingFocus = null;
    this.scale = Math.min(MAX_SCALE, this.fitScale() * zoom);
    this.centerOn(x, y);
  }

  /** Centra la vista en una casilla sin cambiar el zoom. */
  centerOn(x: number, y: number): void {
    if (!this.world || this.scale === 0) {
      this.pendingFocus = { x, y, zoom: null };
      return;
    }
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.ox = w / 2 - (x + 0.5) * this.scale;
    this.oy = h / 2 - (y + 0.5) * this.scale;
    this.clamp();
    this.redraw();
  }

  /** Acerca (>1) o aleja (<1) la vista desde el centro. */
  zoomBy(factor: number): void {
    this.zoomAt(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2, factor);
  }

  // ------------------------------------------------------------ vista
  private fitScale(): number {
    if (!this.world) return 1;
    return Math.min(this.canvas.clientWidth / this.world.width, this.canvas.clientHeight / this.world.height);
  }

  /** Escala a la que el mundo llena la pantalla sin dejar mar alrededor. */
  private coverScale(): number {
    if (!this.world) return 1;
    return Math.max(this.canvas.clientWidth / this.world.width, this.canvas.clientHeight / this.world.height);
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w === 0 || h === 0) return;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (this.world && this.scale === 0) {
      this.scale = Math.min(MAX_SCALE, this.coverScale());
      const at = this.official ?? { x: this.world.width / 2, y: this.world.height / 2 };
      this.centerOn(at.x, at.y);
    }
    this.clamp();
    this.redraw();
    const f = this.pendingFocus;
    if (!f || !this.world) return;
    this.pendingFocus = null;
    if (f.zoom === null) this.centerOn(f.x, f.y);
    else this.focus(f.x, f.y, f.zoom);
  }

  /** Mantiene el mundo a la vista: sin zoom de más ni desplazarlo fuera. */
  private clamp(): void {
    if (!this.world) return;
    const fit = this.fitScale();
    this.scale = Math.max(fit, Math.min(MAX_SCALE, this.scale));
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const mw = this.world.width * this.scale;
    const mh = this.world.height * this.scale;
    this.ox = mw <= w ? (w - mw) / 2 : Math.min(0, Math.max(w - mw, this.ox));
    this.oy = mh <= h ? (h - mh) / 2 : Math.min(0, Math.max(h - mh, this.oy));
  }

  private local(e: MouseEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ------------------------------------------------------------ eventos
  private onWheel(e: WheelEvent): void {
    if (!this.world) return;
    e.preventDefault();
    const p = this.local(e);
    this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
  }

  /** Cambia el zoom dejando quieto el punto (px, py) de la pantalla. */
  private zoomAt(px: number, py: number, factor: number): void {
    if (!this.world || this.scale === 0) return;
    const before = this.scale;
    this.scale = Math.max(this.fitScale(), Math.min(MAX_SCALE, before * factor));
    this.ox = px - ((px - this.ox) * this.scale) / before;
    this.oy = py - ((py - this.oy) * this.scale) / before;
    this.clamp();
    this.redraw();
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    const p = this.local(e);
    this.drag = { x: p.x, y: p.y, ox: this.ox, oy: this.oy, moved: false };
    this.canvas.setPointerCapture(e.pointerId);
  }

  private onMove(e: PointerEvent): void {
    const p = this.local(e);
    if (this.drag) {
      const dx = p.x - this.drag.x;
      const dy = p.y - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) this.drag.moved = true;
      if (this.drag.moved) {
        this.ox = this.drag.ox + dx;
        this.oy = this.drag.oy + dy;
        this.clamp();
        this.canvas.style.cursor = 'grabbing';
        this.redraw();
        return;
      }
    }
    this.setHover(this.hitTest(p.x, p.y));
  }

  private onUp(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    this.updateCursor();
    if (!d || d.moved) return;
    const p = this.local(e);
    const hit = this.hitTest(p.x, p.y);
    if (!hit) return;
    if (hit.kind === 'official' && !this.state.picking) this.cb.onSelect('');
    else if (hit.kind === 'dungeon' && !this.state.picking) this.cb.onSelect(hit.d.id);
    else if (hit.kind === 'plot' && this.state.picking && !hit.taken) this.cb.onPick(hit.x, hit.y);
  }

  private updateCursor(): void {
    const clickable = this.hover !== null && !this.state.picking;
    this.canvas.style.cursor = this.state.picking ? 'crosshair' : clickable ? 'pointer' : 'grab';
  }

  /** Lo más cercano bajo el puntero, con un margen mínimo para tocar con el dedo. */
  private hitTest(px: number, py: number): Hit | null {
    if (!this.world) return null;
    const reach = Math.max(14, this.scale * 0.9);
    const dist = (x: number, y: number) => Math.hypot(this.ox + (x + 0.5) * this.scale - px, this.oy + (y + 0.5) * this.scale - py);
    let best: Hit | null = null;
    let bestD = reach;
    const consider = (h: Hit, x: number, y: number) => {
      const d = dist(x, y);
      if (d < bestD) {
        bestD = d;
        best = h;
      }
    };
    if (this.official) consider({ kind: 'official', ...this.official }, this.official.x, this.official.y);
    const placed = new Set<string>();
    for (const d of this.state.dungeons) {
      placed.add(`${d.x},${d.y}`);
      consider({ kind: 'dungeon', d }, d.x, d.y);
    }
    for (const p of this.state.picking ? this.plots : []) {
      if (placed.has(`${p.x},${p.y}`)) continue;
      consider({ kind: 'plot', x: p.x, y: p.y, taken: this.takenSet.has(`${p.x},${p.y}`) }, p.x, p.y);
    }
    return best;
  }

  private setHover(h: Hit | null): void {
    const same = JSON.stringify(h) === JSON.stringify(this.hover);
    this.hover = h;
    this.updateCursor();
    if (!same) this.redraw();
    if (!this.world) return;
    if (!h) {
      this.cb.onHover('');
      return;
    }
    const at = h.kind === 'dungeon' ? h.d : h;
    const biome = BIOME_LABELS[worldTile(this.world, at.x, at.y)?.biome ?? 'FOREST'];
    if (h.kind === 'official') this.cb.onHover(`Cripta de Pruebas · oficial · ${biome}`);
    else if (h.kind === 'dungeon') this.cb.onHover(`${h.d.title} — ${h.d.ownerName ?? 'oficial'} · ${biome}`);
    else this.cb.onHover(`${h.taken ? 'Parcela reservada (mazmorra sin publicar)' : 'Parcela libre'} · ${biome} · (${h.x}, ${h.y})`);
  }

  // ------------------------------------------------------------ dibujo
  private redraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const g = this.canvas.getContext('2d');
    if (!g) return;
    const dpr = window.devicePixelRatio || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = SEA;
    g.fillRect(0, 0, this.canvas.clientWidth, this.canvas.clientHeight);
    if (!this.world || !this.terrain) return;
    const s = this.scale;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.terrain, this.ox, this.oy, this.world.width * s, this.world.height * s);
    const cx = (x: number) => this.ox + (x + 0.5) * s;
    const cy = (y: number) => this.oy + (y + 0.5) * s;
    const isHover = (x: number, y: number) => {
      const h = this.hover;
      if (!h) return false;
      const at = h.kind === 'dungeon' ? h.d : h;
      return at.x === x && at.y === y;
    };

    // Parcelas libres y reservadas: solo al elegir una
    const placed = new Set(this.state.dungeons.map((d) => `${d.x},${d.y}`));
    const r = Math.max(1.5, s * 0.32);
    for (const p of this.state.picking ? this.plots : []) {
      if (placed.has(`${p.x},${p.y}`)) continue;
      const taken = this.takenSet.has(`${p.x},${p.y}`);
      const hot = isHover(p.x, p.y);
      g.beginPath();
      g.rect(cx(p.x) - r, cy(p.y) - r, r * 2, r * 2);
      if (taken) {
        g.fillStyle = 'rgba(30,24,18,0.85)';
        g.fill();
      } else {
        g.fillStyle = hot ? 'rgba(160,255,140,0.95)' : 'rgba(120,220,110,0.55)';
        g.fill();
      }
      g.lineWidth = hot ? 2 : 1;
      g.strokeStyle = taken ? 'rgba(0,0,0,0.6)' : hot ? '#fff6d0' : 'rgba(255,240,200,0.55)';
      g.stroke();
    }

    // Mazmorras publicadas
    const dr = Math.max(5, s * 0.5);
    for (const d of this.state.dungeons) {
      const sel = this.state.selected === d.id;
      g.beginPath();
      g.arc(cx(d.x), cy(d.y), dr, 0, Math.PI * 2);
      g.fillStyle = isHover(d.x, d.y) ? '#ffb070' : '#d0642c';
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = '#1a0c05';
      g.stroke();
      if (sel) ring(g, cx(d.x), cy(d.y), dr + 3);
    }

    // Mazmorra oficial: rombo dorado
    if (this.official) {
      const o = this.official;
      const or = Math.max(6, s * 0.8);
      g.beginPath();
      g.moveTo(cx(o.x), cy(o.y) - or);
      g.lineTo(cx(o.x) + or, cy(o.y));
      g.lineTo(cx(o.x), cy(o.y) + or);
      g.lineTo(cx(o.x) - or, cy(o.y));
      g.closePath();
      g.fillStyle = isHover(o.x, o.y) ? '#fff0a0' : '#f0c040';
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = '#2a1a05';
      g.stroke();
      if (this.state.selected === '') ring(g, cx(o.x), cy(o.y), or + 3);
    }

    // Nombres cuando hay sitio
    if (s >= 5) {
      g.font = `${Math.min(15, 10 + s * 0.25)}px Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'top';
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.fillStyle = '#f2e6c8';
      const label = (t: string, x: number, y: number) => {
        g.strokeText(t, cx(x), cy(y) + dr + 3);
        g.fillText(t, cx(x), cy(y) + dr + 3);
      };
      for (const d of this.state.dungeons) label(d.title, d.x, d.y);
      if (this.official) label('Cripta de Pruebas', this.official.x, this.official.y);
    }
  }
}

function ring(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.lineWidth = 2;
  g.strokeStyle = '#fff6d0';
  g.stroke();
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
