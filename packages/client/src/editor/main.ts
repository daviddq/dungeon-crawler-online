// 2D dungeon editor: paints the map, places mechanisms, validates live and
// saves to the server. "Test offline" uses the same simulation as the game.
import {
  ENEMIES,
  ENEMY_TYPES,
  hasErrors,
  KEY_COLOR_DEFS,
  lintDungeon,
  MapValidationError,
  normalizeDungeonData,
  validateDungeonData,
  type DungeonIssue,
  type DungeonMapData,
} from '@dungeon/shared';
import { ApiClient, ApiError, loadSession, type DungeonSummary } from '../net/api';
import { defaultServerUrl, EDITOR_TEST_MAP_KEY } from '../net/config';
import { mountAccountWidget } from '../ui/account';
import { drawMap, ENEMY_ICONS } from './draw';
import { renderInspector } from './inspector';
import {
  applyTool,
  DEFAULT_BRUSHES,
  ITEM_BRUSHES,
  MAX_SIZE,
  MIN_SIZE,
  newMap,
  rectCells,
  removeObject,
  resize,
  SHAPE_TOOLS,
  type CellRect,
  type PaintShape,
  selectionExists,
  type Brushes,
  type ItemBrush,
  type Selection,
  type Tool,
} from './model';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const params = new URLSearchParams(window.location.search);
const serverUrl = defaultServerUrl(params);
const api = new ApiClient(serverUrl);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const TOOLS: { id: Tool; key: string; icon: string; label: string; hint: string }[] = [
  { id: 'SELECT', key: 'V', icon: '👆', label: 'Select', hint: 'Select an object to change its properties in the inspector. Del deletes it.' },
  { id: 'WALL', key: 'M', icon: '🧱', label: 'Wall', hint: 'Paints walls. Drag to paint; choose rectangle or outline below (or use Shift + drag).' },
  { id: 'FLOOR', key: 'S', icon: '⬜', label: 'Floor', hint: 'Paints walkable floor. With “Rectangle” you carve out a room in one stroke.' },
  { id: 'PIT', key: 'F', icon: '⚫', label: 'Pit', hint: 'Impassable tile; projectiles fly over it.' },
  { id: 'SPAWN', key: 'E', icon: '🟢', label: 'Entrance', hint: 'Places the entrance. Click it again to rotate it.' },
  { id: 'EXIT', key: 'X', icon: '🔵', label: 'Exit', hint: 'The exit rune: reaching it clears the dungeon.' },
  { id: 'TORCH', key: 'A', icon: '🔥', label: 'Torch', hint: 'On a wall next to floor. Click it to change face or remove it.' },
  { id: 'LEVER', key: 'P', icon: '🕹️', label: 'Lever', hint: 'On a wall next to floor; it is operated from that face. Click it to change face or remove it. Timer in the inspector.' },
  { id: 'PLATE', key: 'L', icon: '🟨', label: 'Plate', hint: 'Pressure plate. Hollow: active while stepped on (HOLD). Filled: stays down (LATCH). Mode and timer in the inspector.' },
  { id: 'DOOR', key: 'D', icon: '🚪', label: 'Door', hint: 'Places a door, portcullis or moving wall. In the inspector: manual (and whether it starts open), by mechanisms or with a colored lock.' },
  { id: 'SPIKES', key: 'T', icon: '🔺', label: 'Spikes', hint: 'Trap: 8 damage when stepped on (cannot be blocked).' },
  { id: 'ENEMY', key: 'K', icon: '💀', label: 'Enemy', hint: 'Choose the type below. Click it again to rotate it.' },
  { id: 'CHEST', key: 'C', icon: '🧰', label: 'Chest', hint: 'Blocks its tile and opens with F. Contents (gold, key, potion) in the inspector. Click it to rotate it.' },
  { id: 'ITEM', key: 'O', icon: '💰', label: 'Item', hint: 'Loose gold, potion or key: picked up when stepped on. Choose which one below.' },
  { id: 'LINK', key: 'N', icon: '🔗', label: 'Link', hint: 'Choose a door and click levers/plates: 1st click = must be active (yellow), 2nd = inactive (red), 3rd = remove.' },
  { id: 'ERASE', key: 'B', icon: '🧽', label: 'Erase', hint: 'Removes objects from tiles (not the entrance). Drag, or choose “Rectangle” to clear an area.' },
];

