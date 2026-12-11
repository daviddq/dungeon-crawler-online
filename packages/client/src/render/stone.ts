// Generador procedural de sillería realista (estilo dungeon crawler clásico de
// alta fidelidad): bloques irregulares con aristas desconchadas, picaduras,
// grietas, mortero hundido, suciedad/humedad y musgo. Produce un mapa de
// alturas del que se derivan color, normales, rugosidad y desplazamiento.
//
// Todas las texturas tienen junta de mortero en los bordes (u=0/1, v=0/1):
// así variantes distintas encajan entre sí y el desplazamiento es 0 en los
// bordes, por lo que no se abren grietas en las esquinas de la geometría.

export type RGB = [number, number, number];

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Campo de ruido fBm precalculado (W x H). Cada octava interpola una rejilla
 * aleatoria de cellsX x cellsY celdas con interpolación suave. Precalcular
 * índices por fila/columna hace el bucle interno muy barato (~10 ops/px).
 */
function noiseField(seed: number, W: number, H: number, cellsX: number, cellsY: number, octaves: number): Float32Array {
  const out = new Float32Array(W * H);
  const rnd = mulberry32(seed);
  let amp = 1;
  let norm = 0;
  const ix0 = new Int32Array(W);
  const ux = new Float32Array(W);
  for (let o = 0; o < octaves; o++) {
    const cx = Math.max(1, Math.round(cellsX * 2 ** o));
    const cy = Math.max(1, Math.round(cellsY * 2 ** o));
    const gw = cx + 2;
    const grid = new Float32Array(gw * (cy + 2));
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    for (let x = 0; x < W; x++) {
      const f = (x / W) * cx;
      const i = Math.floor(f);
      const t = f - i;
      ix0[x] = i;
      ux[x] = t * t * (3 - 2 * t);
    }
    for (let y = 0; y < H; y++) {
      const fy = (y / H) * cy;
      const iy = Math.floor(fy);
      const ty = fy - iy;
      const v = ty * ty * (3 - 2 * ty);
      const r0 = iy * gw;
      const r1 = r0 + gw;
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const i = ix0[x] as number;
        const u = ux[x] as number;
        const a = grid[r0 + i] as number;
        const b = grid[r0 + i + 1] as number;
        const c = grid[r1 + i] as number;
        const d = grid[r1 + i + 1] as number;
        const top = a + (b - a) * u;
        const bot = c + (d - c) * u;
        out[row + x] = (out[row + x] as number) + (top + (bot - top) * v) * amp;
      }
    }
    norm += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] as number) / norm;
  return out;
}

