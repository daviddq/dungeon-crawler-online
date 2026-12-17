// Renderizado 3D de la mazmorra: geometría procedural, antorchas con luz
// dinámica y sombras, mecanismos animados y entidades como billboards.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  DIR_VECTORS,
  MOVING_WALL_MS,
  DIRECTIONS,
  dirIndex,
  getTile,
  isWall,
  KEY_COLOR_DEFS,
  opposite,
  SKILLS,
  type Biome,
  type Chest,
  type Direction,
  type Item,
  type KeyColor,
  type PlateFilter,
  type DungeonMap,
  type Entity,
  type GameEvent,
  type GameSnapshot,
} from '@dungeon/shared';
import type { DungeonMaterials } from './textures';
import {
  adventurerTexture,
  createHealthBar,
  flameTexture,
  glowTexture,
  type LootIcon,
  lootTagTexture,
  skeletonTexture,
  speechBubbleTexture,
  speechDurationMs,
  textSprite,
} from './sprites';
import { PORTAL_HOLE, PORTAL_PALETTES, PORTAL_VIEW, portalSpiralTexture, portalViewTexture } from './portal';
import {
  CELL_FEET,
  isSheetLoaded,
  poseCell,
  preloadSheets,
  sheetFor,
  sheetTexture,
  sheetWorldSize,
  showCell,
  type SheetDef,
  type SheetPose,
  type SheetView,
} from './spriteSheets';

/** Duraciones de las poses puntuales (ms). */
const ATTACK_POSE_MS = 320;
const CAST_POSE_MS = 420;
const HURT_POSE_MS = 260;
const BLOCK_POSE_MS = 450;
const STEP_POSE_MS = 280;
const DYING_POSE_MS = 300;
/** Los restos quedan en el suelo este tiempo y luego se desvanecen. */
const CORPSE_MS = 8000;
const CORPSE_FADE_MS = 1000;
/** Producto escalar orientación·cámara a partir del cual se ve de frente / de espaldas. */
const FACING_THRESHOLD = 0.6;

export const TILE = 2;
export const WALL_H = 2.4;
const EYE_HEIGHT = 1.12;
/** Altura del borde del cofre, de donde sale el botín. */
const CHEST_TOP = 0.5;
const CAM_BACK = 0.55;
const PIT_DEPTH = 5;
/** Duración de la interpolación de movimiento / giro (ms). */
export const MOVE_LERP_MS = 150;
/**
 * Luces reales de antorcha. Cada una lleva un cubemap de sombras, que ocupa
 * una unidad de textura en el shader de la piedra (que ya usa 3 de 16); con
 * muchas antorchas el shader no compilaba y la mazmorra desaparecía. Por eso
 * hay un número fijo de luces que se asignan a las antorchas más cercanas.
 */
const MAX_TORCH_LIGHTS = 8;
const TORCH_INTENSITY = 9;
/** Velocidad del fundido al reasignar una luz (1/s). */
const TORCH_FADE_SPEED = 4;
/**
 * Luz del propio jugador. Su alcance (en unidades; una casilla = TILE) acota
 * lo que se ve sin antorchas a unas 4 casillas; la niebla oscurece el resto.
 */
const PLAYER_LIGHT = { intensity: 6.5, range: 8.5, decay: 1.3 };
/** Muro móvil: segundos que tarda en abrirse del todo (lo fija la regla) y fracción del recorrido que retrocede antes de hundirse. */
const MOVING_WALL_S = MOVING_WALL_MS / 1000;
const MOVING_WALL_BACK = 0.4;
/**
 * Bocadillos de chat. Sobre los demás: unidades de mundo por píxel del lienzo,
 * altura de la base (encima del nombre) y crecimiento con la distancia para que
 * sigan siendo legibles lejos. El propio, pegado a la cámara (en primera persona
 * no se ve el personaje): unidades por píxel a 1 de profundidad y altura de su base.
 */
const BUBBLE_PX = 1 / 330;
const BUBBLE_BASE_Y = 2.3;
const BUBBLE_MIN_Y = 1.3;
const BUBBLE_REF_DIST = 3.2;
const BUBBLE_MAX_GROW = 4;
const SELF_BUBBLE_PX = 0.0011;
const SELF_BUBBLE_Y = -0.2;
/** Portal de salida: lado de la espiral, altura de su centro y chispas que absorbe. */
const PORTAL_SIZE = 1.85;
const PORTAL_Y = 1.2;
const PORTAL_MOTES = 18;
const BUBBLE_POP_MS = 140;
const BUBBLE_FADE_MS = 400;
/** Niebla lineal: profundidad en vista (unidades) donde empieza y donde ya lo cubre todo. */
const FOG_NEAR = 3;
const FOG_FAR = 15;
/**
 * La geometría fija se agrupa en trozos de CHUNK_TILES×CHUNK_TILES casillas.
 * Un trozo cuya parte más cercana queda más allá de VIEW_DEPTH (en profundidad
 * de vista) solo se vería del color de la niebla, así que no se dibuja.
 */
const CHUNK_TILES = 8;
const VIEW_DEPTH = FOG_FAR + 0.5;

const worldX = (x: number) => x * TILE;
const worldZ = (y: number) => y * TILE;
/** Yaw para que el +Z local apunte en `dir` (normal de una cara). */
const normalYaw = (dir: Direction) => ({ N: Math.PI, E: Math.PI / 2, S: 0, W: -Math.PI / 2 })[dir];
/** Yaw de cámara mirando hacia `dir` (la cámara mira a -Z). */
const cameraYaw = (dir: Direction) => -dirIndex(dir) * (Math.PI / 2);
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

interface Torch {
  worldPos: THREE.Vector3;
  flame: THREE.Sprite;
  glow: THREE.Sprite;
  seed: number;
  /** Parpadeo actual, entre -1 y 1. */
  flicker: number;
}

/** Luz de antorcha del grupo fijo: sigue a `torch` y se funde hacia `next`. */
interface TorchLight {
  light: THREE.PointLight;
  torch: Torch | null;
  next: Torch | null;
  fade: number;
}

interface Mechanism {
  pos: THREE.Vector3;
  open: number;
  target: number;
  object: THREE.Object3D;
  lift: number;
  /** Cerradura de color (se oculta al abrirla con su llave). */
  lock: THREE.Object3D | null;
  /** Muro móvil: dirección (unitaria, en XZ) hacia la que retrocede. */
  slide?: THREE.Vector3;
}

interface ChestVisual {
  pos: THREE.Vector3;
  pivot: THREE.Object3D;
  open: number;
  target: number;
  glow: THREE.Sprite;
  /** Monedas a la vista dentro del cofre; se ocultan al saquearlo. */
  coins: THREE.Mesh;
}

interface ItemVisual {
  group: THREE.Group;
  /** Parte que flota y gira (llaves y pociones); null = montón de oro en el suelo. */
  float: THREE.Object3D | null;
  seed: number;
  /** Instante en que se recogió (null = sigue en el suelo). */
  takenAt: number | null;
}

interface LeverVisual {
  pos: THREE.Vector3;
  pivot: THREE.Object3D;
  angle: number;
  target: number;
}

interface PlateVisual {
  pos: THREE.Vector3;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  pressed: number;
  target: number;
}

interface EntityVisual {
  id: string;
  group: THREE.Group;
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  hp: ReturnType<typeof createHealthBar> | null;
  alert: THREE.Sprite | null;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t0: number;
  flashUntil: number;
  lungeUntil: number;
  lungeDir: THREE.Vector3;
  deathAt: number | null;
  windup: boolean;
  /** Animación por hoja de sprites (null = sprite procedural estático). */
  sheet: { def: SheetDef; base: THREE.Texture; tex: THREE.Texture } | null;
  facing: Direction;
  attackUntil: number;
  castUntil: number;
  blockUntil: number;
  /** Halo de la bendición (solo jugadores). */
  ward: THREE.Sprite | null;
  wardUntil: number;
  hurtUntil: number;
  stepUntil: number;
  stepCount: number;
  bubble: SpeechBubble | null;
}

interface SpeechBubble {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  t0: number;
  until: number;
  /** Tamaño en píxeles del lienzo. */
  width: number;
  height: number;
}

interface Fx {
  object: THREE.Object3D;
  update(t: number): boolean; // false => eliminar
}

/** Trozo de mapa: muros, suelo y techo instanciados y los objetos fijos que caen en él. */
interface Chunk {
  group: THREE.Group;
  box: THREE.Box3;
  center: THREE.Vector3;
  half: THREE.Vector3;
}

/** Caras iguales (misma geometría y material) de un trozo, una matriz por cara. */
interface Batch {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  cast: boolean;
  matrices: THREE.Matrix4[];
}

const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const UNIT = new THREE.Vector3(1, 1, 1);
/** Matriz de una cara: rotación (Y, luego X, luego Z, como Euler 'YXZ') y traslación. */
function faceMatrix(x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): THREE.Matrix4 {
  tmpQuat.setFromEuler(tmpEuler.set(rx, ry, rz, 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), tmpQuat, UNIT);
}