/** Rectangle preview color depending on the tool. */
const PREVIEW_COLOR: Partial<Record<Tool, string>> = {
  WALL: 'rgba(150,110,70,0.55)',
  FLOOR: 'rgba(220,210,190,0.45)',
  PIT: 'rgba(0,0,0,0.6)',
  ERASE: 'rgba(230,80,80,0.35)',
};

// --- State -------------------------------------------------------------------
interface Doc {
  map: DungeonMapData;
  /** Saved dungeon being edited (null = new, unsaved). */
  id: string | null;
  revision: number;
  isValidated: boolean;
  dirty: boolean;
}
const DRAFT_KEY = 'dungeon.editor.draft';

function loadDraft(): Doc | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Doc | null;
    if (!d) return null;
    d.map = normalizeDungeonData(validateDungeonData(d.map));
    return d;
  } catch {
    return null;
  }
}
let doc: Doc = loadDraft() ?? { map: newMap(), id: null, revision: 0, isValidated: false, dirty: false };
let tool: Tool = 'WALL';
let selected: Selection | null = null;
let brushes: Brushes = { ...DEFAULT_BRUSHES };
let shape: PaintShape = 'FREE';
/** Rectangle being dragged (RECT/OUTLINE shape or Shift). */
let rectDrag: (CellRect & { outline: boolean }) | null = null;
let issues: DungeonIssue[] = [];
let hover: { x: number; y: number } | null = null;
let flash: { x: number; y: number } | null = null;
let myDungeons: DungeonSummary[] = [];
const undoStack: string[] = [];
const redoStack: string[] = [];

const canvas = $<HTMLCanvasElement>('map-canvas');
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
let cell = 28;

function saveDraft(): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(doc));
  } catch {
    /* no storage */
  }
}

function say(text: string, tone: 'info' | 'ok' | 'error' = 'info'): void {
  const el = $('message');
  el.className = `min-h-10 text-sm ${tone === 'error' ? 'text-red-300' : tone === 'ok' ? 'text-emerald-300' : 'text-stone-300'}`;
  el.textContent = text;
}

// --- Drawing -------------------------------------------------------------------
function fitCell(): void {
  const wrap = $('canvas-wrap');
  const availW = wrap.clientWidth - 24;
  const availH = wrap.clientHeight - 24;
  cell = Math.max(14, Math.min(44, Math.floor(Math.min(availW / doc.map.width, availH / doc.map.height))));
}

function redraw(): void {
  drawMap(ctx, doc.map, { cell, selected, issues, hover, flash, preview: rectDrag ? { cells: rectCells(rectDrag, rectDrag.outline), color: PREVIEW_COLOR[tool] ?? 'rgba(255,255,255,0.25)' } : null });
}

function select(sel: Selection | null): void {
  selected = sel && selectionExists(doc.map, sel) ? sel : null;
  renderInspectorPanel();
  redraw();
}

function editMap(mutate: (m: DungeonMapData) => void): void {
  const before = JSON.stringify(doc.map);
  mutate(doc.map);
  if (JSON.stringify(doc.map) === before) {
    renderInspectorPanel();
    return;
  }
  undoStack.push(before);
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
  changed();
}

function renderInspectorPanel(): void {
  if (selected && !selectionExists(doc.map, selected)) selected = null;
  renderInspector($('inspector'), doc.map, selected, {
    edit: editMap,
    select,
    linking: tool === 'LINK',
    startLinking: (doorId) => {
      selected = { kind: 'door', id: doorId };
      setTool('LINK');
      say('Click the levers and plates that control this door.');
    },
    stopLinking: () => {
      if (tool === 'LINK') setTool('SELECT');
    },
  });
}

