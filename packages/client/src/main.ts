import {
  BIOME_LABELS,
  BIOMES,
  CLASSES,
  decodeWorld,
  hasErrors,
  lintDungeon,
  normalizePartyCode,
  validateDungeonData,
  type CharacterClass,
  type DungeonMapData,
  type World,
} from '@dungeon/shared';
import { ApiClient, ApiError, loadSession, type DungeonSummary } from './net/api';
import { defaultServerUrl, EDITOR_TEST_MAP_KEY } from './net/config';
import { mountAccountWidget } from './ui/account';
import { BIOME_COLORS, WorldMap } from './ui/worldMap';
import type { GameConnection, GameMode } from './net/connection';
import { OfflineConnection } from './net/offline';
import { OnlineConnection } from './net/online';
import { Game } from './game/Game';
import { createDungeonMaterials, type Quality } from './render/textures';
import { controlsSummary, KEY_SCHEMES, loadKeyScheme, saveKeyScheme, type KeyScheme } from './game/controls';

// --- Selección de modo: ?mode=online|offline > VITE_GAME_MODE > offline ---
const params = new URLSearchParams(window.location.search);
const envMode = import.meta.env.VITE_GAME_MODE === 'online' ? 'online' : 'offline';
let mode: GameMode = params.get('mode') === 'online' ? 'online' : params.get('mode') === 'offline' ? 'offline' : envMode;

const CLASS_ICONS: Record<CharacterClass, string> = { WARRIOR: '⚔️', MAGE: '🔮', RANGER: '🏹', CLERIC: '✝️' };
const NAMES = ['Aldric', 'Mirena', 'Thorgar', 'Ysolde', 'Corvin', 'Lysa', 'Bram', 'Nimue'];

let selectedClass: CharacterClass = (params.get('class')?.toUpperCase() as CharacterClass) in CLASSES
  ? (params.get('class')?.toUpperCase() as CharacterClass)
  : 'WARRIOR';

let keyScheme: KeyScheme = loadKeyScheme();

// Las texturas procedurales se generan (en Web Workers) mientras el jugador
// está en el menú. Calidad baja: 512 px y sin desplazamiento (GPUs modestas).
// ?quality=low|high fuerza la calidad desde la URL.
const QUALITY_KEY = 'dungeon.quality';
function loadQuality(): Quality {
  const q = params.get('quality');
  if (q === 'low' || q === 'high') return q;
  try {
    return localStorage.getItem(QUALITY_KEY) === 'low' ? 'low' : 'high';
  } catch {
    return 'high';
  }
}
let quality: Quality = loadQuality();
let texturesReady = false;
let materialsGen = 0;
function loadMaterials(q: Quality) {
  const gen = ++materialsGen;
  texturesReady = false;
  return createDungeonMaterials(q, (done, total) => {
    if (gen !== materialsGen) return;
    texturesReady = done === total;
    const el = document.getElementById('start-status');
    if (!el || el.dataset.busy) return;
    el.className = 'mt-3 min-h-5 text-center text-sm text-stone-400';
    el.textContent = texturesReady ? '' : `Tallando la piedra… ${done}/${total}`;
  });
}
let materialsPromise = loadMaterials(quality);

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const nameInput = $<HTMLInputElement>('player-name');
const serverInput = $<HTMLInputElement>('server-url');
const status = $('start-status');
// El nombre del personaje es independiente de la cuenta: se recuerda el último usado.
const NAME_KEY = 'dungeon.playerName';
function loadPlayerName(): string | null {
  try {
    return localStorage.getItem(NAME_KEY);
  } catch {
    return null;
  }
}
function savePlayerName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* sin almacenamiento: solo esta sesión */
  }
}
nameInput.value = params.get('name') ?? loadPlayerName() ?? NAMES[Math.floor(Math.random() * NAMES.length)] ?? 'Aventurero';
serverInput.value = defaultServerUrl(params);

// --- Cuenta y mazmorra (solo online) ------------------------------------------
const api = () => new ApiClient(serverInput.value);
let selectedDungeon = params.get('dungeon') ?? '';
let dungeonList: DungeonSummary[] = [];
let isAdmin = false;
/** Mazmorras del jugador con sesión iniciada. */
let myDungeons = new Set<string>();