export class DungeonRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private materials: DungeonMaterials;
  private mapGroup = new THREE.Group();
  private chunks = new Map<number, Chunk>();
  /** Geometrías compartidas por las instancias del mapa actual (se liberan al cambiar de mapa). */
  private mapGeos: THREE.BufferGeometry[] = [];
  /** Dirección de la mirada en XZ (la cámara nunca cabecea). */
  private readonly viewFwd = new THREE.Vector3(0, 0, -1);
  private torches: Torch[] = [];
  private torchLights: TorchLight[] = [];
  private torchLightsAt = new THREE.Vector3(Infinity, 0, 0);
  private doors = new Map<string, Mechanism>();
  private levers = new Map<string, LeverVisual>();
  private plates = new Map<string, PlateVisual>();
  private spikes = new Map<string, { group: THREE.Group; until: number; y: number }>();
  private chests = new Map<string, ChestVisual>();
  private items = new Map<string, ItemVisual>();
  private readonly goldMat = new THREE.MeshStandardMaterial({ color: 0xffc94a, metalness: 0.85, roughness: 0.32, emissive: 0x4a2e00 });
  private readonly keyMats = new Map<KeyColor, THREE.MeshStandardMaterial>();
  private readonly brassMat = new THREE.MeshStandardMaterial({ color: 0x9a7440, metalness: 0.6, roughness: 0.42, emissive: 0x1a1006 });
  private chestWoodMat: THREE.MeshStandardMaterial | null = null;
  private readonly chestInsideMat = new THREE.MeshStandardMaterial({ color: 0x1a0f07, roughness: 1 });
  private readonly coinGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.016, 12).rotateX(Math.PI / 2);
  private readonly keyGlows = new Map<KeyColor, THREE.Texture>();
  private readonly darkBoltTex = glowTexture('#e6ffd0', 'rgba(60,220,80,0)');
  private exitFx: {
    ring: THREE.Mesh;
    glow: THREE.Sprite;
    portal: {
      group: THREE.Group;
      view: THREE.Sprite;
      spirals: THREE.Sprite[];
      motes: { sprite: THREE.Sprite; seed: number }[];
    } | null;
  } | null = null;
  private readonly portalAim = new THREE.Vector3();
  private entities = new Map<string, EntityVisual>();
  private fx: Fx[] = [];
  private readonly skeletonTex = skeletonTexture();
  private readonly flameTex = flameTexture();
  private readonly glowTex = glowTexture();
  private readonly boltTex = glowTexture('#f2e6ff', 'rgba(140,60,255,0)');
  private readonly holyTex = glowTexture('#fff8dc', 'rgba(255,190,60,0)');
  private readonly playerLight: THREE.PointLight;
  private myId: string | null = null;
  /** Bocadillo del propio jugador, fijo en pantalla. */
  private selfBubble: SpeechBubble | null = null;

  // Cámara interpolada
  private cam = { fromX: 0, fromZ: 0, fromYaw: 0, toX: 0, toZ: 0, toYaw: 0, t0: 0, moved: false };
  private bumpDir = new THREE.Vector3();
  private bumpUntil = 0;
  private shakeUntil = 0;
  /** Un muro móvil cercano se movía en el último fotograma. */
  private rumbling = false;

  constructor(canvas: HTMLCanvasElement, materials: DungeonMaterials) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 60);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.scene.background = new THREE.Color(0x020101);
    this.scene.fog = new THREE.Fog(0x030201, FOG_NEAR, FOG_FAR);
    this.scene.add(new THREE.HemisphereLight(0x5a6478, 0x241a12, 0.8));

    // Linterna/aura del propio jugador: evita la oscuridad total en pasillos.
    this.playerLight = new THREE.PointLight(0xffd2a8, PLAYER_LIGHT.intensity, PLAYER_LIGHT.range, PLAYER_LIGHT.decay);
    this.playerLight.position.set(0, 0.1, 0.2);
    this.camera.add(this.playerLight);

    this.materials = materials;
    this.scene.add(this.mapGroup);
    preloadSheets();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ======================================================================
  // Construcción del mapa
  // ======================================================================
  /** `portal`: bioma al que lleva la salida (null = runa sin portal). */
  buildMap(map: DungeonMap, portal: Biome | null = null): void {
    this.mapGroup.clear();
    this.exitFx = null;
    this.chunks.clear();
    for (const g of this.mapGeos) g.dispose();
    this.mapGeos = [];
    for (const tl of this.torchLights) tl.light.dispose();
    this.torchLights = [];
    this.torchLightsAt.set(Infinity, 0, 0);
    this.torches = [];
    this.doors.clear();
    this.levers.clear();
    this.plates.clear();
    this.spikes.clear();
    this.chests.clear();
    this.items.clear();

    const mats = this.materials;
    const hi = mats.quality === 'high';
    // Subdivisión para el desplazamiento real (displacementMap).
    const seg = hi ? { wallX: 32, wallY: 36, floor: 20, ceil: 8 } : { wallX: 1, wallY: 1, floor: 1, ceil: 1 };
    const variant = (n: number, ...k: number[]) => {
      let h = 2166136261;
      for (const v of k) h = Math.imul(h ^ (v + 0x9e3779b9), 16777619);
      return ((h >>> 0) % n + n) % n;
    };
    // Todas las caras de un tipo comparten una geometría; cada una es una
    // instancia con su matriz. Así un mapa grande no multiplica la memoria.
    const shared = (g: THREE.BufferGeometry) => (this.mapGeos.push(g), g);
    const wallGeo = shared(new THREE.PlaneGeometry(TILE, WALL_H, seg.wallX, seg.wallY));
    const floorGeo = shared(new THREE.PlaneGeometry(TILE, TILE, seg.floor, seg.floor));
    const flatGeo = shared(new THREE.PlaneGeometry(TILE, TILE));
    const ceilGeo = shared(new THREE.PlaneGeometry(TILE, TILE, seg.ceil, seg.ceil));
    const pitWallGeo = shared(new THREE.PlaneGeometry(TILE, PIT_DEPTH));
    const batches = new Map<Chunk, Map<string, Batch>>();
    const add = (x: number, y: number, key: string, geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean, m: THREE.Matrix4) => {
      const chunk = this.chunkAt(x, y);
      let list = batches.get(chunk);
      if (!list) batches.set(chunk, (list = new Map()));
      let b = list.get(key);
      if (!b) list.set(key, (b = { geo, mat, cast, matrices: [] }));
      b.matrices.push(m);
    };

    for (const row of map.tiles) {
      for (const tile of row) {
        if (tile.type === 'WALL') continue;
        const { x, y } = tile;
        const cx = worldX(x);
        const cz = worldZ(y);
        add(x, y, 'ceil', ceilGeo, mats.ceiling, false, faceMatrix(cx, WALL_H, cz, 0, Math.PI / 2));
        if (tile.type === 'FLOOR') {
          const flat = !!(tile.floor?.isExit || tile.floor?.plateId || tile.floor?.trapType === 'SPIKES' || tile.floor?.chestId || tile.floor?.itemId);
          // Rotación aleatoria de 90° para romper la repetición.
          const m = faceMatrix(cx, 0, cz, 0, -Math.PI / 2, (variant(4, y, x, 7) * Math.PI) / 2);
          if (flat) add(x, y, 'flat', flatGeo, mats.floorFlat, false, m);
          else {
            const fv = variant(mats.floors.length, x, y);
            add(x, y, `f${fv}`, floorGeo, mats.floors[fv] as THREE.Material, false, m);
          }
        } else {
          // Foso: pozo con paredes que caen hacia la oscuridad.
          for (const d of DIRECTIONS) {
            const v = DIR_VECTORS[d];
            const m = faceMatrix(cx + (v.dx * TILE) / 2, -PIT_DEPTH / 2, cz + (v.dy * TILE) / 2, normalYaw(opposite(d)));
            add(x, y, 'pitWall', pitWallGeo, mats.walls[0] as THREE.Material, true, m);
          }
          add(x, y, 'pit', flatGeo, mats.pitBottom, false, faceMatrix(cx, -PIT_DEPTH, cz, 0, -Math.PI / 2));
        }
        for (const d of DIRECTIONS) {
          const v = DIR_VECTORS[d];
          if (!isWall(map, x + v.dx, y + v.dy)) continue;
          const wv = variant(mats.walls.length, x, y, dirIndex(d));
          const m = faceMatrix(cx + (v.dx * TILE) / 2, WALL_H / 2, cz + (v.dy * TILE) / 2, normalYaw(opposite(d)));
          add(x, y, `w${wv}`, wallGeo, mats.walls[wv] as THREE.Material, true, m);
        }
        if (tile.door?.kind === 'WALL') this.buildMovingWall(tile.x, tile.y, tile.door.id, tile.door.isOpen, tile.door.slide ?? 'N', seg);
        else if (tile.door) this.buildDoor(map, tile.x, tile.y, tile.door.id, tile.door.kind, tile.door.isOpen, tile.door.key);
        if (tile.floor?.plateId) this.buildPlate(tile.x, tile.y, tile.floor.plateId, tile.floor.plateBy);
        if (tile.floor?.trapType === 'SPIKES') this.buildSpikes(tile.x, tile.y);
        if (tile.floor?.isExit) this.buildExit(tile.x, tile.y, portal);
        const chest = tile.floor?.chestId ? map.chests.get(tile.floor.chestId) : undefined;
        if (chest) this.buildChest(chest);
        const item = tile.floor?.itemId ? map.items.get(tile.floor.itemId) : undefined;
        if (item) this.buildItem(item);
      }
    }

    for (const [chunk, list] of batches) {
      for (const b of list.values()) {
        const mesh = new THREE.InstancedMesh(b.geo, b.mat, b.matrices.length);
        b.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
        // Sin esto el recorte por frustum usaría la esfera de la geometría base (una sola cara).
        mesh.computeBoundingSphere();
        mesh.castShadow = b.cast;
        mesh.receiveShadow = true;
        chunk.group.add(mesh);
      }
    }

    // Elementos de pared: antorchas y palancas.
    for (const row of map.tiles) {
      for (const tile of row) {
        if (tile.type !== 'WALL' || !tile.wall) continue;
        if (tile.wall.hasTorch) {
          const face = tile.wall.torchFace ?? this.firstOpenFace(map, tile.x, tile.y);
          if (face) this.buildTorch(tile.x, tile.y, face);
        }
        if (tile.wall.leverId && tile.wall.leverFace) this.buildLever(tile.x, tile.y, tile.wall.leverFace, tile.wall.leverId);
      }
    }
    // Los objetos fijos (antorchas, puertas, palancas, cofres…) van al trozo de
    // su casilla, para ocultarse con él. Las luces se quedan fuera: cambiar el
    // número de luces visibles obligaría a recompilar los shaders.
    const chunkGroups = new Set([...this.chunks.values()].map((c) => c.group));
    for (const obj of [...this.mapGroup.children]) {
      if (obj instanceof THREE.Light || chunkGroups.has(obj as THREE.Group)) continue;
      this.chunkAt(Math.round(obj.position.x / TILE), Math.round(obj.position.z / TILE)).group.add(obj);
    }
    for (let i = 0; i < Math.min(MAX_TORCH_LIGHTS, this.torches.length); i++) {
      this.torchLights.push({ light: this.torchLight(), torch: null, next: null, fade: 0 });
    }
  }

  /** Trozo que contiene la casilla (x, y); lo crea si no existe. */
  private chunkAt(x: number, y: number): Chunk {
    const cx = Math.floor(x / CHUNK_TILES);
    const cy = Math.floor(y / CHUNK_TILES);
    const key = cy * 4096 + cx;
    let chunk = this.chunks.get(key);
    if (!chunk) {
      // Caja de las casillas del trozo, con margen para lo que sobresale (muros
      // móviles que retroceden, objetos en las caras de los muros) y el foso.
      const m = 1;
      const box = new THREE.Box3(
        new THREE.Vector3((cx * CHUNK_TILES - 0.5) * TILE - m, -PIT_DEPTH, (cy * CHUNK_TILES - 0.5) * TILE - m),
        new THREE.Vector3(((cx + 1) * CHUNK_TILES - 0.5) * TILE + m, WALL_H + m, ((cy + 1) * CHUNK_TILES - 0.5) * TILE + m),
      );
      chunk = { group: new THREE.Group(), box, center: box.getCenter(new THREE.Vector3()), half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5) };
      this.chunks.set(key, chunk);
      this.mapGroup.add(chunk.group);
    }
    return chunk;
  }

  /**
   * Oculta los trozos que quedan enteros más allá de la niebla. Los que están
   * detrás de la cámara siguen visibles (Three los descarta por frustum en la
   * pasada principal) porque pueden hacer sombra a una antorcha cercana. Y si
   * una antorcha recalcula su mapa de sombras en este fotograma, todo lo que
   * alcanza su luz se dibuja en esa pasada, aunque esté lejos.
   */
  private updateChunks(): void {
    const cam = this.camera.position;
    const f = this.viewFwd;
    const relit: THREE.PointLight[] = [];
    for (const tl of this.torchLights) if (tl.torch && tl.light.shadow.needsUpdate) relit.push(tl.light);
    for (const c of this.chunks.values()) {
      const near =
        (c.center.x - cam.x) * f.x + (c.center.y - cam.y) * f.y + (c.center.z - cam.z) * f.z -
        (Math.abs(f.x) * c.half.x + Math.abs(f.y) * c.half.y + Math.abs(f.z) * c.half.z);
      c.group.visible = near < VIEW_DEPTH || relit.some((l) => c.box.distanceToPoint(l.position) < l.distance);
    }
  }

  /** Profundidad de vista de un punto (distancia a lo largo de la mirada). */
  private viewDepth(p: THREE.Vector3): number {
    const cam = this.camera.position;
    return (p.x - cam.x) * this.viewFwd.x + (p.z - cam.z) * this.viewFwd.z;
  }

  private torchLight(): THREE.PointLight {
    const light = new THREE.PointLight(0xffad6b, 0, 11, 1.7);
    light.castShadow = true;
    // La geometría es estática: los mapas de sombra solo se recalculan al
    // mover la luz o cuando se mueve un mecanismo cercano (ver markShadowsNear).
    light.shadow.autoUpdate = false;
    light.shadow.needsUpdate = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.camera.near = 0.1;
    light.shadow.camera.far = 12;
    light.shadow.bias = -0.004;
    light.shadow.radius = 3;
    this.mapGroup.add(light);
    return light;
  }

  /** Asigna las luces del grupo a las antorchas más cercanas a la cámara. */
  private assignTorchLights(): void {
    const cam = this.camera.position;
    if (this.torchLights.length === 0 || cam.distanceToSquared(this.torchLightsAt) < 0.25) return;
    this.torchLightsAt.copy(cam);
    const wanted = new Set(
      [...this.torches]
        .sort((a, b) => a.worldPos.distanceToSquared(cam) - b.worldPos.distanceToSquared(cam))
        .slice(0, this.torchLights.length),
    );
    // Las luces que ya están en una antorcha deseada se quedan; el resto se
    // funden hacia una antorcha deseada que no tenga luz.
    const free: TorchLight[] = [];
    for (const tl of this.torchLights) {
      if (tl.torch && wanted.has(tl.torch)) {
        wanted.delete(tl.torch);
        tl.next = tl.torch;
      } else {
        free.push(tl);
      }
    }
    const pending = [...wanted];
    for (const tl of free) tl.next = pending.shift() ?? null;
  }

  private updateTorchLights(dt: number): void {
    this.assignTorchLights();
    for (const tl of this.torchLights) {
      if (tl.torch !== tl.next) {
        tl.fade -= dt * TORCH_FADE_SPEED;
        if (tl.fade <= 0 || !tl.torch) {
          tl.fade = 0;
          tl.torch = tl.next;
          if (tl.torch) {
            tl.light.position.copy(tl.torch.worldPos);
            tl.light.shadow.needsUpdate = true;
          }
        }
      } else if (tl.torch) {
        tl.fade = Math.min(1, tl.fade + dt * TORCH_FADE_SPEED);
      }
      tl.light.intensity = tl.torch ? TORCH_INTENSITY * (0.86 + tl.torch.flicker * 0.12) * tl.fade : 0;
    }
  }

  private get wallMaterial(): THREE.MeshStandardMaterial {
    return this.materials.walls[0] as THREE.MeshStandardMaterial;
  }

  private firstOpenFace(map: DungeonMap, x: number, y: number): Direction | null {
    for (const d of DIRECTIONS) {
      const v = DIR_VECTORS[d];
      const t = getTile(map, x + v.dx, y + v.dy);
      if (t && t.type !== 'WALL') return d;
    }
    return null;
  }

  /** Grupo orientado sobre la cara `face` de la pared (x,y), +Z hacia fuera. */
  private wallMount(x: number, y: number, face: Direction, height: number): THREE.Group {
    const v = DIR_VECTORS[face];
    const g = new THREE.Group();
    g.position.set(worldX(x) + (v.dx * TILE) / 2, height, worldZ(y) + (v.dy * TILE) / 2);
    g.rotation.y = normalYaw(face);
    this.mapGroup.add(g);
    return g;
  }

  private buildTorch(x: number, y: number, face: Direction): void {
    const g = this.wallMount(x, y, face, 1.5);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.12), this.materials.iron);
    bracket.position.set(0, -0.05, 0.06);
    bracket.castShadow = false;
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.028, 0.5, 8), this.materials.wood);
    stick.position.set(0, 0.06, 0.17);
    stick.rotation.x = 0.38;
    const flame = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.flameTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
    );
    flame.position.set(0, 0.42, 0.27);
    flame.scale.set(0.2, 0.38, 1);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.35, fog: false }),
    );
    glow.position.copy(flame.position);
    glow.scale.set(1.2, 1.2, 1);
    g.add(bracket, stick, flame, glow);
    g.updateMatrixWorld(true);
    // Punto desde el que ilumina la luz que se le asigne (ver assignTorchLights).
    const worldPos = g.localToWorld(new THREE.Vector3(0, 0.5, 0.55));
    this.torches.push({ worldPos, flame, glow, seed: Math.random() * 100, flicker: 0 });
  }

  private buildLever(x: number, y: number, face: Direction, id: string): void {
    const g = this.wallMount(x, y, face, 1.15);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.4, 0.07), this.materials.iron);
    base.position.z = 0.035;
    base.castShadow = true;
    const pivot = new THREE.Group();
    pivot.position.set(0, 0, 0.07);
    const handleGeo = new THREE.CylinderGeometry(0.025, 0.03, 0.36, 8).translate(0, 0.18, 0);
    const handle = new THREE.Mesh(handleGeo, this.materials.wood);
    handle.castShadow = true;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), this.materials.iron);
    knob.position.y = 0.37;
    pivot.add(handle, knob);
    g.add(base, pivot);
    const angle = Math.PI - 0.65; // abajo
    pivot.rotation.x = angle;
    this.levers.set(id, { pos: g.position.clone(), pivot, angle, target: angle });
  }

  private buildPlate(x: number, y: number, id: string, by?: PlateFilter): void {
    const material = this.materials.plate.clone();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 1.15), material);
    mesh.position.set(worldX(x), 0.02, worldZ(y));
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    if (by === 'PLAYERS' || by === 'ENEMIES') {
      // Marca grabada con un leve brillo: huellas azules (solo jugadores) o zarpazos rojos (solo enemigos).
      const mark = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 0.9),
        new THREE.MeshStandardMaterial({
          map: plateMarkTexture(by),
          emissiveMap: plateMarkTexture(by),
          emissive: 0xffffff,
          emissiveIntensity: 0.55,
          transparent: true,
          roughness: 0.9,
          depthWrite: false,
        }),
      );
      mark.rotation.x = -Math.PI / 2;
      mark.position.y = 0.041;
      mesh.add(mark);
    }
    this.mapGroup.add(mesh);
    this.plates.set(id, { pos: mesh.position.clone(), mesh, material, pressed: 0, target: 0 });
  }

  private buildSpikes(x: number, y: number): void {
    const grate = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.02, 1.3), this.materials.iron);
    grate.position.set(worldX(x), 0.01, worldZ(y));
    grate.receiveShadow = true;
    this.mapGroup.add(grate);
    const cones: THREE.BufferGeometry[] = [];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        cones.push(new THREE.ConeGeometry(0.06, 0.4, 6).translate(i * 0.38, 0.2, j * 0.38));
      }
    }
    const group = new THREE.Group();
    const spikes = new THREE.Mesh(mergeGeometries(cones), this.materials.iron);
    spikes.castShadow = true;
    group.add(spikes);
    group.position.set(worldX(x), -0.42, worldZ(y));
    this.mapGroup.add(group);
    this.spikes.set(`${x},${y}`, { group, until: 0, y: -0.42 });
  }

  /**
   * Salida. Con parcela en el mundo es un portal: una espiral de magia que
   * flota sobre la casilla, con los colores del bioma, y en su centro una
   * vista del destino (prado, mina, castillo nevado, volcán, playa). Sin
   * parcela (mapa de prueba, borrador sin colocar) es la runa azul.
   */
  private buildExit(x: number, y: number, biome: Biome | null): void {
    const pal = biome ? PORTAL_PALETTES[biome] : null;
    const edge = pal?.edge ?? '#66e0ff';
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.62, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: edge, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    ring.position.set(worldX(x), 0.03, worldZ(y));
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: pal ? glowTexture(pal.core, `${pal.edge}00`) : glowTexture('#d8fbff', 'rgba(40,180,255,0)'),
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55,
      }),
    );
    glow.position.set(worldX(x), 0.5, worldZ(y));
    glow.scale.set(1.6, 1.6, 1);
    const light = new THREE.PointLight(pal ? edge : 0x55ccff, pal ? 3.2 : 2.5, pal ? 6 : 5, 2);
    light.position.set(worldX(x), 0.8, worldZ(y));
    this.mapGroup.add(ring, glow, light);
    this.exitFx = { ring, glow, portal: null };
    if (!pal) return;

    // El grupo se orienta hacia la cámara en cada fotograma: su plano XY es el del portal.
    const group = new THREE.Group();
    group.position.set(worldX(x), PORTAL_Y, worldZ(y));
    // Sin tone mapping: el ACES apagaría los colores del bioma y de la vista.
    const additive = { blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false };
    const view = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: portalViewTexture(biome as Biome), transparent: true, depthWrite: false, toneMapped: false }),
    );
    view.scale.setScalar(PORTAL_SIZE * PORTAL_VIEW);
    view.renderOrder = 1;
    const spirals = ([1, -1] as const).map((dir, i) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: portalSpiralTexture(pal, dir, 7 + i), ...additive, opacity: i === 0 ? 0.95 : 0.55 }));
      s.scale.setScalar(PORTAL_SIZE * (i === 0 ? 1 : 0.9));
      s.renderOrder = 2 + i;
      return s;
    });
    group.add(view, ...spirals);
    const moteTex = glowTexture(pal.mote, `${pal.mote}00`);
    const motes: { sprite: THREE.Sprite; seed: number }[] = [];
    for (let i = 0; i < PORTAL_MOTES; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: moteTex, ...additive, opacity: 0 }));
      sprite.scale.setScalar(0.07);
      sprite.renderOrder = 4;
      group.add(sprite);
      motes.push({ sprite, seed: i / PORTAL_MOTES });
    }
    this.mapGroup.add(group);
    this.exitFx.portal = { group, view, spirals, motes };
  }

  private animateExit(t: number): void {
    const fx = this.exitFx;
    if (!fx) return;
    fx.ring.rotation.y = t * 0.6;
    fx.glow.material.opacity = 0.45 + Math.sin(t * 2.4) * 0.12;
    if (!fx.portal) return;
    const { group, view, spirals, motes } = fx.portal;
    // Flota: sube y baja despacio, y la vista respira un poco.
    group.position.y = PORTAL_Y + Math.sin(t * 1.5) * 0.06;
    this.portalAim.set(this.camera.position.x, group.position.y, this.camera.position.z);
    group.lookAt(this.portalAim);
    view.scale.setScalar(PORTAL_SIZE * PORTAL_VIEW * (1 + Math.sin(t * 2.2) * 0.015));
    const [outer, inner] = spirals as [THREE.Sprite, THREE.Sprite];
    outer.material.rotation = -t * 1.1;
    inner.material.rotation = t * 1.7;
    outer.material.opacity = 0.88 + Math.sin(t * 3.1) * 0.07;
    // Chispas que la espiral absorbe: del borde exterior al hueco, girando.
    const rOut = PORTAL_SIZE * 0.5;
    const rIn = PORTAL_SIZE * PORTAL_HOLE;
    for (const m of motes) {
      const phase = (t * 0.45 + m.seed) % 1;
      const angle = m.seed * Math.PI * 2 * 5 - t * 1.2 - phase * 2.5;
      const r = rOut - (rOut - rIn) * phase;
      m.sprite.position.set(Math.cos(angle) * r, Math.sin(angle) * r, 0.02);
      m.sprite.material.opacity = Math.sin(phase * Math.PI) * 0.95;
    }
  }

  /**
   * Muro móvil: un bloque de piedra del tamaño de la casilla, con el mismo
   * material que los muros. Al abrirse retrocede hacia `slide` (definida en el
   * mapa) y luego se hunde en el suelo; al cerrarse hace el camino inverso.
   */
  private buildMovingWall(x: number, y: number, id: string, isOpen: boolean, slide: Direction, seg: { wallX: number; wallY: number }): void {
    const block = new THREE.Mesh(
      new THREE.BoxGeometry(TILE, WALL_H, TILE, seg.wallX, seg.wallY, seg.wallX).translate(0, WALL_H / 2, 0),
      this.wallMaterial,
    );
    block.castShadow = true;
    block.receiveShadow = true;
    const pos = new THREE.Vector3(worldX(x), 0, worldZ(y));
    block.position.copy(pos);
    this.mapGroup.add(block);
    const open = isOpen ? 1 : 0;
    const v = DIR_VECTORS[slide];
    const d: Mechanism = { pos, open, target: open, object: block, lift: 0, lock: null, slide: new THREE.Vector3(v.dx, 0, v.dy) };
    this.placeMovingWall(d);
    this.doors.set(id, d);
  }

  private placeMovingWall(d: Mechanism): void {
    const back = smooth(clamp01(d.open / MOVING_WALL_BACK)) * MOVING_WALL_BACK * TILE;
    const down = smooth(clamp01((d.open - MOVING_WALL_BACK) / (1 - MOVING_WALL_BACK))) * (WALL_H + 0.02);
    d.object.position.set(d.pos.x + (d.slide?.x ?? 0) * back, -down, d.pos.z + (d.slide?.z ?? 0) * back);
  }

  private buildDoor(map: DungeonMap, x: number, y: number, id: string, kind: 'DOOR' | 'PORTCULLIS', isOpen: boolean, key?: KeyColor): void {
    const group = new THREE.Group();
    group.position.set(worldX(x), 0, worldZ(y));
    // Si hay muros al N y al S, el paso es E-O y la hoja se orienta en Z.
    const passageEW = isWall(map, x, y - 1) && isWall(map, x, y + 1);
    group.rotation.y = passageEW ? Math.PI / 2 : 0;
    this.mapGroup.add(group);

    // Marco de piedra
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, WALL_H, 0.36), this.wallMaterial);
      post.position.set(sx * (TILE / 2 - 0.08), WALL_H / 2, 0);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(TILE, 0.22, 0.36), this.wallMaterial);
    lintel.position.set(0, WALL_H - 0.11, 0);
    lintel.castShadow = true;
    group.add(lintel);

    const leaf = new THREE.Group();
    group.add(leaf);
    let lift = WALL_H - 0.2;
    if (kind === 'DOOR') {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(TILE - 0.32, WALL_H - 0.22, 0.12), this.materials.door);
      slab.position.y = (WALL_H - 0.22) / 2;
      slab.castShadow = true;
      slab.receiveShadow = true;
      leaf.add(slab);
    } else {
      const bars: THREE.BufferGeometry[] = [];
      const width = TILE - 0.34;
      for (let i = 0; i < 8; i++) {
        const bx = -width / 2 + (i + 0.5) * (width / 8);
        bars.push(new THREE.CylinderGeometry(0.03, 0.03, WALL_H - 0.25, 6).translate(bx, (WALL_H - 0.25) / 2 + 0.05, 0));
        bars.push(new THREE.ConeGeometry(0.045, 0.14, 6).rotateX(Math.PI).translate(bx, 0.02, 0));
      }
      for (let j = 0; j < 4; j++) {
        bars.push(new THREE.BoxGeometry(width, 0.05, 0.05).translate(0, 0.35 + j * 0.55, 0));
      }
      const grid = new THREE.Mesh(mergeGeometries(bars), this.materials.iron);
      grid.castShadow = true;
      leaf.add(grid);
      lift = WALL_H - 0.35;
    }
    let lock: THREE.Object3D | null = null;
    if (key) {
      lock = this.buildLock(key, kind);
      leaf.add(lock);
    }
    const open = isOpen ? 1 : 0;
    leaf.position.y = open * lift;
    this.doors.set(id, { pos: group.position.clone(), open, target: open, object: leaf, lift, lock });
  }

  // ---------------------------------------------------------------- botín
  private keyMaterial(color: KeyColor): THREE.MeshStandardMaterial {
    let m = this.keyMats.get(color);
    if (!m) {
      const c = new THREE.Color(KEY_COLOR_DEFS[color].color);
      m = new THREE.MeshStandardMaterial({ color: c, metalness: 0.7, roughness: 0.3, emissive: c.clone().multiplyScalar(0.35) });
      this.keyMats.set(color, m);
    }
    return m;
  }

  private keyGlow(color: KeyColor): THREE.Texture {
    let t = this.keyGlows.get(color);
    if (!t) {
      const c = new THREE.Color(KEY_COLOR_DEFS[color].color);
      t = glowTexture('#ffffff', `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},0)`);
      this.keyGlows.set(color, t);
    }
    return t;
  }

  /** Cerradura de color: placa con ojo de cerradura (puerta) o candado (reja), a ambos lados. */
  private buildLock(color: KeyColor, kind: 'DOOR' | 'PORTCULLIS'): THREE.Object3D {
    const mat = this.keyMaterial(color);
    const g = new THREE.Group();
    const hole = new THREE.MeshBasicMaterial({ color: 0x050302 });
    if (kind === 'DOOR') {
      for (const side of [-1, 1]) {
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.36, 0.03), mat);
        plate.position.set(0.42, 1.0, side * 0.075);
        const gem = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), mat);
        gem.position.set(0.42, 1.12, side * 0.095);
        const keyhole = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.01), hole);
        keyhole.position.set(0.42, 0.96, side * 0.092);
        g.add(plate, gem, keyhole);
      }
    } else {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.1), mat);
      body.position.set(0, 0.95, 0);
      const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.018, 8, 16, Math.PI), this.materials.iron);
      shackle.position.set(0, 1.06, 0);
      const keyhole = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.08, 0.11), hole);
      keyhole.position.set(0, 0.93, 0);
      g.add(body, shackle, keyhole);
    }
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
    return g;
  }

  private buildChest(chest: Chest): void {
    const group = new THREE.Group();
    group.position.set(worldX(chest.x), 0, worldZ(chest.y));
    group.rotation.y = normalYaw(chest.facing);
    const W = 1.05;
    const D = 0.66;
    const H = CHEST_TOP;
    // Tablones (textura de las puertas) algo más claros y con un leve brillo propio
    // para que el cofre se lea en la penumbra.
    this.chestWoodMat ??= (() => {
      const m = this.materials.door.clone();
      m.color.setRGB(1.3, 1.12, 0.95);
      m.emissive.setHex(0x1c0e05);
      return m;
    })();
    const woodMat = this.chestWoodMat;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), woodMat);
    body.position.y = H / 2;
    const bands: THREE.BufferGeometry[] = [];
    for (const bx of [-0.33, 0.33]) bands.push(new THREE.BoxGeometry(0.07, H + 0.02, D + 0.02).translate(bx, H / 2, 0));
    bands.push(new THREE.BoxGeometry(W + 0.02, 0.06, D + 0.02).translate(0, 0.04, 0));
    const ironBands = new THREE.Mesh(mergeGeometries(bands), this.brassMat);
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.04), this.goldMat);
    latch.position.set(0, H - 0.06, D / 2 + 0.02);
    // Interior oscuro y, si guarda oro, un lecho de monedas (los tapa la tapa cerrada).
    const inside = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.08, D - 0.08).rotateX(-Math.PI / 2), this.chestInsideMat);
    inside.position.y = H + 0.002;
    const coins = new THREE.Mesh(new THREE.BoxGeometry(W - 0.14, 0.05, D - 0.14), this.goldMat);
    coins.position.y = H - 0.015;
    coins.visible = chest.gold > 0;
    // Tapa: medio cilindro con bisagra en el borde trasero.
    const pivot = new THREE.Group();
    pivot.position.set(0, H, -D / 2);
    const lidGeo = new THREE.CylinderGeometry(D / 2, D / 2, W, 14, 1, false, 0, Math.PI)
      .rotateZ(Math.PI / 2)
      .scale(1, 0.55, 1)
      .translate(0, 0, D / 2);
    // Tablón bajo la tapa: sin él, el medio cilindro queda hueco y al abrirse solo
    // muestra caras traseras (descartadas), así que la tapa parecía desaparecer.
    const underside = new THREE.BoxGeometry(W, 0.035, D).translate(0, 0.0175, D / 2);
    const lid = new THREE.Mesh(mergeGeometries([lidGeo.toNonIndexed(), underside.toNonIndexed()]), woodMat);
    const lidBands: THREE.BufferGeometry[] = [];
    for (const bx of [-0.33, 0.33]) {
      lidBands.push(
        new THREE.CylinderGeometry(D / 2 + 0.012, D / 2 + 0.012, 0.07, 14, 1, false, 0, Math.PI)
          .rotateZ(Math.PI / 2)
          .scale(1, 0.55, 1)
          .translate(bx, 0, D / 2),
      );
    }
    const lidIron = new THREE.Mesh(mergeGeometries(lidBands), this.brassMat);
    pivot.add(lid, lidIron);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }),
    );
    glow.position.set(0, H + 0.25, 0);
    glow.scale.set(1.4, 1.1, 1);
    for (const m of [body, ironBands, latch, lid, lidIron]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    group.add(body, ironBands, latch, inside, coins, pivot, glow);
    this.mapGroup.add(group);
    this.chests.set(chest.id, { pos: group.position.clone(), pivot, open: 0, target: 0, glow, coins });
  }

  private buildItem(item: Item): void {
    const group = new THREE.Group();
    group.position.set(worldX(item.x), 0, worldZ(item.y));
    let float: THREE.Object3D | null = null;
    if (item.type === 'GOLD') {
      // Montón de monedas: más alto cuanto más oro.
      const coins: THREE.BufferGeometry[] = [];
      const n = Math.max(6, Math.min(28, Math.round(Math.sqrt(item.amount) * 3)));
      let seed = item.x * 31 + item.y * 17;
      const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
      for (let i = 0; i < n; i++) {
        const r = 0.32 * Math.sqrt(rnd());
        const a = rnd() * Math.PI * 2;
        const h = 0.015 + (0.32 - r) * 0.5 * rnd();
        coins.push(
          new THREE.CylinderGeometry(0.075, 0.075, 0.022, 14)
            .rotateX((rnd() - 0.5) * 0.6)
            .rotateZ((rnd() - 0.5) * 0.6)
            .translate(Math.cos(a) * r, h, Math.sin(a) * r),
        );
      }
      const pile = new THREE.Mesh(mergeGeometries(coins), this.goldMat);
      pile.castShadow = true;
      group.add(pile);
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.25 }),
      );
      glow.position.y = 0.2;
      glow.scale.set(0.9, 0.6, 1);
      group.add(glow);
    } else if (item.type === 'POTION') {
      float = new THREE.Group();
      const glass = new THREE.MeshStandardMaterial({
        color: 0xff3030, emissive: 0x7a0808, transparent: true, opacity: 0.85, roughness: 0.12, metalness: 0.1,
      });
      const bottle = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), glass);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.14, 10), glass);
      neck.position.y = 0.17;
      const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.06, 10), this.materials.wood);
      cork.position.y = 0.26;
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glowTexture('#ffd0d0', 'rgba(255,40,40,0)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.45 }),
      );
      glow.scale.set(0.8, 0.8, 1);
      float.add(bottle, neck, cork, glow);
      float.position.y = 0.55;
      group.add(float);
    } else if (item.key) {
      float = new THREE.Group();
      const mat = this.keyMaterial(item.key);
      const parts: THREE.BufferGeometry[] = [
        new THREE.TorusGeometry(0.09, 0.025, 8, 20).translate(0, 0.17, 0),
        new THREE.CylinderGeometry(0.022, 0.022, 0.3, 8).translate(0, -0.06, 0),
        new THREE.BoxGeometry(0.08, 0.035, 0.03).translate(0.05, -0.17, 0),
        new THREE.BoxGeometry(0.06, 0.035, 0.03).translate(0.04, -0.1, 0),
      ];
      const key = new THREE.Mesh(mergeGeometries(parts), mat);
      key.castShadow = true;
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.keyGlow(item.key), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }),
      );
      glow.scale.set(0.75, 0.75, 1);
      float.add(key, glow);
      float.position.y = 0.75;
      group.add(float);
    }
    this.mapGroup.add(group);
    this.items.set(item.id, { group, float, seed: (item.x * 7 + item.y * 13) % 10, takenAt: null });
  }

  // ======================================================================
  // Estado dinámico
  // ======================================================================
  setLocalPlayer(id: string): void {
    this.myId = id;
  }

  /** Coloca la cámara (interpolada) en la casilla del jugador. */
  setPlayerPose(x: number, y: number, facing: Direction, now: number, immediate = false): void {
    const tx = worldX(x);
    const tz = worldZ(y);
    let tyaw = cameraYaw(facing);
    if (immediate) {
      Object.assign(this.cam, { fromX: tx, fromZ: tz, fromYaw: tyaw, toX: tx, toZ: tz, toYaw: tyaw, t0: now - MOVE_LERP_MS, moved: false });
      return;
    }
    if (tx === this.cam.toX && tz === this.cam.toZ && Math.abs(this.normalizedYawDelta(tyaw, this.cam.toYaw)) < 1e-4) return;
    const cur = this.currentCam(now);
    // Giro por el camino más corto.
    tyaw = cur.yaw + this.normalizedYawDelta(tyaw, cur.yaw);
    const moved = tx !== this.cam.toX || tz !== this.cam.toZ;
    Object.assign(this.cam, { fromX: cur.x, fromZ: cur.z, fromYaw: cur.yaw, toX: tx, toZ: tz, toYaw: tyaw, t0: now, moved });
  }

  private normalizedYawDelta(a: number, b: number): number {
    let d = (a - b) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  private currentCam(now: number) {
    const t = smooth(clamp01((now - this.cam.t0) / MOVE_LERP_MS));
    return {
      x: this.cam.fromX + (this.cam.toX - this.cam.fromX) * t,
      z: this.cam.fromZ + (this.cam.toZ - this.cam.fromZ) * t,
      yaw: this.cam.fromYaw + (this.cam.toYaw - this.cam.fromYaw) * t,
      t,
    };
  }

  /** Pequeño empujón contra un obstáculo. */
  bump(dir: Direction, now: number): void {
    const v = DIR_VECTORS[dir];
    this.bumpDir.set(v.dx, 0, v.dy);
    this.bumpUntil = now + 180;
  }

  shake(now: number): void {
    this.shakeUntil = now + 260;
  }

  /** Olvida todas las entidades (al reconectar, la sala puede haberse reiniciado). */
  clearEntities(): void {
    for (const v of this.entities.values()) this.removeEntity(v);
    this.entities.clear();
    this.dropSelfBubble();
  }

  private removeEntity(v: EntityVisual): void {
    this.scene.remove(v.group);
    if (v.bubble) this.disposeBubble(v.bubble);
  }

  syncSnapshot(snapshot: GameSnapshot, now: number): void {
    for (const [id, isOpen] of Object.entries(snapshot.doors)) {
      const d = this.doors.get(id);
      if (d) d.target = isOpen ? 1 : 0;
    }
    const used = new Set(snapshot.used);
    for (const [id, c] of this.chests) {
      c.target = used.has(id) ? 1 : 0;
      if (used.has(id)) c.coins.visible = false;
    }
    for (const [id, it] of this.items) {
      if (used.has(id) && it.takenAt === null) it.takenAt = now;
      if (!used.has(id)) it.takenAt = null;
    }
    for (const [id, d] of this.doors) if (d.lock) d.lock.visible = !used.has(id);
    for (const [id, active] of Object.entries(snapshot.triggers)) {
      const lever = this.levers.get(id);
      if (lever) lever.target = active ? 0.65 : Math.PI - 0.65;
      const plate = this.plates.get(id);
      if (plate) plate.target = active ? 1 : 0;
    }
    const seen = new Set<string>();
    for (const e of snapshot.entities) {
      if (e.id === this.myId) continue;
      seen.add(e.id);
      this.syncEntity(e, now, now + e.wardUntil - snapshot.now);
    }
    for (const [id, v] of this.entities) {
      if (!seen.has(id)) {
        this.removeEntity(v);
        this.entities.delete(id);
      }
    }
  }

  /** `wardUntil`: fin de la bendición en el reloj del renderizado. */
  private syncEntity(e: Entity, now: number, wardUntil: number): void {
    let v = this.entities.get(e.id);
    const target = new THREE.Vector3(worldX(e.x), 0, worldZ(e.y));
    if (!v) {
      const def = sheetFor(e);
      let sheet: EntityVisual['sheet'] = null;
      if (def) {
        const base = sheetTexture(def);
        // Clon por entidad: comparte la imagen pero no el offset/repeat de la celda.
        sheet = { def, base, tex: base.clone() };
      }
      const material = new THREE.SpriteMaterial({
        map: sheet ? sheet.tex : e.kind === 'ENEMY' ? this.skeletonTex : adventurerTexture(e.characterClass ?? 'WARRIOR'),
        transparent: true,
        alphaTest: 0.1,
      });
      const sprite = new THREE.Sprite(material);
      if (sheet) {
        const size = sheetWorldSize(sheet.def);
        sprite.scale.set(size.w, size.h, 1);
        sprite.center.set(0.5, CELL_FEET); // anclado a los pies
        sprite.position.y = 0;
      } else {
        sprite.scale.set(0.95, 1.9, 1);
        sprite.position.y = 0.95;
        sprite.center.set(0.5, 0.5);
      }
      const group = new THREE.Group();
      group.add(sprite);
      let hp: EntityVisual['hp'] = null;
      let alert: THREE.Sprite | null = null;
      let ward: THREE.Sprite | null = null;
      if (e.kind === 'ENEMY') {
        hp = createHealthBar();
        hp.sprite.position.y = 2.08;
        group.add(hp.sprite);
        alert = textSprite('!', '#ffb030', 84);
        alert.position.y = 2.45;
        alert.visible = false;
        group.add(alert);
      } else {
        const label = textSprite(e.name, '#f3dfb0', 40);
        label.position.y = 2.1;
        label.scale.set(1.2, 0.45, 1);
        group.add(label);
        ward = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.holyTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        ward.scale.set(1.7, 2.5, 1);
        ward.position.y = 0.95;
        ward.visible = false;
        group.add(ward);
      }
      group.position.copy(target);
      this.scene.add(group);
      v = {
        id: e.id, group, sprite, material, hp, alert,
        from: target.clone(), to: target.clone(), t0: now,
        flashUntil: 0, lungeUntil: 0, lungeDir: new THREE.Vector3(), deathAt: null, windup: false,
        sheet, facing: e.facing,
        attackUntil: 0, castUntil: 0, blockUntil: 0, ward, wardUntil: 0, hurtUntil: 0, stepUntil: 0, stepCount: 0,
        bubble: null,
      };
      this.entities.set(e.id, v);
    }
    v.facing = e.facing;
    v.wardUntil = wardUntil;
    if (!v.to.equals(target)) {
      v.from.copy(v.group.position);
      v.to.copy(target);
      v.t0 = now;
      // Cada casilla avanzada alterna el pie: paso A, paso B, paso A...
      v.stepCount++;
      v.stepUntil = now + STEP_POSE_MS;
      if (e.alive && v.deathAt !== null) v.deathAt = null; // reaparición
    }
    const windup = e.ai?.state === 'WINDUP';
    if (v.windup && !windup && e.alive) {
      // Acaba de golpear: estocada hacia delante.
      const fv = DIR_VECTORS[e.facing];
      v.lungeDir.set(fv.dx, 0, fv.dy);
      v.lungeUntil = now + 220;
      v.attackUntil = now + ATTACK_POSE_MS;
    }
    v.windup = windup;
    v.hp?.set(e.hp / e.maxHp, windup);
    if (!e.alive && v.deathAt === null) v.deathAt = now;
    if (e.alive && v.deathAt !== null) {
      v.deathAt = null;
      v.group.position.copy(target);
    }
  }

  // ======================================================================
  // Eventos -> efectos visuales
  // ======================================================================
  handleEvent(ev: GameEvent, now: number, entities: ReadonlyMap<string, Entity>): void {
    switch (ev.type) {
      case 'CHAT':
        this.showSpeech(ev.fromId, ev.text, now);
        break;
      case 'DAMAGE': {
        const v = this.entities.get(ev.targetId);
        if (v) {
          v.flashUntil = now + 140;
          if (ev.blocked) v.blockUntil = now + BLOCK_POSE_MS;
          else v.hurtUntil = now + HURT_POSE_MS;
          this.spawnFloatingText(`-${ev.amount}`, ev.blocked ? '#9ec5ff' : ev.warded ? '#ffe08a' : '#ff5a3a', v.group.position, now);
        }
        if (ev.cause === 'TRAP') {
          const target = entities.get(ev.targetId);
          if (target) {
            const s = this.spikes.get(`${target.x},${target.y}`);
            if (s) s.until = now + 800;
          }
        }
        if (ev.targetId === this.myId) this.shake(now);
        break;
      }
      case 'SKILL_USED': {
        const caster = this.entities.get(ev.sourceId);
        const { kind } = SKILLS[ev.skill];
        if (caster) {
          if (kind === 'MELEE' || kind === 'CHARGE') caster.attackUntil = now + ATTACK_POSE_MS;
          else if (kind === 'RAY' || kind === 'WARD' || kind === 'BLINK') caster.castUntil = now + CAST_POSE_MS;
        }
        if (kind === 'BLINK' && caster) {
          // Un destello donde estaba y otro donde cae (el propio salto se ve con la cámara).
          this.spawnPuff(caster.from, now);
          this.spawnPuff(caster.to, now);
        }
        if (kind !== 'RAY') break;
        const src = entities.get(ev.sourceId);
        if (!src) break;
        const from = ev.sourceId === this.myId
          ? this.camera.position.clone().add(new THREE.Vector3(0.2, -0.25, 0))
          : new THREE.Vector3(worldX(src.x), 1.1, worldZ(src.y));
        const to = new THREE.Vector3(worldX(ev.toX), 1.1, worldZ(ev.toY));
        if (ev.skill === 'THROWN_AXE' || ev.skill === 'LONG_SHOT') this.spawnWeapon(ev.skill === 'LONG_SHOT' ? 'ARROW' : 'AXE', from, to, now);
        else this.spawnBolt(from, to, now, ev.skill === 'HOLY_LIGHT' ? this.holyTex : this.boltTex);
        break;
      }
      case 'HEAL': {
        const v = this.entities.get(ev.targetId);
        if (v && ev.amount > 0) this.spawnFloatingText(`+${ev.amount}`, '#7ee08a', v.group.position, now);
        break;
      }
      case 'INTERRUPT': {
        const v = this.entities.get(ev.targetId);
        if (!v) break;
        // El estado ya dice que no prepara nada: que no parezca que ha golpeado.
        v.lungeUntil = 0;
        v.attackUntil = 0;
        this.spawnFloatingText('¡Interrumpido!', '#ffd27a', v.group.position, now, 34, 1.3);
        break;
      }
      case 'LOOT': {
        const chest = this.chests.get(ev.sourceId);
        if (chest) this.spawnChestLoot(chest, ev, now);
        break;
      }
      case 'PROJECTILE': {
        const from = new THREE.Vector3(worldX(ev.fromX), 1.2, worldZ(ev.fromY));
        const to = ev.targetId === this.myId
          ? this.camera.position.clone().add(new THREE.Vector3(0, -0.2, 0))
          : new THREE.Vector3(worldX(ev.toX), 1.1, worldZ(ev.toY));
        const caster = this.entities.get(ev.sourceId);
        if (caster) caster.castUntil = now + CAST_POSE_MS;
        this.spawnBolt(from, to, now, this.darkBoltTex);
        break;
      }
      default:
        break;
    }
  }

  // ======================================================================
  // Bocadillos de chat
  // ======================================================================
  /** Muestra lo que ha dicho un jugador; un mensaje nuevo sustituye al anterior. */
  showSpeech(entityId: string, text: string, now: number): void {
    const bubble = this.createBubble(text, now);
    if (entityId === this.myId) {
      this.dropSelfBubble();
      bubble.sprite.position.set(0, SELF_BUBBLE_Y, -1);
      this.camera.add(bubble.sprite);
      this.selfBubble = bubble;
      return;
    }
    const v = this.entities.get(entityId);
    if (!v) {
      this.disposeBubble(bubble);
      return;
    }
    if (v.bubble) this.disposeBubble(v.bubble);
    v.bubble = bubble;
    v.group.add(bubble.sprite);
  }

  private createBubble(text: string, now: number): SpeechBubble {
    const { texture, width, height } = speechBubbleTexture(text);
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.center.set(0.5, 0); // anclado por el pico
    sprite.renderOrder = 12;
    return { sprite, material, t0: now, until: now + speechDurationMs(text), width, height };
  }

  private disposeBubble(b: SpeechBubble): void {
    b.sprite.removeFromParent();
    b.material.map?.dispose();
    b.material.dispose();
  }

  private dropSelfBubble(): void {
    if (this.selfBubble) this.disposeBubble(this.selfBubble);
    this.selfBubble = null;
  }

  /** Aparición y fundido. Devuelve la escala de aparición, o 0 si ya ha caducado. */
  private animateBubble(b: SpeechBubble, now: number): number {
    if (now >= b.until) return 0;
    const pop = clamp01((now - b.t0) / BUBBLE_POP_MS);
    b.material.opacity = Math.min(pop, clamp01((b.until - now) / BUBBLE_FADE_MS));
    return 0.8 + 0.2 * smooth(pop);
  }

  private updateSelfBubble(now: number): void {
    const b = this.selfBubble;
    if (!b) return;
    const k = this.animateBubble(b, now);
    if (k === 0) {
      this.dropSelfBubble();
      return;
    }
    b.sprite.scale.set(b.width * SELF_BUBBLE_PX * k, b.height * SELF_BUBBLE_PX * k, 1);
  }

  /** Sobre la cabeza, más grande con la distancia y sin salirse por arriba de la pantalla. */
  private updateEntityBubble(v: EntityVisual, now: number): void {
    const b = v.bubble;
    if (!b) return;
    const k = this.animateBubble(b, now);
    if (k === 0) {
      this.disposeBubble(b);
      v.bubble = null;
      return;
    }
    const cam = this.camera.position;
    const pos = v.group.position;
    const yaw = this.camera.rotation.y;
    const depth = -(pos.x - cam.x) * Math.sin(yaw) - (pos.z - cam.z) * Math.cos(yaw);
    const grow = Math.min(BUBBLE_MAX_GROW, Math.max(1, depth / BUBBLE_REF_DIST));
    const w = b.width * BUBBLE_PX * grow;
    const h = b.height * BUBBLE_PX * grow;
    b.sprite.scale.set(w * k, h * k, 1);
    // Borde superior de la vista a esa profundidad (la cámara no cabecea).
    const top = cam.y + Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * Math.max(depth, 0.1) * 0.97;
    b.sprite.position.y = Math.max(BUBBLE_MIN_Y, Math.min(BUBBLE_BASE_Y, top - h));
  }

  private spawnFloatingText(text: string, color: string, at: THREE.Vector3, now: number, size = 60, y = 2.2): void {
    const s = textSprite(text, color, size);
    s.position.set(at.x + (Math.random() - 0.5) * 0.3, y, at.z);
    this.scene.add(s);
    const t0 = now;
    const mat = s.material;
    this.fx.push({
      object: s,
      update: (t) => {
        const k = (t - t0) / 900;
        s.position.y = y + k * 0.7;
        mat.opacity = 1 - k;
        return k < 1;
      },
    });
  }

  /**
   * Botín de un cofre: las monedas saltan y vuelan hacia quien lo abre, y una
   * etiqueta por cada cosa obtenida sube desde el cofre.
   */
  private spawnChestLoot(chest: ChestVisual, ev: Extract<GameEvent, { type: 'LOOT' }>, now: number): void {
    const top = chest.pos.clone().setY(CHEST_TOP);
    const opener = ev.playerId === this.myId
      ? () => {
          // Algo por delante y por debajo de la vista, para que no tapen la pantalla.
          const ahead = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize().multiplyScalar(0.9);
          return this.camera.position.clone().add(ahead).add(new THREE.Vector3(0, -0.55, 0));
        }
      : () => {
          const v = this.entities.get(ev.playerId);
          return v ? v.group.position.clone().setY(1) : top.clone().setY(1.6);
        };
    if (ev.gold > 0) {
      const n = Math.min(18, 5 + Math.round(Math.sqrt(ev.gold) * 1.5));
      for (let i = 0; i < n; i++) this.spawnCoin(top, opener, now + 120 + i * 35);
    }
    const tags: { icon: LootIcon; text: string; color: string }[] = [];
    if (ev.gold > 0) tags.push({ icon: 'GOLD', text: `+${ev.gold} oro`, color: '#ffd45a' });
    if (ev.key) {
      const def = KEY_COLOR_DEFS[ev.key];
      tags.push({ icon: 'KEY', text: `Llave ${def.name}`, color: def.color });
    }
    if (ev.potion !== undefined) tags.push({ icon: 'POTION', text: ev.potion > 0 ? `Poción +${ev.potion} PV` : 'Poción', color: '#ff6a5a' });
    if (tags.length === 0) tags.push({ icon: 'EMPTY', text: 'Solo polvo', color: '#b8ad9a' });
    // Apiladas: la primera en salir queda arriba.
    tags.forEach((tag, i) => this.spawnLootTag(tag, top, 0.75 + (tags.length - 1 - i) * 0.3, now + 250 + i * 320));
  }

  private spawnCoin(from: THREE.Vector3, target: () => THREE.Vector3, start: number): void {
    const coin = new THREE.Mesh(this.coinGeo, this.goldMat);
    coin.visible = false;
    this.scene.add(coin);
    // Curva de Bézier: sale hacia arriba con algo de dispersión y cae sobre el objetivo.
    const p0 = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0, (Math.random() - 0.5) * 0.3));
    const p1 = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 1.3 + Math.random() * 0.8, (Math.random() - 0.5) * 1.4));
    const spin = new THREE.Vector3(Math.random() * 14, Math.random() * 14, 0);
    const dur = 650 + Math.random() * 250;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    this.fx.push({
      object: coin,
      update: (t) => {
        const k = (t - start) / dur;
        if (k < 0) return true;
        coin.visible = true;
        const to = target();
        a.lerpVectors(p0, p1, k);
        b.lerpVectors(p1, to, k);
        coin.position.lerpVectors(a, b, k);
        coin.rotation.set(spin.x * k, spin.y * k, 0);
        coin.scale.setScalar(k < 0.75 ? 1 : 1 - (k - 0.75) * 3.2);
        return k < 1;
      },
    });
  }

  private spawnLootTag(tag: { icon: LootIcon; text: string; color: string }, from: THREE.Vector3, lift: number, start: number): void {
    const { texture, width, height } = lootTagTexture(tag.icon, tag.text, tag.color);
    const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, fog: false, opacity: 0 });
    const s = new THREE.Sprite(mat);
    const h = 0.24;
    s.scale.set((h * width) / height, h, 1);
    s.renderOrder = 10;
    s.position.copy(from);
    s.visible = false;
    this.scene.add(s);
    const dur = 2200;
    this.fx.push({
      object: s,
      update: (t) => {
        const k = (t - start) / dur;
        if (k < 0) return true;
        s.visible = true;
        // Sube rápido al principio y se queda flotando hasta desvanecerse.
        const rise = 1 - (1 - Math.min(1, k * 2.5)) ** 3;
        s.position.y = from.y + 0.2 + rise * lift + k * 0.12;
        mat.opacity = Math.min(1, k * 8) * (k > 0.7 ? (1 - k) / 0.3 : 1);
        s.scale.set(((h * width) / height) * (0.6 + rise * 0.4), h * (0.6 + rise * 0.4), 1);
        if (k >= 1) {
          texture.dispose();
          mat.dispose();
          return false;
        }
        return true;
      },
    });
  }

  /** Destello del salto del mago. */
  private spawnPuff(at: THREE.Vector3, now: number): void {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.boltTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    s.position.set(at.x, 1, at.z);
    this.scene.add(s);
    this.fx.push({
      object: s,
      update: (t) => {
        const k = clamp01((t - now) / 320);
        s.scale.set(0.5 + k * 1.1, 1 + k * 1.4, 1);
        s.material.opacity = 1 - k;
        return k < 1;
      },
    });
  }

  /** Hacha que gira o flecha: vuela de `from` a `to` y desaparece al llegar. */
  private spawnWeapon(kind: 'AXE' | 'ARROW', from: THREE.Vector3, to: THREE.Vector3, now: number): void {
    const model = weaponModel(kind);
    const pivot = new THREE.Group();
    pivot.add(model);
    pivot.position.copy(from);
    pivot.lookAt(to);
    this.scene.add(pivot);
    const dur = Math.max(120, from.distanceTo(to) * (kind === 'ARROW' ? 28 : 55));
    this.fx.push({
      object: pivot,
      update: (t) => {
        const k = (t - now) / dur;
        pivot.position.lerpVectors(from, to, Math.min(1, k));
        if (kind === 'AXE') model.rotation.x = (t - now) / 55;
        return k < 1;
      },
    });
  }

  private spawnBolt(from: THREE.Vector3, to: THREE.Vector3, now: number, tex: THREE.Texture = this.boltTex): void {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    s.scale.set(0.5, 0.5, 1);
    s.position.copy(from);
    this.scene.add(s);
    const dur = Math.max(120, from.distanceTo(to) * 35);
    const t0 = now;
    this.fx.push({
      object: s,
      update: (t) => {
        const k = (t - t0) / dur;
        if (k < 1) {
          s.position.lerpVectors(from, to, k);
          return true;
        }
        // Impacto
        const burst = (t - t0 - dur) / 220;
        s.position.copy(to);
        s.scale.setScalar(0.5 + burst * 1.6);
        s.material.opacity = 1 - burst;
        return burst < 1;
      },
    });
  }

  // ======================================================================
  // Bucle de render
  // ======================================================================
  render(now: number, dt: number): void {
    // Cámara
    const c = this.currentCam(now);
    const fwdX = -Math.sin(c.yaw);
    const fwdZ = -Math.cos(c.yaw);
    let px = c.x - fwdX * CAM_BACK;
    let pz = c.z - fwdZ * CAM_BACK;
    let py = EYE_HEIGHT + (this.cam.moved ? Math.sin(c.t * Math.PI) * 0.035 : 0);
    if (now < this.bumpUntil) {
      const k = Math.sin(((this.bumpUntil - now) / 180) * Math.PI) * 0.12;
      px += this.bumpDir.x * k;
      pz += this.bumpDir.z * k;
    }
    if (now < this.shakeUntil) {
      const k = (this.shakeUntil - now) / 260;
      px += (Math.random() - 0.5) * 0.08 * k;
      py += (Math.random() - 0.5) * 0.08 * k;
    }
    if (this.rumbling) {
      px += (Math.random() - 0.5) * 0.012;
      py += (Math.random() - 0.5) * 0.012;
    }
    this.camera.position.set(px, py, pz);
    this.camera.rotation.set(0, c.yaw, 0);
    this.viewFwd.set(fwdX, 0, fwdZ);

    // Antorchas: parpadeo
    const t = now / 1000;
    for (const torch of this.torches) {
      const n =
        Math.sin(t * 9.1 + torch.seed) * 0.5 + Math.sin(t * 23.7 + torch.seed * 2.1) * 0.3 + Math.sin(t * 3.3 + torch.seed) * 0.2;
      torch.flicker = n;
      torch.flame.scale.set(0.2 + n * 0.02, 0.38 + n * 0.05, 1);
      torch.glow.material.opacity = 0.3 + n * 0.06;
    }
    this.updateTorchLights(dt);
    this.playerLight.intensity = PLAYER_LIGHT.intensity * (1 + Math.sin(t * 7) * 0.035);

    // Mecanismos
    const k = 1 - Math.exp(-dt * 4);
    const EPS = 1e-3;
    this.rumbling = false;
    for (const d of this.doors.values()) {
      if (Math.abs(d.target - d.open) > EPS) this.markShadowsNear(d.pos);
      if (d.slide) {
        // Muro móvil: velocidad constante, como piedra arrastrada.
        if (d.open === d.target) continue;
        const step = dt / MOVING_WALL_S;
        d.open = d.target > d.open ? Math.min(d.target, d.open + step) : Math.max(d.target, d.open - step);
        this.placeMovingWall(d);
        if (d.pos.distanceTo(this.camera.position) < 4 * TILE) this.rumbling = true;
        continue;
      }
      d.open += (d.target - d.open) * (d.target > d.open ? 1 - Math.exp(-dt * 2.2) : 1 - Math.exp(-dt * 7));
      d.object.position.y = d.open * d.lift;
    }
    for (const l of this.levers.values()) {
      if (Math.abs(l.target - l.angle) > EPS) this.markShadowsNear(l.pos);
      l.angle += (l.target - l.angle) * (1 - Math.exp(-dt * 14));
      l.pivot.rotation.x = l.angle;
    }
    for (const p of this.plates.values()) {
      if (Math.abs(p.target - p.pressed) > EPS) this.markShadowsNear(p.pos);
      p.pressed += (p.target - p.pressed) * k;
      p.mesh.position.y = 0.02 - p.pressed * 0.045;
      p.material.emissive.setRGB(0.5 * p.pressed, 0.22 * p.pressed, 0.02 * p.pressed);
    }
    for (const s of this.spikes.values()) {
      const target = now < s.until ? 0 : -0.42;
      if (Math.abs(target - s.y) > EPS) this.markShadowsNear(s.group.position);
      s.y += (target - s.y) * (target > s.y ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 4));
      s.group.position.y = s.y;
    }
    for (const c of this.chests.values()) {
      if (Math.abs(c.target - c.open) > EPS) this.markShadowsNear(c.pos);
      c.open += (c.target - c.open) * (1 - Math.exp(-dt * 5));
      c.pivot.rotation.x = -c.open * 1.85;
      // Destello mientras se abre que se apaga al quedar abierto (ya está vacío).
      c.glow.material.opacity = c.open * (1 - c.open) * 3;
    }
    for (const [id, it] of this.items) {
      if (it.float) {
        it.float.position.y = (it.float.userData.baseY ??= it.float.position.y) + Math.sin(t * 2.2 + it.seed) * 0.06;
        it.float.rotation.y = t * 1.6 + it.seed;
      }
      if (it.takenAt !== null) {
        // Recogido: sube, crece y se desvanece.
        const k = clamp01((now - it.takenAt) / 450);
        it.group.position.y = k * 0.8;
        it.group.scale.setScalar(1 + k * 0.5);
        it.group.visible = k < 1;
        if (k >= 1) this.items.delete(id);
      }
    }
    this.animateExit(t);

    // Entidades
    for (const v of this.entities.values()) {
      this.updateEntityVisual(v, now);
      this.updateEntityBubble(v, now);
      // La barra de vida ignora la niebla: más allá de ella se vería a través
      // de los muros de los trozos ocultos.
      if (v.hp && this.viewDepth(v.group.position) > VIEW_DEPTH) v.hp.sprite.visible = false;
    }
    this.updateSelfBubble(now);

    // Efectos
    this.fx = this.fx.filter((f) => {
      const alive = f.update(now);
      if (!alive) this.scene.remove(f.object);
      return alive;
    });

    // Después de las antorchas y los mecanismos: ya se sabe qué sombras se recalculan.
    this.updateChunks();
    this.renderer.render(this.scene, this.camera);
  }

  /** Pide recalcular las sombras de las antorchas que alcanzan `pos`. */
  private markShadowsNear(pos: THREE.Vector3): void {
    for (const tl of this.torchLights) {
      if (tl.torch && tl.torch.worldPos.distanceTo(pos) < tl.light.distance) tl.light.shadow.needsUpdate = true;
    }
  }

  private updateEntityVisual(v: EntityVisual, now: number): void {
    const tt = smooth(clamp01((now - v.t0) / MOVE_LERP_MS));
    v.group.position.lerpVectors(v.from, v.to, tt);
    if (now < v.lungeUntil) {
      const k = Math.sin(((v.lungeUntil - now) / 220) * Math.PI) * 0.45;
      v.group.position.addScaledVector(v.lungeDir, k);
    }
    // Iluminación aproximada (los sprites no reciben luz): más oscuros con la distancia.
    const dist = v.group.position.distanceTo(this.camera.position);
    let b = Math.max(0.22, Math.min(0.78, 1.1 - dist * 0.12));
    let r = b;
    let g = b * 0.9;
    let bl = b * 0.78;
    if (v.windup) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 60);
      r = Math.min(1.6, b + 0.6 * pulse);
      g *= 0.55;
      bl *= 0.45;
      if (v.alert) {
        v.alert.visible = true;
        const s = 1 + pulse * 0.25;
        v.alert.scale.set(0.9 * s, 0.34 * s, 1);
      }
    } else if (v.alert) {
      v.alert.visible = false;
    }
    if (now < v.flashUntil) {
      r = g = bl = 2.2;
    }
    if (v.ward) {
      const left = v.wardUntil - now;
      v.ward.visible = left > 0 && v.deathAt === null;
      v.ward.material.opacity = Math.min(1, left / 300) * (0.32 + 0.08 * Math.sin(now / 180));
    }
    v.material.color.setRGB(r, g, bl);
    if (v.sheet) {
      this.updateSheetFrame(v, v.sheet, now);
      return;
    }
    // Muerte: se hunde y desvanece.
    if (v.deathAt !== null) {
      const k = clamp01((now - v.deathAt) / 700);
      v.sprite.position.y = 0.95 - k * 0.9;
      v.sprite.scale.y = 1.9 * (1 - k * 0.5);
      v.material.opacity = 1 - k;
      v.group.visible = k < 1;
      if (v.hp) v.hp.sprite.visible = false;
    } else {
      v.group.visible = true;
      v.sprite.position.y = 0.95;
      v.sprite.scale.y = 1.9;
      v.material.opacity = 1;
      if (v.hp) v.hp.sprite.visible = true;
    }
  }

  /** Elige la celda de la hoja según la orientación respecto a la cámara y la acción en curso. */
  private updateSheetFrame(v: EntityVisual, sheet: NonNullable<EntityVisual['sheet']>, now: number): void {
    // Hasta que llega la imagen no se dibuja (evita un rectángulo blanco). El clon
    // comparte la fuente de la textura base, así que recibe la imagen a la vez.
    v.sprite.visible = isSheetLoaded(sheet.base);

    // Vista: orientación de la entidad frente a la dirección hacia la cámara.
    const fv = DIR_VECTORS[v.facing];
    const toCamX = this.camera.position.x - v.group.position.x;
    const toCamZ = this.camera.position.z - v.group.position.z;
    const len = Math.hypot(toCamX, toCamZ) || 1;
    const towardCam = (fv.dx * toCamX + fv.dy * toCamZ) / len;
    let view: SheetView = 'side';
    if (towardCam > FACING_THRESHOLD) view = 'front';
    else if (towardCam < -FACING_THRESHOLD) view = 'back';
    // El perfil de la hoja mira a la derecha: se refleja si mira a la izquierda de la pantalla.
    const yaw = this.camera.rotation.y;
    const facesScreenRight = fv.dx * Math.cos(yaw) - fv.dy * Math.sin(yaw) > 0;
    const flip = view === 'side' && !facesScreenRight;

    const { actions } = sheet.def;
    const action = (a: keyof typeof actions) => actions[a] ?? null;
    let cell: readonly [number, number] | null = null;
    let opacity = 1;

    if (v.deathAt !== null) {
      const t = now - v.deathAt;
      cell = t < DYING_POSE_MS ? action('dying') ?? action('hurt') : action('dead');
      opacity = 1 - clamp01((t - CORPSE_MS) / CORPSE_FADE_MS);
      if (v.hp) v.hp.sprite.visible = false;
      if (v.alert) v.alert.visible = false;
    } else {
      if (v.hp) v.hp.sprite.visible = true;
      const front = view === 'front';
      // Las acciones de la fila 3 están dibujadas de frente; desde otros ángulos
      // se usa la pose direccional más parecida (ataque) o la de reposo.
      if (now < v.hurtUntil && front) cell = action('hurt');
      else if (v.windup) cell = front ? action('windup') : null;
      else if (now < v.castUntil && front) cell = action('cast');
      else if (now < v.blockUntil && front) cell = action('block');
      let pose: SheetPose = 'idle';
      if (v.windup || now < v.attackUntil || now < v.castUntil) pose = 'attack';
      else if (now < v.stepUntil) pose = v.stepCount % 2 ? 'walkA' : 'walkB';
      if (now < v.attackUntil) cell = null; // el golpe manda sobre bloqueo/lanzamiento
      if (!cell) cell = poseCell(view, pose);
    }

    if (!cell) cell = poseCell(view, 'idle');
    // Solo las poses de perfil se reflejan; las acciones van siempre de frente.
    showCell(sheet.tex, cell[0], cell[1], flip && cell[0] === poseCell('side', 'idle')[0]);
    v.material.opacity = opacity;
    v.group.visible = opacity > 0;
  }
}

