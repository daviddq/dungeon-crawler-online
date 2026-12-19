// Editor inspector: properties of the selected object (doors, levers,
// plates, chests, items and enemies). Every change goes through `edit`, which saves
// the undo step and redraws.
import {
  defaultWallSlide,
  ENEMIES,
  ENEMY_TYPES,
  ITEM_LABELS,
  KEY_COLOR_DEFS,
  KEY_COLORS,
  MAX_GOLD,
  MAX_TIMER_S,
  parseCondition,
  type Direction,
  type DoorKind,
  type DungeonMapData,
  type KeyColor,
  type PlateFilter,
} from '@dungeon/shared';
import { ENEMY_ICONS, startsOpen } from './draw';
import type { Selection } from './model';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface InspectorHooks {
  /** Applies a change to the map (with undo). */
  edit(mutate: (m: DungeonMapData) => void): void;
  select(sel: Selection | null): void;
  /** Switches to the Link tool with this door chosen. */
  startLinking(doorId: string): void;
  /** Leaves the Link tool (if it was active). */
  stopLinking(): void;
  /** Is the Link tool active? */
  linking: boolean;
}

type Door = NonNullable<DungeonMapData['doors']>[number];
const DOOR_NAMES: Record<DoorKind, string> = { DOOR: 'Door', PORTCULLIS: 'Portcullis', WALL: 'Moving wall' };
const doorIcon = (kind: DoorKind | undefined) => (kind === 'PORTCULLIS' ? '⛓️' : kind === 'WALL' ? '🧱' : '🚪');

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
};

function row(label: string, ...children: HTMLElement[]): HTMLElement {
  const r = h('div', 'mb-2');
  r.append(h('div', 'mb-0.5 text-[10px] uppercase tracking-widest text-amber-200/70', label));
  const box = h('div', 'flex flex-wrap items-center gap-1');
  box.append(...children);
  r.append(box);
  return r;
}

/** Group of mutually exclusive buttons. */
function choice<T extends string>(options: { value: T; label: string; title?: string; color?: string }[], current: T, onPick: (v: T) => void): HTMLElement[] {
  return options.map((o) => {
    const b = h('button', 'ed-btn px-2 py-1 font-normal', o.label);
    if (o.title) b.title = o.title;
    if (o.value === current) b.classList.add('border-amber-400', 'bg-amber-900/50');
    if (o.color) b.style.color = o.color;
    b.addEventListener('click', () => {
      if (o.value !== current) onPick(o.value);
    });
    return b;
  });
}

function numberInput(value: number, min: number, max: number, onChange: (v: number) => void, width = 'w-20'): HTMLInputElement {
  const i = h('input', `${width} rounded-sm border border-amber-900/60 bg-black/60 px-2 py-1 text-sm text-stone-100`);
  i.type = 'number';
  i.min = String(min);
  i.max = String(max);
  i.value = String(value);
  i.addEventListener('change', () => {
    const v = Math.round(Number(i.value));
    if (!Number.isFinite(v)) return;
    onChange(Math.max(min, Math.min(max, v)));
  });
  return i;
}

function checkbox(label: string, checked: boolean, onChange: (v: boolean) => void): HTMLElement {
  const l = h('label', 'flex cursor-pointer items-center gap-2 text-sm');
  const c = h('input');
  c.type = 'checkbox';
  c.checked = checked;
  c.className = 'accent-amber-500';
  c.addEventListener('change', () => onChange(c.checked));
  l.append(c, document.createTextNode(label));
  return l;
}

function note(text: string): HTMLElement {
  return h('p', 'mb-2 text-[11px] leading-snug text-stone-400', text);
}

const keyOptions = () =>
  KEY_COLORS.map((c) => ({ value: c, label: `🗝️ ${capitalize(KEY_COLOR_DEFS[c].name)}`, color: KEY_COLOR_DEFS[c].color, title: `${capitalize(KEY_COLOR_DEFS[c].name)} key (${KEY_COLOR_DEFS[c].gem})` }));
const keyOptionsWithNone = (): { value: KeyColor | 'NONE'; label: string; color?: string; title?: string }[] => [{ value: 'NONE', label: 'None' }, ...keyOptions()];