/** Campo constante (para efectos desactivados, sin coste). */
function flatField(W: number, H: number, value: number): Float32Array {
  return new Float32Array(W * H).fill(value);
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface StoneOptions {
  width: number;
  height: number;
  seed: number;
  /** Alturas relativas de las hileras, de arriba (imagen y=0) a abajo. */
  rows: number[];
  /** Ancho de bloque como fracción del ancho total. */
  blockWidth: [number, number];
  /** Ancho de la junta en px. */
  joint: number;
  palette: RGB[];
  mortar: RGB;
  /** Suciedad / humedad en la parte baja (paredes). */
  grimeBottom: number;
  /** Chorreones verticales de humedad desde arriba. */
  streaks: number;
  moss: number;
  /** Fuerza del relieve en el mapa de normales. */
  normalStrength: number;
  roughness: [number, number];
  /** Brillo húmedo (reduce rugosidad en zonas sucias/húmedas). */
  wetness: number;
  crackChance: number;
}

export interface StoneMaps {
  width: number;
  height: number;
  color: Uint8ClampedArray;
  normal: Uint8ClampedArray;
  roughness: Uint8ClampedArray;
  displacement: Uint8ClampedArray;
}

interface Block {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  radius: number;
  inset: number;
  bevel: number;
  base: number;
  tiltX: number;
  tiltY: number;
  color: RGB;
  cracked: boolean;
  chip: number;
}

function layout(o: StoneOptions, rnd: () => number): { blocks: Block[]; rowOf: Int16Array; colOf: Int16Array[] } {
  const W = o.width;
  const H = o.height;
  const total = o.rows.reduce((a, b) => a + b, 0);
  const blocks: Block[] = [];
  const rowOf = new Int16Array(H);
  const colOf: Int16Array[] = [];
  let y = 0;
  o.rows.forEach((frac, r) => {
    const y1 = r === o.rows.length - 1 ? H : Math.round(y + (frac / total) * H);
    for (let yy = y; yy < y1; yy++) rowOf[yy] = r;
    const cols = new Int16Array(W);
    let x = 0;
    const minW = o.blockWidth[0] * W;
    const maxW = o.blockWidth[1] * W;
    while (x < W) {
      let w = minW + rnd() * (maxW - minW);
      if (W - (x + w) < minW * 0.6) w = W - x;
      const x1 = Math.min(W, Math.round(x + w));
      const tint = o.palette[Math.floor(rnd() * o.palette.length)] as RGB;
      const k = 0.88 + rnd() * 0.24;
      blocks.push({
        x0: x,
        x1,
        y0: y,
        y1,
        radius: 4 + rnd() * 14,
        inset: o.joint * (0.25 + rnd() * 0.35),
        bevel: 6 + rnd() * 16,
        base: 0.62 + rnd() * 0.22,
        tiltX: (rnd() - 0.5) * 0.18,
        tiltY: (rnd() - 0.5) * 0.18,
        color: [tint[0] * k, tint[1] * k, tint[2] * k],
        cracked: rnd() < o.crackChance,
        chip: 0.6 + rnd() * 0.9,
      });
      for (let xx = x; xx < x1; xx++) cols[xx] = blocks.length - 1;
      x = x1;
    }
    colOf.push(cols);
    y = y1;
  });
  return { blocks, rowOf, colOf };
}

/** Genera todos los mapas de una superficie de piedra. */
export function generateStone(o: StoneOptions): StoneMaps {
  const W = o.width;
  const H = o.height;
  const N = W * H;
  const rnd = mulberry32(o.seed);
  const { blocks, rowOf, colOf } = layout(o, rnd);
  const s = W / 1024; // escala de detalles relativa a 1024 px

  // Campos de ruido (proporción del lienzo: celdas en X e Y).
  const nChipA = noiseField(o.seed + 11, W, H, 48, 48, 3);
  const nChipB = noiseField(o.seed + 13, W, H, 12, 12, 2);
  const nSurf = noiseField(o.seed + 17, W, H, 6, 6, 4);
  const nFine = noiseField(o.seed + 19, W, H, 96, 96, 2);
  // Relieve medio: bultos de cincel que dan volumen a cada bloque.
  const nMid = noiseField(o.seed + 43, W, H, 20, 20, 3);
  const nPit = noiseField(o.seed + 23, W, H, 72, 72, 2);
  const nCrack = o.crackChance > 0 ? noiseField(o.seed + 29, W, H, 9, 7, 3) : flatField(W, H, 0);
  const nCrackMask = o.crackChance > 0 ? noiseField(o.seed + 47, W, H, 4, 4, 2) : flatField(W, H, 0);
  const nGrime = o.grimeBottom > 0 ? noiseField(o.seed + 31, W, H, 5, 5, 3) : flatField(W, H, 0);
  // Chorreones: varían rápido en horizontal y despacio en vertical.
  const nStreak = o.streaks > 0 ? noiseField(o.seed + 37, W, H, 40, 3, 2) : flatField(W, H, 0);
  const nMoss = o.moss > 0 ? noiseField(o.seed + 41, W, H, 14, 14, 3) : flatField(W, H, 0);

  const height = new Float32Array(N);
  const albedo = new Float32Array(N * 3);
  const rough = new Float32Array(N);
  const wet = new Float32Array(N);

  for (let y = 0; y < H; y++) {
    const row = rowOf[y] as number;
    const cols = colOf[row] as Int16Array;
    const vy = y / H; // 0 arriba, 1 abajo
    for (let x = 0; x < W; x++) {
      const b = blocks[cols[x] as number] as Block;
      const i = y * W + x;
      // Distancia interior a un rectángulo redondeado.
      const qx = Math.min(x - b.x0, b.x1 - 1 - x) - b.inset;
      const qy = Math.min(y - b.y0, b.y1 - 1 - y) - b.inset;
      let inside: number;
      if (qx < b.radius && qy < b.radius) {
        const ex = b.radius - qx;
        const ey = b.radius - qy;
        inside = b.radius - Math.sqrt(ex * ex + ey * ey);
      }
      else inside = Math.min(qx, qy);
      // Aristas desconchadas e irregulares.
      inside += (((nChipA[i] as number) - 0.5) * 9 + ((nChipB[i] as number) - 0.5) * 12) * b.chip * s;
      const edge = smoothstep(0, b.bevel * s, inside);

      const surf = (nSurf[i] as number);
      const fine = (nFine[i] as number);
      const cx = (x - (b.x0 + b.x1) / 2) / W;
      const cy = (y - (b.y0 + b.y1) / 2) / H;
      const mid = nMid[i] as number;
      let stone =
        b.base + b.tiltX * cx * 4 + b.tiltY * cy * 4 + (surf - 0.5) * 0.3 + (mid - 0.5) * 0.34 + (fine - 0.5) * 0.07;
      // Picaduras: agrupadas en zonas (no repartidas como pimienta).
      const pitZone = smoothstep(0.5, 0.68, nChipB[i] as number);
      const pit = nPit[i] as number;
      if (pit > 0.7 && pitZone > 0) stone -= (pit - 0.7) * 1.6 * pitZone;
      // Grietas: pocas, finas y solo en algunas zonas del bloque.
      let crack = 0;
      if (b.cracked) {
        const c = Math.abs((nCrack[i] as number) - 0.5);
        crack = Math.max(0, 1 - c / 0.009) * smoothstep(0.55, 0.66, nCrackMask[i] as number) * smoothstep(4, 20, inside);
        stone -= crack * 0.25;
      }
      const mortarH = 0.08 + (fine - 0.5) * 0.06;
      const h = mortarH + (Math.max(mortarH, stone) - mortarH) * edge;
      height[i] = h;

      // ---- color
      let r: number;
      let g: number;
      let bl: number;
      const inMortar = 1 - edge;
      const shade = 0.8 + (surf - 0.5) * 0.45 + (mid - 0.5) * 0.35 + (fine - 0.5) * 0.16 - crack * 0.2;
      r = b.color[0] * shade;
      g = b.color[1] * shade;
      bl = b.color[2] * shade;
      // Los cantos redondeados se oscurecen al caer hacia la junta.
      const lip = 0.62 + 0.38 * smoothstep(0.15, 1, edge);
      r *= lip;
      g *= lip;
      bl *= lip;
      const mk = 0.75 + fine * 0.5;
      r = r * edge + o.mortar[0] * mk * inMortar;
      g = g * edge + o.mortar[1] * mk * inMortar;
      bl = bl * edge + o.mortar[2] * mk * inMortar;
      // Suciedad y humedad abajo + chorreones desde arriba.
      const grime = o.grimeBottom * smoothstep(0.55, 1, vy) * (0.6 + (nGrime[i] as number) * 0.8);
      const streak = o.streaks * smoothstep(0.55, 0.8, (nStreak[i] as number)) * (1 - vy * 0.6);
      const dirt = Math.min(0.75, grime + streak * 0.5 + inMortar * 0.15);
      r *= 1 - dirt * 0.55;
      g *= 1 - dirt * 0.52;
      bl *= 1 - dirt * 0.48;
      // Musgo en juntas y zonas bajas.
      const mossAmt = o.moss * smoothstep(0.58, 0.75, (nMoss[i] as number)) * (inMortar * 0.9 + smoothstep(0.7, 1, vy) * 0.5);
      if (mossAmt > 0) {
        const m = Math.min(1, mossAmt);
        r = r * (1 - m) + 52 * m;
        g = g * (1 - m) + 66 * m;
        bl = bl * (1 - m) + 34 * m;
      }
      albedo[i * 3] = r;
      albedo[i * 3 + 1] = g;
      albedo[i * 3 + 2] = bl;
      wet[i] = Math.min(1, grime + streak) * o.wetness;
      rough[i] = o.roughness[0] + (o.roughness[1] - o.roughness[0]) * (0.4 + (1 - fine) * 0.4 + inMortar * 0.4);
    }
  }

  // ---- oclusión de cavidades (altura difuminada - altura) para oscurecer huecos
  const blur = boxBlur(height, W, H, Math.round(10 * s));
  const color = new Uint8ClampedArray(N * 4);
  const rghOut = new Uint8ClampedArray(N * 4);
  const dispOut = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < N; i++) {
    const h = height[i] as number;
    const cavity = Math.max(0, Math.min(1, ((blur[i] as number) - h) * 3.2));
    const ao = (1 - cavity * 0.55) * (0.6 + 0.4 * smoothstep(0.05, 0.55, h));
    color[i * 4] = (albedo[i * 3] as number) * ao;
    color[i * 4 + 1] = (albedo[i * 3 + 1] as number) * ao;
    color[i * 4 + 2] = (albedo[i * 3 + 2] as number) * ao;
    color[i * 4 + 3] = 255;
    const rg = Math.max(0.2, (rough[i] as number) - (wet[i] as number) * 0.45);
    rghOut[i * 4] = rghOut[i * 4 + 1] = rghOut[i * 4 + 2] = rg * 255;
    rghOut[i * 4 + 3] = 255;
    // Desplazamiento: el mortero queda en 0 (bordes sin grietas).
    const d = Math.max(0, (h - 0.16) / 0.84);
    dispOut[i * 4] = dispOut[i * 4 + 1] = dispOut[i * 4 + 2] = d * 255;
    dispOut[i * 4 + 3] = 255;
  }

  return { width: W, height: H, color, normal: normalsFromHeight(height, W, H, o.normalStrength * s), roughness: rghOut, displacement: dispOut };
}