function renderIssues(): void {
  const list = $('issues');
  list.innerHTML = '';
  if (issues.length === 0) {
    list.innerHTML = '<div class="text-emerald-300">No issues. Ready to test!</div>';
    return;
  }
  for (const i of [...issues].sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))) {
    const b = document.createElement('button');
    b.className = `rounded-sm border px-2 py-1 text-left text-xs ${i.level === 'error' ? 'border-red-900/70 bg-red-950/40 text-red-200' : 'border-amber-900/60 bg-amber-950/30 text-amber-200'}`;
    b.textContent = `${i.level === 'error' ? '✖' : '⚠'} ${i.message}${i.x !== undefined ? ` (${i.x},${i.y})` : ''}`;
    if (i.x !== undefined && i.y !== undefined) {
      const spot = { x: i.x, y: i.y };
      b.addEventListener('click', () => {
        flash = spot;
        redraw();
        window.setTimeout(() => {
          if (flash === spot) {
            flash = null;
            redraw();
          }
        }, 1200);
      });
    }
    list.appendChild(b);
  }
}

function renderDocStatus(): void {
  const s = $('doc-status');
  const moderated = doc.id ? myDungeons.find((d) => d.id === doc.id)?.moderationReason : undefined;
  const state = !doc.id
    ? 'New · unsaved'
    : moderated
      ? `Removed by moderation: ${moderated}`
      : doc.isValidated
        ? `Published · revision ${doc.revision}`
        : `Draft · revision ${doc.revision}`;
  s.textContent = `${state}${doc.dirty ? ' · unsaved changes' : ''}`;
  $<HTMLInputElement>('title-input').value = doc.map.name;
  $<HTMLInputElement>('width-input').value = String(doc.map.width);
  $<HTMLInputElement>('height-input').value = String(doc.map.height);
  const session = loadSession();
  $<HTMLButtonElement>('save-btn').disabled = !session;
  $<HTMLButtonElement>('save-btn').title = session ? '' : 'Sign in to save';
  $<HTMLButtonElement>('validate-btn').disabled = !session || !doc.id;
  $<HTMLButtonElement>('delete-btn').disabled = !session || !doc.id;
}

function refresh(): void {
  issues = lintDungeon(doc.map);
  fitCell();
  redraw();
  renderIssues();
  renderDocStatus();
  renderMyList();
  renderInspectorPanel();
}

function changed(): void {
  doc.dirty = true;
  saveDraft();
  refresh();
}

function pushUndo(): void {
  undoStack.push(JSON.stringify(doc.map));
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
}

function restore(from: string[], to: string[]): void {
  const snap = from.pop();
  if (!snap) return;
  to.push(JSON.stringify(doc.map));
  doc.map = JSON.parse(snap) as DungeonMapData;
  if (!selectionExists(doc.map, selected)) selected = null;
  changed();
}

// --- Tools ----------------------------------------------------------------
function renderTools(): void {
  const bar = $('tools');
  bar.innerHTML = '';
  for (const t of TOOLS) {
    const b = document.createElement('button');
    b.className = 'ed-tool';
    b.dataset.active = String(t.id === tool);
    b.title = `${t.label} [${t.key}]`;
    b.innerHTML = `<span class="text-lg leading-none">${t.icon}</span><span>${t.label}</span><span class="text-[9px] text-stone-500">${t.key}</span>`;
    b.addEventListener('click', () => setTool(t.id));
    bar.appendChild(b);
  }
  const def = TOOLS.find((t) => t.id === tool);
  $('tool-hint').textContent = def ? `${def.icon} ${def.hint}` : '';
  renderBrushes();
}