// --- Mapamundi ------------------------------------------------------------------
let world: World | null = null;
let takenPlots: { x: number; y: number }[] = [];
/** Eligiendo parcela para la mazmorra seleccionada (propia y publicada). */
let picking = false;
const WORLD_HINT = 'Arrastra para moverte y usa la rueda para acercarte. Pulsa una mazmorra para elegirla.';
const worldMap = new WorldMap($<HTMLCanvasElement>('world-map'), {
  onSelect: (id) => {
    selectedDungeon = id;
    renderDungeonSelect();
  },
  onPick: (x, y) => void placeOnPlot(x, y),
  onHover: (text) => {
    $('world-hover').textContent = text || (picking ? 'Pulsa una parcela libre (verde) para llevar allí tu mazmorra.' : WORLD_HINT);
  },
});
$('world-hover').textContent = WORLD_HINT;
$('world-legend').innerHTML = BIOMES.map(
  (b) => `<span class="inline-flex items-center gap-1"><span class="inline-block h-2 w-2 rounded-[1px]" style="background:${BIOME_COLORS[b]}"></span>${BIOME_LABELS[b]}</span>`,
).join('');

function renderWorldMap(): void {
  const dungeons = dungeonList
    .filter((d) => d.isValidated && !d.moderatedAt && d.tileX !== null && d.tileY !== null)
    .map((d) => ({ id: d.id, title: d.title, ownerName: d.ownerName, x: d.tileX as number, y: d.tileY as number }));
  const onMap = selectedDungeon === '' || dungeons.some((d) => d.id === selectedDungeon);
  worldMap.setState({ dungeons, taken: takenPlots, selected: onMap ? selectedDungeon : null, picking });
  $('world-hover').textContent = picking ? 'Pulsa una parcela libre (verde) para llevar allí tu mazmorra.' : WORLD_HINT;
}

/** Elegir, cambiar o dejar la parcela de una mazmorra propia ya publicada. */
function renderPlotActions(): void {
  const box = $('plot-actions');
  box.innerHTML = '';
  const d = dungeonList.find((x) => x.id === selectedDungeon);
  if (!world || !d || !myDungeons.has(d.id) || !d.isValidated || d.moderatedAt) {
    picking = false;
    return;
  }
  const button = (label: string, onClick: () => void) => {
    const b = document.createElement('button');
    b.className = 'rounded-sm border border-amber-800 bg-amber-950/60 px-2 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-900/60 disabled:opacity-50';
    b.textContent = label;
    b.addEventListener('click', onClick);
    box.appendChild(b);
    return b;
  };
  if (picking) {
    button('Cancelar', () => {
      picking = false;
      renderDungeonSelect();
    });
    return;
  }
  button(d.tileX === null ? 'Elegir parcela en el mapa' : 'Cambiar de parcela', () => {
    picking = true;
    renderDungeonSelect();
  });
  if (d.tileX !== null) {
    const leave = button('Dejar la parcela', () => {
      if (!window.confirm(`¿Dejar la parcela de «${d.title}»? Desaparecerá del mapa hasta que elijas otra.`)) return;
      leave.disabled = true;
      api()
        .clearPlot(d.id)
        .then(() => refreshDungeons())
        .catch((err: unknown) => {
          leave.disabled = false;
          $('dungeon-info').textContent = err instanceof ApiError ? err.message : String(err);
        });
    });
  }
}

async function placeOnPlot(x: number, y: number): Promise<void> {
  const d = dungeonList.find((x) => x.id === selectedDungeon);
  if (!d) return;
  if (!window.confirm(`¿Llevar «${d.title}» a la parcela (${x}, ${y})?`)) return;
  try {
    await api().setPlot(d.id, x, y);
    picking = false;
    await refreshDungeons();
    worldMap.centerOn(x, y);
  } catch (err) {
    $('dungeon-info').textContent = err instanceof ApiError ? err.message : String(err);
    await refreshDungeons();
  }
}

// --- Grupo: público, privado nuevo o unirse con código (?party=CÓDIGO) --------
type PartyChoice = 'public' | 'new' | 'join';
const linkedParty = normalizePartyCode(params.get('party') ?? '');
let partyChoice: PartyChoice = linkedParty ? 'join' : 'public';
const partyCodeInput = $<HTMLInputElement>('party-code');
if (linkedParty) partyCodeInput.value = linkedParty;

