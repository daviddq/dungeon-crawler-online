import './style.css';
import { CLASSES, type CharacterClass } from '@dungeon/shared';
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
const defaultServerUrl =
  params.get('server') ?? (import.meta.env.VITE_SERVER_URL as string | undefined) ?? `ws://${window.location.hostname}:2567`;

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
nameInput.value = params.get('name') ?? NAMES[Math.floor(Math.random() * NAMES.length)] ?? 'Aventurero';
serverInput.value = defaultServerUrl;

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
    });
    modePicker.appendChild(b);
  }
  serverInput.classList.toggle('hidden', mode !== 'online');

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
  const connection: GameConnection = mode === 'online' ? new OnlineConnection(serverInput.value.trim()) : new OfflineConnection();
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
$('start-btn').addEventListener('click', () => void start());
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void start();
});
if (params.has('autostart')) void start();
