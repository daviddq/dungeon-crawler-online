// Inspector del editor: propiedades del objeto seleccionado (puertas, palancas,
// placas, cofres, objetos y enemigos). Cada cambio pasa por `edit`, que guarda
// el paso de deshacer y vuelve a dibujar.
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

export interface InspectorHooks {
  /** Aplica un cambio al mapa (con deshacer). */
  edit(mutate: (m: DungeonMapData) => void): void;
  select(sel: Selection | null): void;
  /** Pasa a la herramienta Enlazar con esta puerta elegida. */
  startLinking(doorId: string): void;
  /** Sale de la herramienta Enlazar (si estaba activa). */
  stopLinking(): void;
  /** ¿Está activa la herramienta Enlazar? */
  linking: boolean;
}

type Door = NonNullable<DungeonMapData['doors']>[number];
const DOOR_NAMES: Record<DoorKind, string> = { DOOR: 'Puerta', PORTCULLIS: 'Reja', WALL: 'Muro móvil' };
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

/** Grupo de botones excluyentes. */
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
  KEY_COLORS.map((c) => ({ value: c, label: `🗝️ ${KEY_COLOR_DEFS[c].name}`, color: KEY_COLOR_DEFS[c].color, title: `Llave ${KEY_COLOR_DEFS[c].name} (${KEY_COLOR_DEFS[c].gem})` }));
const keyOptionsWithNone = (): { value: KeyColor | 'NONE'; label: string; color?: string; title?: string }[] => [{ value: 'NONE', label: 'Ninguna' }, ...keyOptions()];