/** Brushes of the active tool (door, enemy or item type). */
function renderBrushes(): void {
  const bar = $('brushes');
  bar.innerHTML = '';
  const add = (label: string, active: boolean, title: string, onPick: () => void, color?: string) => {
    const b = document.createElement('button');
    b.className = 'ed-tool min-w-0 flex-row gap-1 px-2 text-xs';
    b.dataset.active = String(active);
    b.title = title;
    b.textContent = label;
    if (color) b.style.color = color;
    b.addEventListener('click', () => {
      onPick();
      renderBrushes();
    });
    bar.appendChild(b);
  };
  if (SHAPE_TOOLS.includes(tool)) {
    const shapes: { id: PaintShape; label: string; title: string }[] = [
      { id: 'FREE', label: '✏️ Freehand', title: 'Drag to paint tile by tile' },
      { id: 'RECT', label: '⬛ Rectangle', title: 'Drag from one corner to the opposite one to fill a rectangle (also with Shift + drag)' },
    ];
    if (tool !== 'ERASE') shapes.push({ id: 'OUTLINE', label: '⬜ Outline', title: 'Drag to paint only the border of the rectangle' });
    for (const s of shapes) add(s.label, shape === s.id, s.title, () => (shape = s.id));
  } else if (tool === 'DOOR') {
    add('🚪 Door', brushes.DOOR === 'DOOR', 'Wooden door', () => (brushes.DOOR = 'DOOR'));
    add('⛓️ Portcullis', brushes.DOOR === 'PORTCULLIS', 'Iron portcullis (you can see through it)', () => (brushes.DOOR = 'PORTCULLIS'));
    add('🧱 Moving wall', brushes.DOOR === 'WALL', 'Looks like a wall; plates and levers make it slide back and sink', () => (brushes.DOOR = 'WALL'));
  } else if (tool === 'ENEMY') {
    for (const t of ENEMY_TYPES) add(`${ENEMY_ICONS[t]} ${ENEMIES[t].name}`, brushes.ENEMY === t, ENEMIES[t].description, () => (brushes.ENEMY = t));
  } else if (tool === 'ITEM') {
    const label = (b: ItemBrush) => (b === 'GOLD' ? '💰 Gold' : b === 'POTION' ? '🧪 Potion' : `🗝️ ${capitalize(KEY_COLOR_DEFS[b.slice(4) as keyof typeof KEY_COLOR_DEFS].name)} key`);
    for (const b of ITEM_BRUSHES) {
      const color = b.startsWith('KEY_') ? KEY_COLOR_DEFS[b.slice(4) as keyof typeof KEY_COLOR_DEFS].color : undefined;
      add(label(b), brushes.ITEM === b, label(b), () => (brushes.ITEM = b), color);
    }
  }
  bar.classList.toggle('hidden', bar.childElementCount === 0);
}

function setTool(t: Tool): void {
  tool = t;
  renderTools();
  renderInspectorPanel();
  redraw();
}

function cellAt(ev: MouseEvent): { x: number; y: number } | null {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor(((ev.clientX - r.left) / r.width) * doc.map.width);
  const y = Math.floor(((ev.clientY - r.top) / r.height) * doc.map.height);
  return x >= 0 && y >= 0 && x < doc.map.width && y < doc.map.height ? { x, y } : null;
}

function use(t: Tool, x: number, y: number, recordUndo: boolean): void {
  const before = JSON.stringify(doc.map);
  const res = applyTool(doc.map, t, x, y, selected, brushes);
  if (res.select !== undefined) selected = res.select;
  if (res.message) say(res.message);
  if (res.changed) {
    if (recordUndo) {
      undoStack.push(before);
      if (undoStack.length > 100) undoStack.shift();
      redoStack.length = 0;
    }
    changed();
  } else {
    renderInspectorPanel();
    redraw();
  }
}

/** Applies the tool to every tile in the rectangle as a single undo step. */
function applyRect(r: CellRect & { outline: boolean }): void {
  const before = JSON.stringify(doc.map);
  const cells = rectCells(r, r.outline);
  let message: string | undefined;
  for (const p of cells) {
    const res = applyTool(doc.map, tool, p.x, p.y, selected, brushes);
    if (res.message) message ??= res.message;
  }
  if (JSON.stringify(doc.map) === before) {
    if (message) say(message);
    redraw();
    return;
  }
  undoStack.push(before);
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
  const w = Math.abs(r.x1 - r.x0) + 1;
  const h = Math.abs(r.y1 - r.y0) + 1;
  say(message ? `${w}×${h} applied; some tile stayed the same: ${message}` : `${w}×${h}: ${cells.length} tiles.`);
  changed();
}