function renderPartyPicker(): void {
  const picker = $('party-picker');
  picker.innerHTML = '';
  const choices: [PartyChoice, string, string][] = [
    ['public', 'Público', 'con quien esté jugando'],
    ['new', 'Privado', 'grupo nuevo con código'],
    ['join', 'Con código', 'unirte a un grupo'],
  ];
  for (const [c, label, sub] of choices) {
    const b = document.createElement('button');
    b.className = 'pick';
    b.dataset.active = String(c === partyChoice);
    b.innerHTML = `<span class="font-bold">${label}</span><span class="text-[10px] text-stone-500">${sub}</span>`;
    b.addEventListener('click', () => {
      partyChoice = c;
      renderPartyPicker();
      if (c === 'join') partyCodeInput.focus();
    });
    picker.appendChild(b);
  }
  partyCodeInput.classList.toggle('hidden', partyChoice !== 'join');
  const info = $('party-info');
  const draft = dungeonList.find((d) => d.id === selectedDungeon && !d.isValidated);
  if (draft) info.textContent = 'Los borradores se validan a solas: el grupo no cuenta.';
  else if (partyChoice === 'public') info.textContent = 'Entras con otros jugadores; si la instancia está llena (4), se abre otra.';
  else if (partyChoice === 'new') info.textContent = 'Una instancia solo para tu grupo. Al entrar verás el código para invitar.';
  else info.textContent = 'Escribe el código que te han pasado (6 letras y números).';
}

/** Lo que se envía en JOIN.party, o un error para mostrar. */
function partyRequest(): { party?: string } | { error: string } {
  if (partyChoice === 'public') return {};
  if (partyChoice === 'new') return { party: 'new' };
  const code = normalizePartyCode(partyCodeInput.value);
  return code ? { party: code } : { error: 'Ese código de grupo no es válido: son 6 letras y números.' };
}
const dungeonSelect = $<HTMLSelectElement>('dungeon-select');

function loadEditorTestMap(): DungeonMapData | null {
  try {
    const map = validateDungeonData(JSON.parse(localStorage.getItem(EDITOR_TEST_MAP_KEY) ?? 'null'));
    return hasErrors(lintDungeon(map)) ? null : map;
  } catch {
    return null;
  }
}
const editorTestMap = params.has('testmap') ? loadEditorTestMap() : null;

function renderDungeonInfo(): void {
  const d = dungeonList.find((x) => x.id === selectedDungeon);
  const info = $('dungeon-info');
  if (!selectedDungeon) info.textContent = 'La mazmorra oficial de pruebas: palanca, placas, un esqueleto y la salida.';
  else if (!d) info.textContent = 'Mazmorra enlazada directamente.';
  else if (d.moderatedAt) info.textContent = `Retirada por moderación: ${d.moderationReason ?? 'sin motivo'}.`;
  else if (!d.isValidated) info.textContent = 'Borrador: entra tú solo y llega a la salida para publicarla.';
  else {
    const where = d.tileX === null ? (myDungeons.has(d.id) ? ' · sin parcela: elige una para que aparezca en el mapa' : ' · sin parcela') : '';
    info.textContent = `${d.width}×${d.height} · de ${d.ownerName ?? 'oficial'} · superada ${d.clearCount} ${d.clearCount === 1 ? 'vez' : 'veces'} · ${d.deathCount} muertes${where}`;
  }
}

/** Botones de moderación para la mazmorra elegida (solo administradores). */
function renderAdminActions(): void {
  const box = $('admin-actions');
  box.innerHTML = '';
  const d = dungeonList.find((x) => x.id === selectedDungeon);
  if (!isAdmin || !d || (!d.moderatedAt && !d.isValidated)) return;
  const b = document.createElement('button');
  b.className = 'rounded-sm border border-red-800 bg-red-950/60 px-2 py-1 text-[11px] font-bold text-red-200 hover:bg-red-900/60 disabled:opacity-50';
  b.textContent = d.moderatedAt ? 'Restaurar (moderación)' : 'Retirar (moderación)';
  b.addEventListener('click', () => {
    const reason = d.moderatedAt ? null : window.prompt(`Motivo para retirar «${d.title}» (lo verá su autor):`)?.trim();
    if (reason === undefined || reason === '') return;
    b.disabled = true;
    const call = reason === null ? api().restore(d.id) : api().unpublish(d.id, reason);
    call
      .then(() => refreshDungeons())
      .catch((err: unknown) => {
        b.disabled = false;
        $('dungeon-info').textContent = err instanceof ApiError ? err.message : String(err);
      });
  });
  box.appendChild(b);
}

