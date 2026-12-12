// Dibujo del mapa en el canvas del editor (vista cenital).
import type { Direction, DungeonIssue, DungeonMapData } from '@dungeon/shared';
import { tileAt } from './model';

export interface DrawOptions {
  cell: number;
  selectedDoor: string | null;
  issues: DungeonIssue[];
  hover: { x: number; y: number } | null;
  /** Casilla resaltada al pulsar un problema de la lista. */
  flash: { x: number; y: number } | null;
}

const DIR_VEC: Record<Direction, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

export function drawMap(ctx: CanvasRenderingContext2D, m: DungeonMapData, o: DrawOptions): void {
  const c = o.cell;
  const W = m.width * c;
  const H = m.height * c;
  ctx.canvas.width = W;
  ctx.canvas.height = H;
  ctx.clearRect(0, 0, W, H);
  const cx = (x: number) => x * c + c / 2;
  const cy = (y: number) => y * c + c / 2;

  // --- Casillas -------------------------------------------------------------
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      const t = tileAt(m, x, y);
      if (t === '#') {
        ctx.fillStyle = '#3b2a1c';
        ctx.fillRect(x * c, y * c, c, c);
        ctx.fillStyle = '#4a3624';
        ctx.fillRect(x * c + 1, y * c + 1, c - 2, c / 2 - 1);
      } else if (t === 'O') {
        ctx.fillStyle = '#6b6258';
        ctx.fillRect(x * c, y * c, c, c);
        ctx.fillStyle = '#050403';
        ctx.fillRect(x * c + c * 0.12, y * c + c * 0.12, c * 0.76, c * 0.76);
      } else {
        ctx.fillStyle = (x + y) % 2 ? '#77706a' : '#7d766f';
        ctx.fillRect(x * c, y * c, c, c);
      }
    }
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= m.width; x++) {
    ctx.moveTo(x * c + 0.5, 0);
    ctx.lineTo(x * c + 0.5, H);
  }
  for (let y = 0; y <= m.height; y++) {
    ctx.moveTo(0, y * c + 0.5);
    ctx.lineTo(W, y * c + 0.5);
  }
  ctx.stroke();

  // --- Objetos de suelo -------------------------------------------------------
  for (const t of m.traps ?? []) {
    ctx.fillStyle = '#c9c4bd';
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const px = t.x * c + c * (0.25 + i * 0.25);
        const py = t.y * c + c * (0.3 + j * 0.25);
        ctx.beginPath();
        ctx.moveTo(px - c * 0.07, py + c * 0.06);
        ctx.lineTo(px, py - c * 0.08);
        ctx.lineTo(px + c * 0.07, py + c * 0.06);
        ctx.fill();
      }
    }
  }
  for (const p of m.plates ?? []) {
    ctx.strokeStyle = '#e8c15a';
    ctx.lineWidth = Math.max(2, c * 0.08);
    ctx.strokeRect(p.x * c + c * 0.2, p.y * c + c * 0.2, c * 0.6, c * 0.6);
    if (p.mode === 'LATCH') {
      ctx.fillStyle = 'rgba(232,193,90,0.55)';
      ctx.fillRect(p.x * c + c * 0.2, p.y * c + c * 0.2, c * 0.6, c * 0.6);
    }
  }
  if (m.exit) {
    ctx.fillStyle = 'rgba(80,200,255,0.35)';
    ctx.beginPath();
    ctx.arc(cx(m.exit.x), cy(m.exit.y), c * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5ad0ff';
    ctx.lineWidth = Math.max(2, c * 0.07);
    ctx.stroke();
  }
  for (const d of m.doors ?? []) {
    const selected = d.id === o.selectedDoor;
    if (d.kind === 'PORTCULLIS') {
      ctx.strokeStyle = selected ? '#ffd27a' : '#9aa0a6';
      ctx.lineWidth = Math.max(1.5, c * 0.06);
      ctx.beginPath();
      for (let i = 1; i < 4; i++) {
        ctx.moveTo(d.x * c + (c * i) / 4, d.y * c + c * 0.12);
        ctx.lineTo(d.x * c + (c * i) / 4, d.y * c + c * 0.88);
      }
      ctx.moveTo(d.x * c + c * 0.12, cy(d.y));
      ctx.lineTo(d.x * c + c * 0.88, cy(d.y));
      ctx.stroke();
    } else {
      ctx.fillStyle = selected ? '#c98a3a' : '#7a4e22';
      ctx.fillRect(d.x * c + c * 0.12, d.y * c + c * 0.3, c * 0.76, c * 0.4);
      ctx.fillStyle = '#e0b060';
      ctx.fillRect(d.x * c + c * 0.62, d.y * c + c * 0.45, c * 0.08, c * 0.1);
    }
    if (selected) {
      ctx.strokeStyle = '#ffd27a';
      ctx.lineWidth = 2;
      ctx.strokeRect(d.x * c + 2, d.y * c + 2, c - 4, c - 4);
    }
  }

  // --- Objetos de muro (en la cara que da al suelo) --------------------------
  const facePoint = (x: number, y: number, face: Direction, inset: number) => {
    const [dx, dy] = DIR_VEC[face];
    return [cx(x) + dx * c * (0.5 - inset), cy(y) + dy * c * (0.5 - inset)] as const;
  };
  for (const t of m.torches ?? []) {
    const [px, py] = facePoint(t.x, t.y, t.face, 0.16);
    const g = ctx.createRadialGradient(px, py, 0, px, py, c * 0.45);
    g.addColorStop(0, 'rgba(255,170,80,0.9)');
    g.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, c * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffcf7a';
    ctx.beginPath();
    ctx.arc(px, py, c * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const lv of m.levers ?? []) {
    const [px, py] = facePoint(lv.x, lv.y, lv.face, 0.2);
    ctx.strokeStyle = '#f0d040';
    ctx.lineWidth = Math.max(2, c * 0.1);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx(lv.x), cy(lv.y));
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  // --- Entrada y enemigos --------------------------------------------------------
  const arrow = (x: number, y: number, facing: Direction, fill: string) => {
    const [dx, dy] = DIR_VEC[facing];
    const px = -dy;
    const py = dx;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(cx(x) + dx * c * 0.34, cy(y) + dy * c * 0.34);
    ctx.lineTo(cx(x) - dx * c * 0.22 + px * c * 0.26, cy(y) - dy * c * 0.22 + py * c * 0.26);
    ctx.lineTo(cx(x) - dx * c * 0.22 - px * c * 0.26, cy(y) - dy * c * 0.22 - py * c * 0.26);
    ctx.closePath();
    ctx.fill();
  };
  arrow(m.spawn.x, m.spawn.y, m.spawn.facing, '#58d36a');
  for (const e of m.enemies ?? []) {
    ctx.fillStyle = '#efe9dc';
    ctx.beginPath();
    ctx.arc(cx(e.x), cy(e.y), c * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1b1410';
    ctx.beginPath();
    ctx.arc(cx(e.x) - c * 0.1, cy(e.y) - c * 0.03, c * 0.06, 0, Math.PI * 2);
    ctx.arc(cx(e.x) + c * 0.1, cy(e.y) - c * 0.03, c * 0.06, 0, Math.PI * 2);
    ctx.fill();
    const [dx, dy] = DIR_VEC[e.facing];
    ctx.strokeStyle = '#ff5a4a';
    ctx.lineWidth = Math.max(2, c * 0.08);
    ctx.beginPath();
    ctx.moveTo(cx(e.x) + dx * c * 0.3, cy(e.y) + dy * c * 0.3);
    ctx.lineTo(cx(e.x) + dx * c * 0.5, cy(e.y) + dy * c * 0.5);
    ctx.stroke();
  }

  // --- Enlaces disparador → puerta ---------------------------------------------
  const triggers = new Map<string, { x: number; y: number }>();
  for (const lv of m.levers ?? []) triggers.set(lv.id, lv);
  for (const p of m.plates ?? []) triggers.set(p.id, p);
  ctx.setLineDash([Math.max(3, c * 0.15), Math.max(3, c * 0.12)]);
  for (const d of m.doors ?? []) {
    for (const id of d.lockedBy ?? []) {
      const t = triggers.get(id);
      if (!t) continue;
      ctx.strokeStyle = d.id === o.selectedDoor ? 'rgba(255,210,122,0.95)' : 'rgba(255,210,122,0.4)';
      ctx.lineWidth = d.id === o.selectedDoor ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx(t.x), cy(t.y));
      ctx.lineTo(cx(d.x), cy(d.y));
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  // --- Problemas, foco y cursor ----------------------------------------------------
  for (const i of o.issues) {
    if (i.x === undefined || i.y === undefined) continue;
    ctx.strokeStyle = i.level === 'error' ? '#ff4a4a' : '#ffb23a';
    ctx.lineWidth = 2;
    ctx.strokeRect(i.x * c + 1.5, i.y * c + 1.5, c - 3, c - 3);
  }
  if (o.flash) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(o.flash.x * c - 2, o.flash.y * c - 2, c + 4, c + 4);
  }
  if (o.hover) {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(o.hover.x * c, o.hover.y * c, c, c);
  }
}