/** Desenfoque de caja separable (bordes en modo clamp). */
function boxBlur(src: Float32Array, W: number, H: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < H; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * W + Math.min(W - 1, Math.max(0, x))] as number;
    for (let x = 0; x < W; x++) {
      tmp[y * W + x] = acc * k;
      acc += (src[y * W + Math.min(W - 1, x + r + 1)] as number) - (src[y * W + Math.max(0, x - r)] as number);
    }
  }
  for (let x = 0; x < W; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(H - 1, Math.max(0, y)) * W + x] as number;
    for (let y = 0; y < H; y++) {
      out[y * W + x] = acc * k;
      acc += (tmp[Math.min(H - 1, y + r + 1) * W + x] as number) - (tmp[Math.max(0, y - r) * W + x] as number);
    }
  }
  return out;
}

/**
 * Mapa de normales en espacio tangente (convención OpenGL, +Y arriba) a partir
 * de la altura. La imagen tiene y hacia abajo y la textura se voltea (flipY),
 * por eso dh/dv = -(dh/dy).
 */
function normalsFromHeight(h: Float32Array, W: number, H: number, strength: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(H - 1, y + 1);
    for (let x = 0; x < W; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(W - 1, x + 1);
      const dhdu = ((h[y * W + xp] as number) - (h[y * W + xm] as number)) * 0.5;
      const dhdv = -((h[yp * W + x] as number) - (h[ym * W + x] as number)) * 0.5;
      let nx = -dhdu * strength;
      let ny = -dhdv * strength;
      let nz = 1;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * W + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255;
      out[i + 1] = (ny * 0.5 + 0.5) * 255;
      out[i + 2] = (nz * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}