function renderDungeonSelect(): void {
  dungeonSelect.innerHTML = '';
  const add = (value: string, label: string, group?: HTMLOptGroupElement) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    (group ?? dungeonSelect).appendChild(o);
  };
  add('', 'Cripta de Pruebas · oficial');
  const published = dungeonList.filter((d) => d.isValidated && !d.moderatedAt);
  const drafts = dungeonList.filter((d) => !d.isValidated && !d.moderatedAt);
  const removed = dungeonList.filter((d) => d.moderatedAt);
  if (published.length > 0) {
    const g = document.createElement('optgroup');
    g.label = 'Publicadas';
    for (const d of published) add(d.id, `${d.title} — ${d.ownerName ?? 'oficial'}`, g);
    dungeonSelect.appendChild(g);
  }
  if (drafts.length > 0) {
    const g = document.createElement('optgroup');
    g.label = 'Mis borradores (sin validar)';
    for (const d of drafts) add(d.id, `✎ ${d.title}`, g);
    dungeonSelect.appendChild(g);
  }
  if (removed.length > 0) {
    const g = document.createElement('optgroup');
    g.label = 'Retiradas por moderación';
    for (const d of removed) add(d.id, `⛔ ${d.title} — ${d.ownerName ?? 'oficial'}`, g);
    dungeonSelect.appendChild(g);
  }
  if (selectedDungeon && !dungeonList.some((d) => d.id === selectedDungeon)) add(selectedDungeon, 'Mazmorra enlazada');
  dungeonSelect.value = selectedDungeon;
  renderDungeonInfo();
  renderAdminActions();
  renderPlotActions();
  renderPartyPicker();
  renderWorldMap();
}

let refreshSeq = 0;
async function refreshDungeons(): Promise<void> {
  if (mode !== 'online') return;
  const seq = ++refreshSeq;
  const client = api();
  try {
    const session = await client.checkSession();
    const admin = session?.isAdmin === true;
    const [published, mine, removed, worldInfo] = await Promise.all([
      client.listPublished(),
      session ? client.listMine() : Promise.resolve([]),
      admin ? client.listModerated() : Promise.resolve([]),
      client.getWorld().catch(() => null),
    ]);
    if (seq !== refreshSeq) return;
    isAdmin = admin;
    myDungeons = new Set(mine.map((d) => d.id));
    if (worldInfo) {
      if (!world) {
        world = decodeWorld(worldInfo.world);
        worldMap.setWorld(world);
        // Al volver por el portal de salida (?plot=x,y) se enfoca la parcela de la mazmorra.
        const back = /^(\d+),(\d+)$/.exec(params.get('plot') ?? '');
        if (back) worldMap.focus(Number(back[1]), Number(back[2]));
      }
      takenPlots = worldInfo.taken;
    }
    $('world-box').classList.toggle('hidden', !world);
    const byId = new Map<string, DungeonSummary>();
    for (const d of [...published, ...mine, ...removed]) byId.set(d.id, d);
    dungeonList = [...byId.values()];
  } catch {
    if (seq !== refreshSeq) return;
    dungeonList = [];
    myDungeons = new Set();
  }
  renderDungeonSelect();
}

dungeonSelect.addEventListener('change', () => {
  selectedDungeon = dungeonSelect.value;
  picking = false;
  renderDungeonSelect();
  const d = dungeonList.find((x) => x.id === selectedDungeon);
  if (d?.tileX != null && d.tileY != null) worldMap.centerOn(d.tileX, d.tileY);
});
serverInput.addEventListener('change', () => void refreshDungeons());
window.addEventListener('dungeon:session', () => void refreshDungeons());
mountAccountWidget($('account-box'), api);
$<HTMLAnchorElement>('editor-link').addEventListener('click', (ev) => {
  ev.preventDefault();
  const q = new URLSearchParams();
  if (serverInput.value !== defaultServerUrl(new URLSearchParams())) q.set('server', serverInput.value);
  window.location.href = `editor.html${q.size > 0 ? `?${q}` : ''}`;
});