const weaponMaterial = (color: string) => new THREE.MeshBasicMaterial({ color });
const weaponParts = {
  wood: weaponMaterial('#55391f'),
  steel: weaponMaterial('#8d96a1'),
  feather: weaponMaterial('#93866a'),
  axeHandle: new THREE.BoxGeometry(0.035, 0.5, 0.035),
  axeBlade: new THREE.CylinderGeometry(0.14, 0.14, 0.03, 12, 1, false, -Math.PI / 2, Math.PI),
  arrowShaft: new THREE.BoxGeometry(0.018, 0.018, 0.6),
  arrowHead: new THREE.ConeGeometry(0.035, 0.1, 6),
  arrowFeather: new THREE.BoxGeometry(0.09, 0.01, 0.12),
};

/** Hacha (gira sobre X) o flecha, apuntando hacia +Z. Geometría y materiales compartidos. */
function weaponModel(kind: 'AXE' | 'ARROW'): THREE.Group {
  const p = weaponParts;
  const g = new THREE.Group();
  if (kind === 'AXE') {
    const blade = new THREE.Mesh(p.axeBlade, p.steel);
    blade.rotation.z = Math.PI / 2;
    blade.position.set(0, 0.14, 0.015);
    g.add(new THREE.Mesh(p.axeHandle, p.wood), blade);
    return g;
  }
  const head = new THREE.Mesh(p.arrowHead, p.steel);
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.34;
  const featherA = new THREE.Mesh(p.arrowFeather, p.feather);
  featherA.position.z = -0.26;
  const featherB = featherA.clone();
  featherB.rotation.z = Math.PI / 2;
  g.add(new THREE.Mesh(p.arrowShaft, p.wood), head, featherA, featherB);
  return g;
}

const plateMarks = new Map<PlateFilter, THREE.CanvasTexture>();

/** Textura de la marca de una placa filtrada: dos huellas de pie o tres zarpazos. */
function plateMarkTexture(by: PlateFilter): THREE.CanvasTexture {
  const cached = plateMarks.get(by);
  if (cached) return cached;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.lineCap = 'round';
  if (by === 'PLAYERS') {
    ctx.fillStyle = 'rgba(120,190,255,0.9)';
    for (const [x, y, rot] of [
      [46, 72, -0.15],
      [82, 52, 0.15],
    ] as const) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      // Huella de bota mirando al norte: suela delante, tacón detrás.
      ctx.beginPath();
      ctx.ellipse(0, -10, 11, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, 18, 8, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else {
    ctx.strokeStyle = 'rgba(255,90,60,0.9)';
    ctx.lineWidth = 7;
    for (const dx of [-24, 0, 24]) {
      ctx.beginPath();
      ctx.moveTo(64 + dx - 16, 26);
      ctx.quadraticCurveTo(64 + dx + 4, 64, 64 + dx + 16, 102);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  plateMarks.set(by, tex);
  return tex;
}