let painting = false;
let paintedThisStroke = new Set<string>();
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
canvas.addEventListener('mousedown', (ev) => {
  const c = cellAt(ev);
  if (!c) return;
  if (ev.button === 2) {
    use('ERASE', c.x, c.y, true);
    return;
  }
  if (ev.button !== 0) return;
  if (SHAPE_TOOLS.includes(tool) && (shape !== 'FREE' || ev.shiftKey)) {
    rectDrag = { x0: c.x, y0: c.y, x1: c.x, y1: c.y, outline: shape === 'OUTLINE' && tool !== 'ERASE' && !ev.shiftKey };
    redraw();
    return;
  }
  if (SHAPE_TOOLS.includes(tool)) {
    painting = true;
    pushUndo();
    paintedThisStroke = new Set([`${c.x},${c.y}`]);
    use(tool, c.x, c.y, false);
    return;
  }
  use(tool, c.x, c.y, true);
});
canvas.addEventListener('mousemove', (ev) => {
  const c = cellAt(ev);
  const moved = c?.x !== hover?.x || c?.y !== hover?.y;
  hover = c;
  if (rectDrag) {
    if (c && (c.x !== rectDrag.x1 || c.y !== rectDrag.y1)) {
      rectDrag.x1 = c.x;
      rectDrag.y1 = c.y;
      redraw();
    }
    return;
  }
  if (painting && c && !paintedThisStroke.has(`${c.x},${c.y}`)) {
    paintedThisStroke.add(`${c.x},${c.y}`);
    use(tool, c.x, c.y, false);
  } else if (moved) {
    redraw();
  }
});
canvas.addEventListener('mouseleave', () => {
  hover = null;
  redraw();
});
window.addEventListener('mouseup', () => {
  if (rectDrag) {
    const r = rectDrag;
    rectDrag = null;
    applyRect(r);
    return;
  }
  if (!painting) return;
  painting = false;
  // A stroke that changed nothing leaves no entry in the history.
  if (undoStack[undoStack.length - 1] === JSON.stringify(doc.map)) undoStack.pop();
});

window.addEventListener('keydown', (ev) => {
  const target = ev.target as HTMLElement;
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
    ev.preventDefault();
    if (ev.shiftKey) restore(redoStack, undoStack);
    else restore(undoStack, redoStack);
    return;
  }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') {
    ev.preventDefault();
    restore(redoStack, undoStack);
    return;
  }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const t = TOOLS.find((x) => x.key === ev.key.toUpperCase());
  if (t) setTool(t.id);
  if (ev.key === 'Escape') {
    if (rectDrag) {
      rectDrag = null;
      redraw();
    } else select(null);
  }
  if ((ev.key === 'Delete' || ev.key === 'Backspace') && selected) {
    const sel = selected;
    selected = null;
    editMap((m) => removeObject(m, sel));
  }
});
window.addEventListener('resize', () => {
  fitCell();
  redraw();
});
window.addEventListener('beforeunload', (ev) => {
  if (doc.dirty) ev.preventDefault();
});

// --- Name and size -------------------------------------------------------------
$<HTMLInputElement>('title-input').addEventListener('input', (ev) => {
  doc.map.name = (ev.target as HTMLInputElement).value;
  doc.dirty = true;
  saveDraft();
  issues = lintDungeon(doc.map);
  renderIssues();
  $('doc-status').textContent = $('doc-status').textContent?.replace(/( · unsaved changes)?$/, ' · unsaved changes') ?? '';
});
$('resize-btn').addEventListener('click', () => {
  const w = Number($<HTMLInputElement>('width-input').value);
  const h = Number($<HTMLInputElement>('height-input').value);
  if (!Number.isFinite(w) || !Number.isFinite(h)) return;
  if (w < MIN_SIZE || h < MIN_SIZE || w > MAX_SIZE || h > MAX_SIZE) {
    say(`The size must be between ${MIN_SIZE} and ${MAX_SIZE}.`, 'error');
    return;
  }
  pushUndo();
  resize(doc.map, w, h);
  changed();
});