export function renderInspector(root: HTMLElement, m: DungeonMapData, sel: Selection | null, hooks: InspectorHooks): void {
  root.innerHTML = '';
  if (!sel) {
    root.append(note('Select an object [V] or place one to view and change its properties: door logic, locks, timers, chest contents...'));
    return;
  }
  const title = (icon: string, text: string, id: string) => {
    const t = h('div', 'mb-2 flex items-baseline justify-between');
    t.append(h('span', 'text-sm font-bold text-amber-200', `${icon} ${text}`), h('span', 'text-[10px] text-stone-500', id));
    root.append(t);
  };
  const find = <T extends { id: string }>(list: T[] | undefined) => (list ?? []).find((o) => o.id === sel.id);

  switch (sel.kind) {
    case 'door': {
      const d = find(m.doors);
      if (!d) return;
      const isWall = d.kind === 'WALL';
      const mode: 'MANUAL' | 'LINKED' | 'KEY' = isWall ? 'LINKED' : d.key ? 'KEY' : d.lockedBy?.length || hooks.linking ? 'LINKED' : 'MANUAL';
      title(doorIcon(d.kind), DOOR_NAMES[d.kind ?? 'DOOR'], d.id);
      const mutDoor = (f: (door: Door) => void) =>
        hooks.edit((map) => {
          const door = (map.doors ?? []).find((x) => x.id === d.id);
          if (door) f(door);
        });
      root.append(
        row(
          'Type',
          ...choice<DoorKind>(
            [
              { value: 'DOOR', label: '🚪 Door' },
              { value: 'PORTCULLIS', label: '⛓️ Portcullis' },
              { value: 'WALL', label: '🧱 Wall', title: 'Moving wall: looks like a wall and is only moved by plates and levers' },
            ],
            d.kind ?? 'DOOR',
            (v) =>
              mutDoor((x) => {
                x.kind = v;
                if (v === 'WALL') {
                  delete x.key;
                  delete x.isOpen;
                  x.slide ??= defaultWallSlide(m, x.x, x.y);
                } else {
                  delete x.slide;
                }
              }),
          ),
        ),
      );
      if (isWall) {
        root.append(
          row(
            'Slides back toward',
            ...choice<Direction>(
              [
                { value: 'N', label: '↑ N' },
                { value: 'E', label: '→ E' },
                { value: 'S', label: '↓ S' },
                { value: 'W', label: '← W' },
              ],
              d.slide ?? defaultWallSlide(m, d.x, d.y),
              (v) => mutDoor((x) => (x.slide = v)),
            ),
          ),
        );
        root.append(note('Moving wall: in the game it looks like just another wall (on the minimap too). When its conditions are met it slides back in that direction and sinks into the floor; nobody can pass until it finishes.'));
      }
      if (!isWall) root.append(
        row(
          'Opens with',
          ...choice(
            [
              { value: 'MANUAL', label: '✋ Manual', title: 'Opened and closed with F' },
              { value: 'LINKED', label: '🔗 Mechanisms', title: 'Linked levers and plates' },
              { value: 'KEY', label: '🗝️ Key', title: 'Colored lock; the key is consumed' },
            ],
            mode,
            (v) => {
              if (v === 'LINKED') hooks.startLinking(d.id);
              else hooks.stopLinking();
              mutDoor((x) => {
                delete x.isOpen;
                if (v !== 'KEY') delete x.key;
                if (v === 'KEY') {
                  x.key = 'RED';
                  delete x.lockedBy;
                  delete x.logic;
                }
                if (v === 'MANUAL') {
                  delete x.lockedBy;
                  delete x.logic;
                }
                if (v === 'LINKED') delete x.key;
              });
            },
          ),
        ),
      );
      if (mode === 'MANUAL') {
        root.append(row('Initial state', checkbox('Starts open', !!d.isOpen, (v) => mutDoor((x) => (v ? (x.isOpen = true) : delete x.isOpen)))));
      }
      if (mode === 'KEY') {
        root.append(row('Lock', ...choice(keyOptions(), d.key as KeyColor, (v) => mutDoor((x) => (x.key = v)))));
        root.append(note('Needs a key of this color (from a chest or the floor). It is consumed on opening; afterwards the door is operated manually.'));
      }
      if (mode === 'LINKED') {
        const conds = d.lockedBy ?? [];
        root.append(
          row(
            'Condition',
            ...choice(
              [
                { value: 'ALL', label: 'All', title: 'Opens when all conditions are met' },
                { value: 'ANY', label: 'Any', title: 'Opens when at least one is met' },
              ],
              d.logic === 'ANY' ? 'ANY' : 'ALL',
              (v) => mutDoor((x) => (v === 'ANY' ? (x.logic = 'ANY') : delete x.logic)),
            ),
          ),
        );
        const list = h('div', 'mb-2 flex flex-col gap-1');
        for (const c of conds) {
          const { id, negated } = parseCondition(c);
          const isLever = (m.levers ?? []).some((l) => l.id === id);
          const line = h('div', 'flex items-center gap-1 text-sm');
          line.append(h('span', 'min-w-0 flex-1 truncate', `${isLever ? '🕹️' : '🟨'} ${id}`));
          line.append(
            ...choice(
              [
                { value: 'ON', label: isLever ? 'up' : 'pressed', title: 'Must be active' },
                { value: 'OFF', label: isLever ? 'down' : 'free', title: 'Must be inactive' },
              ],
              negated ? 'OFF' : 'ON',
              (v) =>
                mutDoor((x) => {
                  x.lockedBy = (x.lockedBy ?? []).map((k) => (parseCondition(k).id === id ? (v === 'OFF' ? `!${id}` : id) : k));
                }),
            ),
          );
          const del = h('button', 'ed-btn px-1.5 py-1 font-normal text-red-300', '✕');
          del.title = 'Remove condition';
          del.addEventListener('click', () =>
            mutDoor((x) => {
              x.lockedBy = (x.lockedBy ?? []).filter((k) => parseCondition(k).id !== id);
              if (x.lockedBy.length === 0) {
                delete x.lockedBy;
                delete x.logic;
              }
            }),
          );
          line.append(del);
          list.append(line);
        }
        root.append(row(`Conditions (${conds.length})`));
        root.append(list);
        root.append(
          note(
            conds.length === 0
              ? 'No conditions yet. With Link [N], click levers and plates: 1st click = active, 2nd = inactive, 3rd = remove.'
              : `Starts ${startsOpen(d) ? 'OPEN' : 'closed'}. With “free/down” you can make doors that close when a plate is stepped on.`,
          ),
        );
      }
      break;
    }
    case 'lever': {
      const l = find(m.levers);
      if (!l) return;
      title('🕹️', 'Lever', l.id);
      root.append(
        row(
          'Timer (s, 0 = none)',
          numberInput(l.timer ?? 0, 0, MAX_TIMER_S, (v) =>
            hooks.edit((map) => {
              const x = (map.levers ?? []).find((o) => o.id === l.id);
              if (!x) return;
              if (v > 0) x.timer = v;
              else delete x.timer;
            }),
          ),
        ),
      );
      root.append(note('With a timer, it returns to down by itself after that many seconds: run to get through the door!'));
      linkedDoors(root, m, l.id, hooks);
      break;
    }
    case 'plate': {
      const p = find(m.plates);
      if (!p) return;
      title('🟨', 'Pressure plate', p.id);
      const mutPlate = (f: (x: NonNullable<DungeonMapData['plates']>[number]) => void) =>
        hooks.edit((map) => {
          const x = (map.plates ?? []).find((o) => o.id === p.id);
          if (x) f(x);
        });
      root.append(
        row(
          'Mode',
          ...choice(
            [
              { value: 'HOLD', label: 'While pressed', title: 'HOLD: released on leaving' },
              { value: 'LATCH', label: 'Stays down', title: 'LATCH: active forever' },
            ],
            p.mode ?? 'HOLD',
            (v) =>
              mutPlate((x) => {
                x.mode = v;
                if (v === 'LATCH') delete x.timer;
              }),
          ),
        ),
      );
      if ((p.mode ?? 'HOLD') === 'HOLD') {
        root.append(
          row(
            'Stays active after release (s)',
            numberInput(p.timer ?? 0, 0, MAX_TIMER_S, (v) =>
              mutPlate((x) => {
                if (v > 0) x.timer = v;
                else delete x.timer;
              }),
            ),
          ),
        );
      }
      const by = p.by ?? 'ANY';
      root.append(
        row(
          'Pressed by',
          ...choice<PlateFilter>(
            [
              { value: 'ANY', label: 'Anyone', title: 'Players and enemies' },
              { value: 'PLAYERS', label: '👤 Players', title: 'Enemies cross it without pressing it' },
              { value: 'ENEMIES', label: '💀 Enemies', title: 'Only an enemy presses it: lure one onto it' },
            ],
            by,
            (v) =>
              mutPlate((x) => {
                if (v === 'ANY') delete x.by;
                else x.by = v;
              }),
          ),
        ),
      );
      root.append(
        note(
          by === 'PLAYERS'
            ? 'Only players press it: enemies walk over it without activating it.'
            : by === 'ENEMIES'
              ? 'Only an enemy presses it: players have to lure one onto it (or fear it, if it closes a portcullis).'
              : 'Any creature presses it, enemies included.',
        ),
      );
      linkedDoors(root, m, p.id, hooks);
      break;
    }
    case 'chest': {
      const c = find(m.chests);
      if (!c) return;
      title('🧰', 'Chest', c.id);
      const mutChest = (f: (x: NonNullable<DungeonMapData['chests']>[number]) => void) =>
        hooks.edit((map) => {
          const x = (map.chests ?? []).find((o) => o.id === c.id);
          if (x) f(x);
        });
      root.append(row('Gold', numberInput(c.gold ?? 0, 0, MAX_GOLD, (v) => mutChest((x) => (x.gold = v)))));
      root.append(row('Key', ...choice(keyOptionsWithNone(), c.key ?? 'NONE', (v) => mutChest((x) => (v === 'NONE' ? delete x.key : (x.key = v))))));
      root.append(row('Extra', checkbox('Potion (heals whoever opens it)', !!c.potion, (v) => mutChest((x) => (v ? (x.potion = true) : delete x.potion)))));
      root.append(note('Blocks its tile and opens with F from any side. Click it with the Chest tool to rotate it.'));
      break;
    }
    case 'item': {
      const it = find(m.items);
      if (!it) return;
      title(it.type === 'GOLD' ? '💰' : it.type === 'POTION' ? '🧪' : '🗝️', ITEM_LABELS[it.type], it.id);
      const mutItem = (f: (x: NonNullable<DungeonMapData['items']>[number]) => void) =>
        hooks.edit((map) => {
          const x = (map.items ?? []).find((o) => o.id === it.id);
          if (x) f(x);
        });
      root.append(
        row(
          'Type',
          ...choice(
            [
              { value: 'GOLD', label: '💰 Gold' },
              { value: 'POTION', label: '🧪 Potion' },
              { value: 'KEY', label: '🗝️ Key' },
            ],
            it.type,
            (v) =>
              mutItem((x) => {
                x.type = v;
                if (v !== 'GOLD') delete x.amount;
                else x.amount ??= 25;
                if (v !== 'KEY') delete x.key;
                else x.key ??= 'RED';
              }),
          ),
        ),
      );
      if (it.type === 'GOLD') root.append(row('Amount', numberInput(it.amount ?? 25, 1, MAX_GOLD, (v) => mutItem((x) => (x.amount = v)))));
      if (it.type === 'KEY') root.append(row('Color', ...choice(keyOptions(), it.key ?? 'RED', (v) => mutItem((x) => (x.key = v)))));
      root.append(note(it.type === 'POTION' ? 'Heals 40 HP when stepped on. If your health is full, it stays on the floor.' : 'Picked up when stepped on. Loot is shared by the whole party.'));
      break;
    }
    case 'enemy': {
      const e = find(m.enemies);
      if (!e) return;
      const def = ENEMIES[e.type];
      title(ENEMY_ICONS[e.type], def.name, e.id);
      root.append(
        row(
          'Type',
          ...choice(
            ENEMY_TYPES.map((t) => ({ value: t, label: `${ENEMY_ICONS[t]} ${ENEMIES[t].name}`, title: ENEMIES[t].description })),
            e.type,
            (v) =>
              hooks.edit((map) => {
                const x = (map.enemies ?? []).find((o) => o.id === e.id);
                if (x) x.type = v;
              }),
          ),
        ),
      );
      root.append(note(`${def.description} ${def.maxHp} HP · hit ${def.attackPower} · warning ${(def.windupMs / 1000).toFixed(2)} s · ${def.gold} gold.`));
      break;
    }
  }
}

/** List of doors that depend on a trigger, with a button to select them. */
function linkedDoors(root: HTMLElement, m: DungeonMapData, triggerId: string, hooks: InspectorHooks): void {
  const doors = (m.doors ?? []).filter((d) => (d.lockedBy ?? []).some((c) => parseCondition(c).id === triggerId));
  if (doors.length === 0) {
    root.append(note('It controls no door. Use Link [N]: choose the door, then this trigger.'));
    return;
  }
  const box = h('div', 'flex flex-wrap gap-1');
  for (const d of doors) {
    const neg = (d.lockedBy ?? []).includes(`!${triggerId}`);
    const b = h('button', 'ed-btn px-2 py-1 font-normal', `${doorIcon(d.kind)} ${d.id}${neg ? ' (inactive)' : ''}`);
    b.addEventListener('click', () => hooks.select({ kind: 'door', id: d.id }));
    box.append(b);
  }
  root.append(row('Controls'), box);
}