export function renderInspector(root: HTMLElement, m: DungeonMapData, sel: Selection | null, hooks: InspectorHooks): void {
  root.innerHTML = '';
  if (!sel) {
    root.append(note('Selecciona un objeto [V] o colócalo para ver y cambiar sus propiedades: lógica de puertas, cerraduras, temporizadores, contenido de cofres...'));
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
          'Tipo',
          ...choice<DoorKind>(
            [
              { value: 'DOOR', label: '🚪 Puerta' },
              { value: 'PORTCULLIS', label: '⛓️ Reja' },
              { value: 'WALL', label: '🧱 Muro', title: 'Muro móvil: parece un muro y solo lo mueven placas y palancas' },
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
            'Retrocede hacia',
            ...choice<Direction>(
              [
                { value: 'N', label: '↑ N' },
                { value: 'E', label: '→ E' },
                { value: 'S', label: '↓ S' },
                { value: 'W', label: '← O' },
              ],
              d.slide ?? defaultWallSlide(m, d.x, d.y),
              (v) => mutDoor((x) => (x.slide = v)),
            ),
          ),
        );
        root.append(note('Muro móvil: en el juego parece un muro más (también en el minimapa). Cuando se cumplen sus condiciones retrocede en esa dirección y se hunde en el suelo; nadie puede pasar hasta que termina.'));
      }
      if (!isWall) root.append(
        row(
          'Se abre con',
          ...choice(
            [
              { value: 'MANUAL', label: '✋ A mano', title: 'Se abre y cierra con F' },
              { value: 'LINKED', label: '🔗 Mecanismos', title: 'Palancas y placas enlazadas' },
              { value: 'KEY', label: '🗝️ Llave', title: 'Cerradura de color; la llave se gasta' },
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
        root.append(row('Estado inicial', checkbox('Empieza abierta', !!d.isOpen, (v) => mutDoor((x) => (v ? (x.isOpen = true) : delete x.isOpen)))));
      }
      if (mode === 'KEY') {
        root.append(row('Cerradura', ...choice(keyOptions(), d.key as KeyColor, (v) => mutDoor((x) => (x.key = v)))));
        root.append(note('Hace falta una llave de este color (de un cofre o del suelo). Se gasta al abrir; luego la puerta se maneja a mano.'));
      }
      if (mode === 'LINKED') {
        const conds = d.lockedBy ?? [];
        root.append(
          row(
            'Condición',
            ...choice(
              [
                { value: 'ALL', label: 'Todas', title: 'Se abre cuando se cumplen todas las condiciones' },
                { value: 'ANY', label: 'Cualquiera', title: 'Se abre cuando se cumple al menos una' },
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
                { value: 'ON', label: isLever ? 'arriba' : 'pisada', title: 'Debe estar activo' },
                { value: 'OFF', label: isLever ? 'abajo' : 'libre', title: 'Debe estar inactivo' },
              ],
              negated ? 'OFF' : 'ON',
              (v) =>
                mutDoor((x) => {
                  x.lockedBy = (x.lockedBy ?? []).map((k) => (parseCondition(k).id === id ? (v === 'OFF' ? `!${id}` : id) : k));
                }),
            ),
          );
          const del = h('button', 'ed-btn px-1.5 py-1 font-normal text-red-300', '✕');
          del.title = 'Quitar condición';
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
        root.append(row(`Condiciones (${conds.length})`));
        root.append(list);
        root.append(
          note(
            conds.length === 0
              ? 'Sin condiciones aún. Con Enlazar [N] pulsa palancas y placas: 1.er clic = activa, 2.º = inactiva, 3.º = quitar.'
              : `Empieza ${startsOpen(d) ? 'ABIERTA' : 'cerrada'}. Con «libre/abajo» puedes hacer puertas que se cierran al pisar una placa.`,
          ),
        );
      }
      break;
    }
    case 'lever': {
      const l = find(m.levers);
      if (!l) return;
      title('🕹️', 'Palanca', l.id);
      root.append(
        row(
          'Temporizador (s, 0 = no)',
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
      root.append(note('Con temporizador, vuelve sola abajo al cabo de esos segundos: ¡corre a cruzar la puerta!'));
      linkedDoors(root, m, l.id, hooks);
      break;
    }
    case 'plate': {
      const p = find(m.plates);
      if (!p) return;
      title('🟨', 'Placa de presión', p.id);
      const mutPlate = (f: (x: NonNullable<DungeonMapData['plates']>[number]) => void) =>
        hooks.edit((map) => {
          const x = (map.plates ?? []).find((o) => o.id === p.id);
          if (x) f(x);
        });
      root.append(
        row(
          'Modo',
          ...choice(
            [
              { value: 'HOLD', label: 'Mientras se pisa', title: 'HOLD: se suelta al salir' },
              { value: 'LATCH', label: 'Se queda hundida', title: 'LATCH: activa para siempre' },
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
            'Sigue activa tras soltarla (s)',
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
          'La hunde',
          ...choice<PlateFilter>(
            [
              { value: 'ANY', label: 'Cualquiera', title: 'Jugadores y enemigos' },
              { value: 'PLAYERS', label: '👤 Jugadores', title: 'Los enemigos la cruzan sin hundirla' },
              { value: 'ENEMIES', label: '💀 Enemigos', title: 'Solo la hunde un enemigo: atrae a uno hasta ella' },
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
            ? 'Solo la hunden los jugadores: los enemigos pasan por encima sin activarla.'
            : by === 'ENEMIES'
              ? 'Solo la hunde un enemigo: los jugadores tienen que atraer a uno hasta ella (o temerlo, si cierra una reja).'
              : 'Cualquier criatura la hunde, enemigos incluidos.',
        ),
      );
      linkedDoors(root, m, p.id, hooks);
      break;
    }
    case 'chest': {
      const c = find(m.chests);
      if (!c) return;
      title('🧰', 'Cofre', c.id);
      const mutChest = (f: (x: NonNullable<DungeonMapData['chests']>[number]) => void) =>
        hooks.edit((map) => {
          const x = (map.chests ?? []).find((o) => o.id === c.id);
          if (x) f(x);
        });
      root.append(row('Oro', numberInput(c.gold ?? 0, 0, MAX_GOLD, (v) => mutChest((x) => (x.gold = v)))));
      root.append(row('Llave', ...choice(keyOptionsWithNone(), c.key ?? 'NONE', (v) => mutChest((x) => (v === 'NONE' ? delete x.key : (x.key = v))))));
      root.append(row('Extra', checkbox('Poción (cura a quien lo abre)', !!c.potion, (v) => mutChest((x) => (v ? (x.potion = true) : delete x.potion)))));
      root.append(note('Bloquea su casilla y se abre con F desde cualquier lado. Púlsalo con la herramienta Cofre para girarlo.'));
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
          'Tipo',
          ...choice(
            [
              { value: 'GOLD', label: '💰 Oro' },
              { value: 'POTION', label: '🧪 Poción' },
              { value: 'KEY', label: '🗝️ Llave' },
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
      if (it.type === 'GOLD') root.append(row('Cantidad', numberInput(it.amount ?? 25, 1, MAX_GOLD, (v) => mutItem((x) => (x.amount = v)))));
      if (it.type === 'KEY') root.append(row('Color', ...choice(keyOptions(), it.key ?? 'RED', (v) => mutItem((x) => (x.key = v)))));
      root.append(note(it.type === 'POTION' ? 'Cura 40 PV al pisarla. Si tienes la salud al máximo, se queda en el suelo.' : 'Se recoge al pisarlo. El botín es común para todo el grupo.'));
      break;
    }
    case 'enemy': {
      const e = find(m.enemies);
      if (!e) return;
      const def = ENEMIES[e.type];
      title(ENEMY_ICONS[e.type], def.name, e.id);
      root.append(
        row(
          'Tipo',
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
      root.append(note(`${def.description} ${def.maxHp} PV · golpe ${def.attackPower} · aviso ${(def.windupMs / 1000).toFixed(2)} s · ${def.gold} de oro.`));
      break;
    }
  }
}

/** Lista de puertas que dependen de un disparador, con enlace para seleccionarlas. */
function linkedDoors(root: HTMLElement, m: DungeonMapData, triggerId: string, hooks: InspectorHooks): void {
  const doors = (m.doors ?? []).filter((d) => (d.lockedBy ?? []).some((c) => parseCondition(c).id === triggerId));
  if (doors.length === 0) {
    root.append(note('No controla ninguna puerta. Usa Enlazar [N]: elige la puerta y luego este disparador.'));
    return;
  }
  const box = h('div', 'flex flex-wrap gap-1');
  for (const d of doors) {
    const neg = (d.lockedBy ?? []).includes(`!${triggerId}`);
    const b = h('button', 'ed-btn px-2 py-1 font-normal', `${doorIcon(d.kind)} ${d.id}${neg ? ' (inactiva)' : ''}`);
    b.addEventListener('click', () => hooks.select({ kind: 'door', id: d.id }));
    box.append(b);
  }
  root.append(row('Controla'), box);
}