// --- My dungeons ---------------------------------------------------------------
function confirmDiscard(): boolean {
  return !doc.dirty || window.confirm('You have unsaved changes. Discard them?');
}

function renderMyList(): void {
  const list = $('my-list');
  list.innerHTML = '';
  if (!loadSession()) {
    list.innerHTML = '<div class="text-xs text-stone-500">Sign in to view and save your dungeons.</div>';
    return;
  }
  if (myDungeons.length === 0) {
    list.innerHTML = '<div class="text-xs text-stone-500">You have not saved any yet.</div>';
    return;
  }
  for (const d of myDungeons) {
    const b = document.createElement('button');
    const active = d.id === doc.id;
    b.className = `flex items-center justify-between rounded-sm border px-2 py-1 text-left ${active ? 'border-amber-500 bg-amber-950/50' : 'border-amber-900/40 bg-black/40 hover:border-amber-700'}`;
    const name = document.createElement('span');
    name.className = 'truncate';
    name.textContent = d.title;
    const chip = document.createElement('span');
    chip.className = `ml-2 shrink-0 text-[10px] ${d.moderatedAt ? 'text-red-300' : d.isValidated ? 'text-emerald-300' : 'text-stone-400'}`;
    chip.textContent = d.moderatedAt ? 'removed' : d.isValidated ? 'published' : 'draft';
    if (d.moderatedAt) b.title = `Removed by moderation: ${d.moderationReason ?? 'no reason given'}`;
    b.append(name, chip);
    b.addEventListener('click', () => void openDungeon(d.id));
    list.appendChild(b);
  }
}

async function refreshMyDungeons(): Promise<void> {
  if (!loadSession()) {
    myDungeons = [];
    renderMyList();
    renderDocStatus();
    return;
  }
  try {
    myDungeons = await api.listMine();
    // If the open dungeon was validated from the game, reflect its state.
    const current = myDungeons.find((d) => d.id === doc.id);
    if (current && !doc.dirty) {
      doc.isValidated = current.isValidated;
      doc.revision = current.revision;
      saveDraft();
    }
  } catch (err) {
    myDungeons = [];
    if (err instanceof ApiError) say(err.message, 'error');
  }
  renderMyList();
  renderDocStatus();
}

async function openDungeon(id: string): Promise<void> {
  if (id === doc.id && !doc.dirty) return;
  if (!confirmDiscard()) return;
  try {
    const rec = await api.get(id);
    doc = { map: rec.map, id: rec.id, revision: rec.revision, isValidated: rec.isValidated, dirty: false };
    undoStack.length = 0;
    redoStack.length = 0;
    selected = null;
    saveDraft();
    say(`Opened “${rec.title}”.`);
    refresh();
  } catch (err) {
    say(err instanceof ApiError ? err.message : String(err), 'error');
  }
}

$('new-btn').addEventListener('click', () => {
  if (!confirmDiscard()) return;
  doc = { map: newMap(), id: null, revision: 0, isValidated: false, dirty: false };
  undoStack.length = 0;
  redoStack.length = 0;
  selected = null;
  saveDraft();
  say('New dungeon.');
  refresh();
});

