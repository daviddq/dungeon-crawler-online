// Dibujo del mapa en el canvas del editor (vista cenital).
import {
  conditionsMet,
  defaultWallSlide,
  KEY_COLOR_DEFS,
  parseCondition,
  type Direction,
  type DungeonIssue,
  type DungeonMapData,
  type EnemyType,
} from '@dungeon/shared';
import { tileAt, type Selection } from './model';

/** Icono de cada enemigo en la vista cenital (y en la barra de pinceles). */
export const ENEMY_ICONS: Record<EnemyType, string> = { SKELETON: '💀', RAT: '🐀', OGRE: '👹', CULTIST: '🧙' };

/** ¿Empieza abierta la puerta? (las enlazadas, con todos los disparadores inactivos). */
/** Flecha de la dirección en la que retrocede un muro móvil. */
const SLIDE_ARROWS: Record<Direction, string> = { N: '↑', E: '→', S: '↓', W: '←' };

export function startsOpen(d: NonNullable<DungeonMapData['doors']>[number]): boolean {
  if (d.key) return false;
  if (d.lockedBy && d.lockedBy.length > 0) return conditionsMet(d.lockedBy, d.logic, {});
  if (d.kind === 'WALL') return false;
  return !!d.isOpen;
}

export interface DrawOptions {
  cell: number;
  selected: Selection | null;
  issues: DungeonIssue[];
  hover: { x: number; y: number } | null;
  /** Casilla resaltada al pulsar un problema de la lista. */
  flash: { x: number; y: number } | null;
  /** Vista previa de un rectángulo que se está arrastrando. */
  preview?: { cells: { x: number; y: number }[]; color: string } | null;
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
  // Tinte de la casilla bajo el ratón: debajo de los objetos, para no tapar
  // detalles pequeños como el punto que marca el frente de un cofre.
  if (o.hover) {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(o.hover.x * c, o.hover.y * c, c, c);
  }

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
    if (p.timer && p.mode !== 'LATCH') badge(ctx, p.x * c + c * 0.5, p.y * c + c * 0.82, c, `${p.timer}s`, '#ffd27a');
    if (p.by === 'PLAYERS') badge(ctx, p.x * c + c * 0.5, p.y * c + c * 0.5, c, '👤', '#9fd0ff');
    if (p.by === 'ENEMIES') badge(ctx, p.x * c + c * 0.5, p.y * c + c * 0.5, c, '💀', '#ff8f7a');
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
  // Cofres y objetos sueltos
  for (const ch of m.chests ?? []) {
    const x0 = ch.x * c;
    const y0 = ch.y * c;
    ctx.fillStyle = '#7a4e22';
    ctx.fillRect(x0 + c * 0.16, y0 + c * 0.28, c * 0.68, c * 0.46);
    ctx.fillStyle = '#5a3818';
    ctx.fillRect(x0 + c * 0.16, y0 + c * 0.28, c * 0.68, c * 0.14);
    ctx.fillStyle = '#9aa0a6';
    ctx.fillRect(x0 + c * 0.3, y0 + c * 0.28, c * 0.06, c * 0.46);
    ctx.fillRect(x0 + c * 0.64, y0 + c * 0.28, c * 0.06, c * 0.46);
    ctx.fillStyle = ch.key ? KEY_COLOR_DEFS[ch.key].color : '#ffc94a';
    ctx.fillRect(x0 + c * 0.45, y0 + c * 0.44, c * 0.1, c * 0.12);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const it of m.items ?? []) {
    if (it.type === 'KEY') {
      drawKey(ctx, cx(it.x), cy(it.y), c, it.key ? KEY_COLOR_DEFS[it.key].color : '#ccc');
    } else {
      ctx.font = `${Math.round(c * 0.62)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      ctx.fillText(it.type === 'GOLD' ? '💰' : '🧪', cx(it.x), cy(it.y) + c * 0.04);
    }
  }

  for (const d of m.doors ?? []) {
    const selected = o.selected?.kind === 'door' && d.id === o.selected.id;
    const open = startsOpen(d);
    if (d.kind === 'WALL') {
      // Muro móvil: bloque de muro (o su hueco si empieza abierto) con borde discontinuo y flecha.
      if (!open) {
        ctx.fillStyle = '#3b2a1c';
        ctx.fillRect(d.x * c, d.y * c, c, c);
      }
      ctx.strokeStyle = selected ? '#ffd27a' : '#d9a441';
      ctx.lineWidth = Math.max(1.5, c * 0.06);
      ctx.setLineDash([Math.max(2, c * 0.12), Math.max(2, c * 0.08)]);
      ctx.strokeRect(d.x * c + c * 0.1, d.y * c + c * 0.1, c * 0.8, c * 0.8);
      ctx.setLineDash([]);
      badge(ctx, cx(d.x), cy(d.y), c, SLIDE_ARROWS[d.slide ?? defaultWallSlide(m, d.x, d.y)], '#d9a441');
    } else if (d.kind === 'PORTCULLIS') {
      ctx.strokeStyle = selected ? '#ffd27a' : '#9aa0a6';
      ctx.lineWidth = Math.max(1.5, c * 0.06);
      ctx.globalAlpha = open ? 0.45 : 1;
      ctx.beginPath();
      for (let i = 1; i < 4; i++) {
        ctx.moveTo(d.x * c + (c * i) / 4, d.y * c + c * 0.12);
        ctx.lineTo(d.x * c + (c * i) / 4, d.y * c + c * 0.88);
      }
      ctx.moveTo(d.x * c + c * 0.12, cy(d.y));
      ctx.lineTo(d.x * c + c * 0.88, cy(d.y));
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (open) {
      // Empieza abierta: solo el contorno de la hoja.
      ctx.strokeStyle = selected ? '#ffd27a' : '#c98a3a';
      ctx.lineWidth = Math.max(1.5, c * 0.06);
      ctx.setLineDash([Math.max(2, c * 0.1), Math.max(2, c * 0.08)]);
      ctx.strokeRect(d.x * c + c * 0.12, d.y * c + c * 0.3, c * 0.76, c * 0.4);
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = selected ? '#c98a3a' : '#7a4e22';
      ctx.fillRect(d.x * c + c * 0.12, d.y * c + c * 0.3, c * 0.76, c * 0.4);
      ctx.fillStyle = '#e0b060';
      ctx.fillRect(d.x * c + c * 0.62, d.y * c + c * 0.45, c * 0.08, c * 0.1);
    }
    if (d.key) {
      // Cerradura de color
      ctx.fillStyle = KEY_COLOR_DEFS[d.key].color;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx(d.x), cy(d.y), c * 0.17, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#000';
      ctx.fillRect(cx(d.x) - c * 0.025, cy(d.y) - c * 0.07, c * 0.05, c * 0.12);
    }
    if (d.lockedBy && d.lockedBy.length > 1 && d.logic === 'ANY') badge(ctx, d.x * c + c * 0.82, d.y * c + c * 0.18, c, '1+', '#7ad0ff');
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
    if (lv.timer) badge(ctx, lv.x * c + c * 0.5, lv.y * c + c * 0.2, c, `${lv.timer}s`, '#ffd27a');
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
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(cx(e.x), cy(e.y), c * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `${Math.round(c * 0.56)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ENEMY_ICONS[e.type] ?? '💀', cx(e.x), cy(e.y) + c * 0.03);
    const [dx, dy] = DIR_VEC[e.facing];
    ctx.strokeStyle = '#ff5a4a';
    ctx.lineWidth = Math.max(2, c * 0.08);
    ctx.beginPath();
    ctx.moveTo(cx(e.x) + dx * c * 0.34, cy(e.y) + dy * c * 0.34);
    ctx.lineTo(cx(e.x) + dx * c * 0.5, cy(e.y) + dy * c * 0.5);
    ctx.stroke();
  }

  // --- Enlaces disparador → puerta ---------------------------------------------
  const triggers = new Map<string, { x: number; y: number }>();
  for (const lv of m.levers ?? []) triggers.set(lv.id, lv);
  for (const p of m.plates ?? []) triggers.set(p.id, p);
  ctx.setLineDash([Math.max(3, c * 0.15), Math.max(3, c * 0.12)]);
  for (const d of m.doors ?? []) {
    const sel = o.selected?.kind === 'door' && d.id === o.selected.id;
    for (const cond of d.lockedBy ?? []) {
      const { id, negated } = parseCondition(cond);
      const t = triggers.get(id);
      if (!t) continue;
      // Amarillo: debe estar activo. Rojo: debe estar inactivo.
      const rgb = negated ? '255,110,90' : '255,210,122';
      ctx.strokeStyle = `rgba(${rgb},${sel ? 0.95 : 0.4})`;
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx(t.x), cy(t.y));
      ctx.lineTo(cx(d.x), cy(d.y));
      ctx.stroke();
      if (negated && sel) {
        ctx.setLineDash([]);
        badge(ctx, cx(t.x) + (cx(d.x) - cx(t.x)) * 0.25, cy(t.y) + (cy(d.y) - cy(t.y)) * 0.25, c, 'NO', '#ff6e5a');
        ctx.setLineDash([Math.max(3, c * 0.15), Math.max(3, c * 0.12)]);
      }
    }
  }
  ctx.setLineDash([]);