function renderPickers(): void {
  const classPicker = $('class-picker');
  classPicker.innerHTML = '';
  for (const cls of Object.keys(CLASSES) as CharacterClass[]) {
    const b = document.createElement('button');
    b.className = 'pick';
    b.dataset.active = String(cls === selectedClass);
    b.innerHTML = `<span class="text-2xl">${CLASS_ICONS[cls]}</span><span class="mt-1">${CLASSES[cls].label}</span><span class="text-[10px] text-stone-500">${CLASSES[cls].maxHp} PV</span>`;
    b.addEventListener('click', () => {
      selectedClass = cls;
      renderPickers();
    });
    classPicker.appendChild(b);
  }
  const modePicker = $('mode-picker');
  modePicker.innerHTML = '';
  const modes: [GameMode, string, string][] = [
    ['offline', 'Offline', 'simulación local'],
    ['online', 'Online', 'servidor WebSocket'],
  ];
  for (const [m, label, sub] of modes) {
    const b = document.createElement('button');
    b.className = 'pick';
    b.dataset.active = String(m === mode);
    b.innerHTML = `<span class="font-bold">${label}</span><span class="text-[10px] text-stone-500">${sub}</span>`;
    b.addEventListener('click', () => {
      mode = m;
      renderPickers();
      void refreshDungeons();
    });
    modePicker.appendChild(b);
  }
  serverInput.classList.toggle('hidden', mode !== 'online');
  $('online-section').classList.toggle('hidden', mode !== 'online');

  const schemePicker = $('scheme-picker');
  schemePicker.innerHTML = '';
  for (const scheme of Object.keys(KEY_SCHEMES) as KeyScheme[]) {
    const b = document.createElement('button');
    b.className = 'pick';
    b.dataset.active = String(scheme === keyScheme);
    b.innerHTML = `<span class="font-bold">${KEY_SCHEMES[scheme].label}</span><span class="text-[10px] text-stone-500">${KEY_SCHEMES[scheme].description}</span>`;
    b.addEventListener('click', () => {
      keyScheme = scheme;
      saveKeyScheme(scheme);
      renderPickers();
    });
    schemePicker.appendChild(b);
  }
  const qualityPicker = $('quality-picker');
  qualityPicker.innerHTML = '';
  const qualities: [Quality, string, string][] = [
    ['high', 'Alta', 'relieve real (desplazamiento)'],
    ['low', 'Baja', 'texturas ligeras, GPU modesta'],
  ];
  for (const [q, label, sub] of qualities) {
    const b = document.createElement('button');
    b.className = 'pick';
    b.dataset.active = String(q === quality);
    b.innerHTML = `<span class="font-bold">${label}</span><span class="text-[10px] text-stone-500">${sub}</span>`;
    b.addEventListener('click', () => {
      if (q === quality) return;
      quality = q;
      try {
        localStorage.setItem(QUALITY_KEY, q);
      } catch {
        /* sin almacenamiento: solo esta sesión */
      }
      materialsPromise = loadMaterials(q);
      renderPickers();
    });
    qualityPicker.appendChild(b);
  }
  $('controls-hint').textContent = `${controlsSummary(keyScheme)} · F o clic interactuar · 1-4 habilidades · Intro chat`;
}

async function start(): Promise<void> {
  const join = { name: nameInput.value.trim() || 'Aventurero', characterClass: selectedClass };
  if (nameInput.value.trim()) savePlayerName(join.name);
  const session = loadSession();
  const party = mode === 'online' ? partyRequest() : {};
  if ('error' in party) {
    status.className = 'mt-3 min-h-5 text-center text-sm text-red-300';
    status.textContent = party.error;
    return;
  }
  const connection: GameConnection =
    mode === 'online'
      ? new OnlineConnection(serverInput.value.trim(), {
          ...(session ? { token: session.token } : {}),
          ...(selectedDungeon ? { dungeonId: selectedDungeon } : {}),
          ...party,
        })
      : new OfflineConnection(editorTestMap ?? undefined);
  status.className = 'mt-3 min-h-5 text-center text-sm text-stone-400';
  $<HTMLButtonElement>('start-btn').disabled = true;
  if (!texturesReady) status.textContent = 'Terminando de tallar la piedra…';
  const materials = await materialsPromise;
  status.dataset.busy = '1';
  status.textContent = mode === 'online' ? 'Conectando…' : '';
  let entered = false;
  const game = new Game($<HTMLCanvasElement>('scene'), connection, join, (s, detail) => {
    if (s === 'connected' && !entered) {
      entered = true;
      $('start-screen').classList.add('hidden');
    }
    if ((s === 'error' || s === 'disconnected') && !entered) {
      status.className = 'mt-3 min-h-5 text-center text-sm text-red-300';
      status.textContent = detail ?? '¿Está el servidor arrancado? (npm run dev:server)';
      connection.dispose();
      $<HTMLButtonElement>('start-btn').disabled = false;
    }
  }, keyScheme, materials);
  $<HTMLButtonElement>('start-btn').disabled = true;
  game.start();
  // Solo en desarrollo: acceso desde la consola para depurar (window.__game).
  if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
}

renderPickers();
renderPartyPicker();
void refreshDungeons();
if (params.has('testmap') && !editorTestMap) {
  status.textContent = 'El mapa de prueba del editor no es válido; se usará la cripta de pruebas.';
}
$('start-btn').addEventListener('click', () => void start());
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void start();
});
if (params.has('autostart')) void start();
