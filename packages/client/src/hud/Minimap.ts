// Minimapa 2D con niebla de guerra: solo muestra casillas descubiertas.
import { blocksSight, DIR_VECTORS, getTile, KEY_COLOR_DEFS, type DungeonMap, type Entity, type GameSnapshot } from '@dungeon/shared';

const VIEW_RADIUS = 3;
const FORWARD_RANGE = 7;
/** Casillas por lado como máximo: en mapas mayores el minimapa sigue al jugador. */
const MAX_SPAN = 24;

export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;
  private discovered = new Set<number>();
  private map: DungeonMap | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  }

  setMap(map: DungeonMap): void {
    this.map = map;
    this.discovered.clear();
  }

  private key(x: number, y: number): number {
    return y * 1000 + x;
  }

  /** Línea de visión (Bresenham) sin muros ni puertas macizas en medio. */
  private visible(map: DungeonMap, x0: number, y0: number, x1: number, y1: number): boolean {
    let x = x0;
    let y = y0;
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    while (!(x === x1 && y === y1)) {
      if (!(x === x0 && y === y0) && blocksSight(map, x, y)) return false;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
    return true;
  }

  /** Revela lo que el jugador ve desde su posición. */
  reveal(me: Entity): void {
    const map = this.map;
    if (!map) return;
    for (let y = me.y - VIEW_RADIUS; y <= me.y + VIEW_RADIUS; y++) {
      for (let x = me.x - VIEW_RADIUS; x <= me.x + VIEW_RADIUS; x++) {
        if (!getTile(map, x, y)) continue;
        if (this.visible(map, me.x, me.y, x, y)) this.discovered.add(this.key(x, y));
      }
    }
    // Rayo frontal largo (pasillos).
    const v = DIR_VECTORS[me.facing];
    for (let i = 1; i <= FORWARD_RANGE; i++) {
      const x = me.x + v.dx * i;
      const y = me.y + v.dy * i;
      if (!getTile(map, x, y)) break;
      this.discovered.add(this.key(x, y));
      // Paredes laterales del pasillo
      this.discovered.add(this.key(x + v.dy, y + v.dx));
      this.discovered.add(this.key(x - v.dy, y - v.dx));
      if (blocksSight(map, x, y)) break;
    }
  }

  isDiscovered(x: number, y: number): boolean {
    return this.discovered.has(this.key(x, y));
  }

  draw(snapshot: GameSnapshot, myId: string, now: number): void {
    const map = this.map;
    if (!map) return;
    const g = this.ctx;
    const W = this.canvas.width;
    const me = snapshot.entities.find((e) => e.id === myId);
    // Ventana de como mucho MAX_SPAN casillas centrada en el jugador (sin salirse del mapa).
    const spanW = Math.min(map.width, MAX_SPAN);
    const spanH = Math.min(map.height, MAX_SPAN);
    const cell = Math.floor(W / Math.max(spanW, spanH));
    const window0 = (pos: number, size: number, span: number) => Math.max(0, Math.min(size - span, pos - Math.floor(span / 2)));
    const x0 = window0(me?.x ?? 0, map.width, spanW);
    const y0 = window0(me?.y ?? 0, map.height, spanH);
    const ox = Math.floor((W - cell * spanW) / 2) - x0 * cell;
    const oy = Math.floor((this.canvas.height - cell * spanH) / 2) - y0 * cell;
    g.fillStyle = '#070504';
    g.fillRect(0, 0, W, this.canvas.height);
    const used = new Set(snapshot.used);

    for (let y = y0; y < y0 + spanH; y++) {
      for (let x = x0; x < x0 + spanW; x++) {
        if (!this.isDiscovered(x, y)) continue;
        const t = getTile(map, x, y);
        if (!t) continue;
        const px = ox + x * cell;
        const py = oy + y * cell;
        // Un muro móvil cerrado se dibuja como un muro: es un secreto.
        const hiddenWall = t.door?.kind === 'WALL' && !(snapshot.doors[t.door.id] ?? t.door.isOpen);
        if (t.type === 'WALL' || hiddenWall) {
          g.fillStyle = '#4a4036';
          g.fillRect(px, py, cell, cell);
          g.fillStyle = '#5c5044';
          g.fillRect(px, py, cell, 2);
          if (t.wall?.leverId) {
            g.fillStyle = snapshot.triggers[t.wall.leverId] ? '#ffd166' : '#b08040';
            g.fillRect(px + cell / 2 - 2, py + cell / 2 - 4, 4, 8);
          }
          if (t.wall?.hasTorch) {
            g.fillStyle = '#ff9a3a';
            g.beginPath();
            g.arc(px + cell / 2, py + cell / 2, 2.2, 0, Math.PI * 2);
            g.fill();
          }
          continue;
        }
        if (t.type === 'PIT') {
          g.fillStyle = '#000';
          g.fillRect(px, py, cell, cell);
          g.strokeStyle = '#3a2a1a';
          g.strokeRect(px + 2.5, py + 2.5, cell - 5, cell - 5);
          continue;
        }
        g.fillStyle = '#20170f';
        g.fillRect(px, py, cell, cell);
        g.strokeStyle = 'rgba(255,220,160,0.05)';
        g.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
        if (t.floor?.plateId) {
          const on = snapshot.triggers[t.floor.plateId];
          g.strokeStyle = on ? '#ffbf3a' : '#8a7660';
          g.lineWidth = 2;
          g.strokeRect(px + 3, py + 3, cell - 6, cell - 6);
          g.lineWidth = 1;
        }
        if (t.floor?.trapType) {
          g.strokeStyle = '#a33';
          g.beginPath();
          g.moveTo(px + 4, py + 4);
          g.lineTo(px + cell - 4, py + cell - 4);
          g.moveTo(px + cell - 4, py + 4);
          g.lineTo(px + 4, py + cell - 4);
          g.stroke();
        }
        if (t.floor?.isExit) {
          g.fillStyle = `rgba(90,220,255,${0.55 + Math.sin(now / 300) * 0.25})`;
          g.beginPath();
          g.arc(px + cell / 2, py + cell / 2, cell / 3, 0, Math.PI * 2);
          g.fill();
        }
        if (t.floor?.chestId) {
          const opened = used.has(t.floor.chestId);
          g.fillStyle = opened ? '#5a4632' : '#a0702d';
          g.fillRect(px + cell * 0.2, py + cell * 0.3, cell * 0.6, cell * 0.45);
          if (!opened) {
            g.fillStyle = '#ffc94a';
            g.fillRect(px + cell * 0.45, py + cell * 0.42, cell * 0.1, cell * 0.14);
          }
        }
        const item = t.floor?.itemId ? map.items.get(t.floor.itemId) : undefined;
        if (item && !used.has(item.id)) {
          g.fillStyle = item.type === 'GOLD' ? '#ffc94a' : item.type === 'POTION' ? '#ff4040' : KEY_COLOR_DEFS[item.key ?? 'GOLD'].color;
          g.beginPath();
          g.arc(px + cell / 2, py + cell / 2, cell / 5, 0, Math.PI * 2);
          g.fill();
        }
        if (t.door && t.door.kind !== 'WALL') {
          const open = snapshot.doors[t.door.id] ?? t.door.isOpen;
          const lockColor = t.door.key && !used.has(t.door.id) ? KEY_COLOR_DEFS[t.door.key].color : null;
          g.fillStyle = open ? '#4caf50' : lockColor ?? (t.door.kind === 'PORTCULLIS' ? '#c0392b' : '#a0622d');
          const ew = getTile(map, x, y - 1)?.type === 'WALL';
          if (ew) g.fillRect(px + cell / 2 - 2, py + 1, 4, cell - 2);
          else g.fillRect(px + 1, py + cell / 2 - 2, cell - 2, 4);
        }
      }
    }

    // Entidades visibles
    for (const e of snapshot.entities) {
      if (!e.alive || e.id === myId || !this.isDiscovered(e.x, e.y)) continue;
      g.fillStyle = e.kind === 'ENEMY' ? (e.ai?.state === 'WINDUP' ? '#ff9a1a' : '#e74c3c') : '#5dade2';
      g.beginPath();
      g.arc(ox + e.x * cell + cell / 2, oy + e.y * cell + cell / 2, cell / 3.2, 0, Math.PI * 2);
      g.fill();
    }

    // Jugador: flecha
    if (me) {
      const cx = ox + me.x * cell + cell / 2;
      const cy = oy + me.y * cell + cell / 2;
      const ang = { N: -Math.PI / 2, E: 0, S: Math.PI / 2, W: Math.PI }[me.facing];
      g.save();
      g.translate(cx, cy);
      g.rotate(ang);
      g.fillStyle = me.alive ? '#ffd166' : '#777';
      g.strokeStyle = '#000';
      g.beginPath();
      g.moveTo(cell * 0.42, 0);
      g.lineTo(-cell * 0.3, -cell * 0.3);
      g.lineTo(-cell * 0.15, 0);
      g.lineTo(-cell * 0.3, cell * 0.3);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }
  }
}