  // Selección (cualquier objeto)
  if (o.selected && o.selected.kind !== 'door') {
    const lists = { lever: m.levers, plate: m.plates, chest: m.chests, item: m.items, enemy: m.enemies } as const;
    const obj = (lists[o.selected.kind] ?? []).find((x) => x.id === o.selected?.id);
    if (obj) {
      ctx.strokeStyle = '#ffd27a';
      ctx.lineWidth = 2;
      ctx.strokeRect(obj.x * c + 2, obj.y * c + 2, c - 4, c - 4);
    }
  }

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
    // Encima solo un borde: el contenido de la casilla sigue a la vista.
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(o.hover.x * c + 0.5, o.hover.y * c + 0.5, c - 1, c - 1);
  }
  // Frente de los cofres: lo último, para que ni la selección, ni los
  // problemas, ni el cursor tapen el punto que indica hacia dónde mira.
  for (const ch of m.chests ?? []) {
    const [dx, dy] = DIR_VEC[ch.facing];
    ctx.fillStyle = '#ffd27a';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx(ch.x) + dx * c * 0.42, cy(ch.y) + dy * c * 0.42, Math.max(2, c * 0.07), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (o.preview) {
    ctx.fillStyle = o.preview.color;
    for (const p of o.preview.cells) ctx.fillRect(p.x * c, p.y * c, c, c);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    for (const p of o.preview.cells) ctx.strokeRect(p.x * c + 0.5, p.y * c + 0.5, c - 1, c - 1);
    ctx.setLineDash([]);
  }
}

/** Etiqueta pequeña (temporizadores, lógica, enlaces invertidos). */
function badge(ctx: CanvasRenderingContext2D, x: number, y: number, c: number, text: string, color: string): void {
  const size = Math.max(8, Math.round(c * 0.3));
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 4;
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(x - w / 2, y - size / 2 - 1, w, size + 2);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y + 0.5);
}

/** Llave de color vista desde arriba. */
export function drawKey(ctx: CanvasRenderingContext2D, x: number, y: number, c: number, color: string): void {
  ctx.strokeStyle = '#000';
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, c * 0.04);
  ctx.beginPath();
  ctx.arc(x - c * 0.16, y, c * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(x - c * 0.06, y - c * 0.04, c * 0.34, c * 0.08);
  ctx.fillRect(x + c * 0.16, y, c * 0.06, c * 0.12);
  ctx.fillRect(x + c * 0.06, y, c * 0.05, c * 0.09);
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(x - c * 0.16, y, c * 0.045, 0, Math.PI * 2);
  ctx.fill();
}