// --- Actions ---------------------------------------------------------------------
$('save-btn').addEventListener('click', () => void save());
async function save(): Promise<boolean> {
  if (!loadSession()) {
    say('Sign in to save.', 'error');
    return false;
  }
  if (hasErrors(issues)) {
    say('Fix the errors before saving.', 'error');
    return false;
  }
  if (doc.id && doc.isValidated && doc.dirty) {
    if (!window.confirm('This dungeon is published. If you save the changes it will go back to draft until you clear it again. Save?')) return false;
  }
  const btn = $<HTMLButtonElement>('save-btn');
  btn.disabled = true;
  try {
    const map = normalizeDungeonData(doc.map);
    const rec = doc.id ? await api.update(doc.id, map) : await api.create(map);
    doc = { map: rec.map, id: rec.id, revision: rec.revision, isValidated: rec.isValidated, dirty: false };
    saveDraft();
    say(rec.isValidated ? 'Saved (still published: the map did not change).' : 'Saved as a draft. Click “Validate online” and clear it to publish it.', 'ok');
    await refreshMyDungeons();
    refresh();
    return true;
  } catch (err) {
    if (err instanceof ApiError && err.issues.length > 0) {
      issues = err.issues;
      renderIssues();
      redraw();
    }
    say(err instanceof ApiError ? err.message : String(err), 'error');
    return false;
  } finally {
    btn.disabled = false;
    renderDocStatus();
  }
}

function gameUrl(extra: Record<string, string>): string {
  const q = new URLSearchParams(extra);
  if (params.has('server')) q.set('server', serverUrl);
  return `index.html?${q}`;
}

$('test-btn').addEventListener('click', () => {
  if (hasErrors(issues)) {
    say('Fix the errors before testing.', 'error');
    return;
  }
  try {
    localStorage.setItem(EDITOR_TEST_MAP_KEY, JSON.stringify(normalizeDungeonData(doc.map)));
  } catch {
    say('Could not pass the map to the game (storage full or blocked).', 'error');
    return;
  }
  window.open(gameUrl({ mode: 'offline', testmap: '1', autostart: '1' }), '_blank');
});

$('validate-btn').addEventListener('click', () => {
  void (async () => {
    if (doc.dirty && !(await save())) return;
    if (!doc.id) return;
    if (doc.isValidated) {
      say('Already published. You can play it from the game menu.', 'ok');
      return;
    }
    window.open(gameUrl({ mode: 'online', dungeon: doc.id }), '_blank');
    say('Reach the exit in the game tab to publish it. Then come back here.');
  })();
});
// When coming back from the game tab, refresh the state (was it published?).
window.addEventListener('focus', () => void refreshMyDungeons());

$('export-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(normalizeDungeonData(doc.map), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${doc.map.name.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').toLowerCase() || 'dungeon'}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$('import-btn').addEventListener('click', () => $('import-file').click());
$<HTMLInputElement>('import-file').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!confirmDiscard()) return;
  void file.text().then((text) => {
    try {
      const map = normalizeDungeonData(validateDungeonData(JSON.parse(text)));
      if (map.width > MAX_SIZE || map.height > MAX_SIZE) throw new MapValidationError(`the editor supports up to ${MAX_SIZE}×${MAX_SIZE}`);
      doc = { map, id: null, revision: 0, isValidated: false, dirty: true };
      undoStack.length = 0;
      redoStack.length = 0;
      selected = null;
      saveDraft();
      say('Map imported as a new dungeon.', 'ok');
      refresh();
    } catch (err) {
      say(`Could not import: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  });
});
$('delete-btn').addEventListener('click', () => {
  if (!doc.id) return;
  if (!window.confirm(`Delete “${doc.map.name}” from the server? This cannot be undone.`)) return;
  const id = doc.id;
  void api
    .remove(id)
    .then(async () => {
      doc = { ...doc, id: null, revision: 0, isValidated: false, dirty: true };
      saveDraft();
      say('Deleted from the server. The map stays open here in case you want to save it again.', 'ok');
      await refreshMyDungeons();
      refresh();
    })
    .catch((err: unknown) => say(err instanceof ApiError ? err.message : String(err), 'error'));
});

// --- Startup ------------------------------------------------------------------------
// The editor works against the server: going back returns to the game in online mode.
$<HTMLAnchorElement>('back-link').href = gameUrl({ mode: 'online' });
mountAccountWidget($('account-box'), () => api);
window.addEventListener('dungeon:session', () => void refreshMyDungeons());
renderTools();
refresh();
void api.checkSession().then(() => refreshMyDungeons());
