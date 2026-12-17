// HUD estilo RPG clásico (DOM + Tailwind).
import {
  CLASSES,
  GLOBAL_COOLDOWN_MS,
  KEY_COLOR_DEFS,
  KEY_COLORS,
  SKILLS,
  skillCooldownFor,
  type CharacterClass,
  type DungeonMap,
  type Entity,
  type GameSnapshot,
  type LogTone,
  type PlayerCommand,
  type SkillId,
} from '@dungeon/shared';
import type { GameMode } from '../net/connection';
import { ACTION_COMMANDS, KEY_SCHEMES, keyLabel, type KeyScheme, type MoveAction } from '../game/controls';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const CLASS_ICON: Record<CharacterClass, string> = { WARRIOR: '⚔️', MAGE: '🔮', RANGER: '🏹', CLERIC: '✝️' };
const CLASS_BG: Record<CharacterClass, string> = {
  WARRIOR: 'from-red-900 to-red-950',
  MAGE: 'from-indigo-800 to-indigo-950',
  RANGER: 'from-emerald-800 to-emerald-950',
  CLERIC: 'from-yellow-700 to-yellow-950',
};
const TONE_CLASS: Record<LogTone | 'chat', string> = {
  info: 'text-stone-300',
  combat: 'text-orange-200',
  warn: 'text-red-300',
  success: 'text-emerald-300',
  system: 'text-sky-300/90 italic',
  chat: 'text-amber-100',
};

export interface PartyMember {
  id: string;
  name: string;
  characterClass: CharacterClass;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Bajo una bendición. */
  warded: boolean;
  /** Sin conexión: el servidor lo guarda un rato por si vuelve. */
  away: boolean;
  isMe: boolean;
  simulated: boolean;
}

export interface HudFrame {
  me: Entity;
  snapshot: GameSnapshot;
  map: DungeonMap;
  now: number;
  party: PartyMember[];
  hint: string;
  target: Entity | null;
}

export interface HudCallbacks {
  onCommand(cmd: PlayerCommand): void;
  onChat(text: string): void;
  onToggleKeyScheme(): void;
}

export class Hud {
  private readonly log = $('log');
  private readonly chatInput = $<HTMLInputElement>('chat-input');
  private readonly partyEl = $('party');
  private readonly skillsEl = $('skills');
  private readonly puzzleEl = $('puzzle');
  private readonly gcdBar = $('gcd-bar').firstElementChild as HTMLElement;
  private partyRows = new Map<string, { root: HTMLElement; hp: HTMLElement; hpText: HTMLElement; status: HTMLElement }>();
  private readonly wardGlow = $('ward-glow');
  private skillButtons = new Map<SkillId, { root: HTMLElement; cd: HTMLElement; text: HTMLElement }>();
  private lastPuzzleHtml = '';

  constructor(private readonly cb: HudCallbacks, signal: AbortSignal) {
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const text = this.chatInput.value.trim();
        if (text) this.cb.onChat(text);
        this.chatInput.value = '';
        this.chatInput.blur();
      } else if (e.key === 'Escape') {
        this.chatInput.blur();
      }
    }, { signal });
  }

  show(mode: GameMode, dungeonName: string, cls: CharacterClass, scheme: KeyScheme): void {
    this.setKeyScheme(scheme);
    $('hud').classList.remove('hidden');
    $('dungeon-name').textContent = dungeonName;
    const badge = $('mode-badge');
    badge.textContent = mode === 'online' ? 'online' : 'offline';
    badge.className = `rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
      mode === 'online' ? 'bg-emerald-900/80 text-emerald-200' : 'bg-stone-700/80 text-stone-200'
    }`;
    this.buildSkills(cls);
  }

  /** Grupo privado: muestra el código; un clic copia el enlace de invitación. null lo oculta. */
  setParty(code: string | null, inviteUrl: string): void {
    const badge = $('party-badge') as HTMLButtonElement;
    badge.classList.toggle('hidden', code === null);
    if (code === null) return;
    const label = `👥 Grupo ${code} · copiar enlace`;
    badge.textContent = label;
    badge.onclick = () => {
      navigator.clipboard
        .writeText(inviteUrl)
        .then(() => {
          badge.textContent = '✔ Enlace copiado';
          setTimeout(() => (badge.textContent = label), 1500);
        })
        .catch(() => this.addLog(`Enlace de invitación: ${inviteUrl}`, 'system'));
    };
  }

  focusChat(): void {
    this.chatInput.focus();
  }

  isTyping(): boolean {
    return document.activeElement === this.chatInput;
  }

  addLog(text: string, tone: LogTone | 'chat' = 'info'): void {
    const line = document.createElement('div');
    line.className = TONE_CLASS[tone];
    line.textContent = text;
    this.log.appendChild(line);
    while (this.log.childElementCount > 120) this.log.firstElementChild?.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }

  // -------------------------------------------------------------- controles
  /** (Re)construye la cruceta mostrando la tecla de cada botón según el esquema. */
  setKeyScheme(scheme: KeyScheme): void {
    const dpad = $('dpad');
    dpad.innerHTML = '';
    const buttons: [string, string, MoveAction][] = [
      ['↶', 'Girar izquierda', 'TURN_LEFT'],
      ['▲', 'Avanzar', 'FORWARD'],
      ['↷', 'Girar derecha', 'TURN_RIGHT'],
      ['◀', 'Paso lateral izquierda', 'STRAFE_LEFT'],
      ['▼', 'Retroceder', 'BACKWARD'],
      ['▶', 'Paso lateral derecha', 'STRAFE_RIGHT'],
    ];
    for (const [icon, title, action] of buttons) {
      const key = keyLabel(scheme, action);
      const b = document.createElement('button');
      b.className = 'hud-btn relative';
      b.title = `${title} (${key})`;
      b.innerHTML = `<span>${icon}</span><span class="absolute right-0.5 top-0 text-[10px] font-bold leading-tight text-amber-400">${key}</span>`;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.cb.onCommand(ACTION_COMMANDS[action]);
      });
      dpad.appendChild(b);
    }
    const interact = document.createElement('button');
    interact.className = 'hud-btn col-span-3 w-auto text-xs tracking-widest';
    interact.textContent = '✋ INTERACTUAR (F)';
    interact.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.cb.onCommand({ type: 'INTERACT' });
    });
    dpad.appendChild(interact);
    const toggle = document.createElement('button');
    toggle.className =
      'col-span-3 rounded-sm px-1 py-0.5 text-[10px] uppercase tracking-wider text-stone-400 hover:text-amber-300';
    toggle.title = 'Cambiar qué teclas giran y cuáles dan paso lateral';
    toggle.textContent = `⚙ ${KEY_SCHEMES[scheme].label} · ${KEY_SCHEMES[scheme].description}`;
    toggle.addEventListener('click', (e) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).blur();
      this.cb.onToggleKeyScheme();
    });
    dpad.appendChild(toggle);
  }

  private buildSkills(cls: CharacterClass): void {
    this.skillsEl.innerHTML = '';
    this.skillButtons.clear();
    CLASSES[cls].skills.forEach((id, i) => {
      const def = SKILLS[id];
      const hotkey = String(i + 1);
      const root = document.createElement('button');
      root.className = 'skill';
      root.title = `${def.name} [${hotkey}] — ${def.description}`;
      root.innerHTML = `
        <span class="text-2xl leading-none drop-shadow">${def.icon}</span>
        <img class="absolute inset-0 h-full w-full object-cover" src="${import.meta.env.BASE_URL}skills/${id.toLowerCase()}.webp" alt="" draggable="false" />
        <span class="skill-name">${def.name}</span>
        <span class="skill-key">${hotkey}</span>
        <div class="skill-cd"></div>
        <span class="cd-text pointer-events-none absolute inset-0 flex items-center justify-center text-lg font-bold text-white drop-shadow"></span>`;
      // Sin la ilustración queda a la vista el emoji que hay debajo.
      const art = root.querySelector('img') as HTMLImageElement;
      art.addEventListener('error', () => art.remove());
      root.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.cb.onCommand({ type: 'SKILL', skill: id });
      });
      this.skillsEl.appendChild(root);
      this.skillButtons.set(id, {
        root,
        cd: root.querySelector('.skill-cd') as HTMLElement,
        text: root.querySelector('.cd-text') as HTMLElement,
      });
    });
  }

  denySkill(id: SkillId): void {
    const b = this.skillButtons.get(id)?.root;
    if (!b) return;
    b.classList.remove('skill-denied');
    void b.offsetWidth;
    b.classList.add('skill-denied');
  }

  // -------------------------------------------------------------- efectos
  flashDamage(blocked: boolean): void {
    const v = $('vignette');
    v.classList.toggle('block-flash', blocked);
    v.style.transitionDuration = '0ms';
    v.style.opacity = '1';
    requestAnimationFrame(() => {
      v.style.transitionDuration = '450ms';
      v.style.opacity = '0';
    });
  }

  swing(): void {
    const s = $('slash');
    s.classList.remove('swing');
    void s.offsetWidth;
    s.classList.add('swing');
  }

  portraitHit(id: string): void {
    const row = this.partyRows.get(id)?.root;
    if (!row) return;
    row.classList.remove('portrait-hit');
    void row.offsetWidth;
    row.classList.add('portrait-hit');
  }

  /** Resalta el panel de mecanismos al ganar botín. */
  flashLoot(): void {
    this.puzzleEl.classList.remove('loot-flash');
    void this.puzzleEl.offsetWidth;
    this.puzzleEl.classList.add('loot-flash');
  }

  showVictory(subtitle: string): void {
    $('victory-sub').textContent = subtitle;
    const v = $('victory');
    v.classList.remove('hidden');
    window.setTimeout(() => v.classList.add('hidden'), 6000);
  }

  // -------------------------------------------------------------- por frame
  update(f: HudFrame): void {
    this.updateParty(f.party);
    this.updateSkills(f.me, f.now);
    this.updatePuzzle(f);
    this.updateTarget(f.target);
    $('hint').textContent = f.hint;
    $('compass').textContent = { N: 'Norte', E: 'Este', S: 'Sur', W: 'Oeste' }[f.me.facing];
    $('coords').textContent = `x ${f.me.x} · y ${f.me.y}`;

    const death = $('death-overlay');
    if (!f.me.alive) {
      death.classList.remove('hidden');
      death.classList.add('flex');
      const left = Math.max(0, ((f.me.respawnAt ?? f.now) - f.now) / 1000);
      $('respawn-timer').textContent = `Reapareciendo en ${left.toFixed(1)} s…`;
    } else {
      death.classList.add('hidden');
      death.classList.remove('flex');
    }
  }

  private updateParty(members: PartyMember[]): void {
    const ids = new Set(members.map((m) => m.id));
    for (const [id, row] of this.partyRows) {
      if (!ids.has(id)) {
        row.root.remove();
        this.partyRows.delete(id);
      }
    }
    for (const m of members) {
      let row = this.partyRows.get(m.id);
      if (!row) {
        const root = document.createElement('div');
        root.className = `panel flex items-center gap-2 p-1.5 ${m.isMe ? 'ring-1 ring-amber-500/70' : ''}`;
        root.innerHTML = `
          <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-amber-800/80 bg-gradient-to-b ${CLASS_BG[m.characterClass]} text-2xl shadow-inner">${CLASS_ICON[m.characterClass]}</div>
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline justify-between gap-1">
              <span class="truncate text-sm font-bold ${m.isMe ? 'text-amber-200' : 'text-stone-200'}"></span>
              <span class="status text-[10px] text-stone-400"></span>
            </div>
            <div class="mt-1 h-2.5 overflow-hidden rounded-sm border border-black/60 bg-black/70">
              <div class="hp h-full bg-gradient-to-r from-red-800 to-red-500 transition-[width] duration-200"></div>
            </div>
            <div class="hp-text mt-0.5 text-[10px] text-stone-400"></div>
          </div>`;
        (root.querySelector('span') as HTMLElement).textContent = m.name;
        this.partyEl.appendChild(root);
        row = {
          root,
          hp: root.querySelector('.hp') as HTMLElement,
          hpText: root.querySelector('.hp-text') as HTMLElement,
          status: root.querySelector('.status') as HTMLElement,
        };
        this.partyRows.set(m.id, row);
      }
      row.hp.style.width = `${(Math.max(0, m.hp) / m.maxHp) * 100}%`;
      row.hpText.textContent = `${Math.ceil(m.hp)} / ${m.maxHp} PV · ${CLASSES[m.characterClass].label}`;
      row.status.textContent = m.away ? '📡 sin conexión' : !m.alive ? '💀 caído' : m.warded ? '🕊️ bendecido' : m.simulated ? 'simulado' : m.isMe ? 'tú' : '';
      row.root.style.opacity = m.alive && !m.away ? '1' : '0.55';
    }
  }

  private updateSkills(me: Entity, now: number): void {
    const gcdLeft = Math.max(0, me.cooldownUntil - now);
    this.gcdBar.style.width = `${(gcdLeft / GLOBAL_COOLDOWN_MS) * 100}%`;
    const warded = me.alive && now < me.wardUntil;
    this.wardGlow.style.opacity = warded ? '1' : '0';
    for (const [id, b] of this.skillButtons) {
      const def = SKILLS[id];
      const own = Math.max(0, (me.skillCooldowns[id] ?? 0) - now);
      const ownTotal = skillCooldownFor(me, id);
      const gcd = def.triggersGcd ? gcdLeft : 0;
      // Mostramos el enfriamiento que más tarde en acabar.
      const [left, total] = own >= gcd ? [own, ownTotal] : [gcd, GLOBAL_COOLDOWN_MS];
      const frac = left > 0 && me.alive ? left / total : me.alive ? 0 : 1;
      b.cd.style.setProperty('--cd', `${frac * 360}deg`);
      b.text.textContent = left > 400 && me.alive ? (left / 1000).toFixed(left > 10000 ? 0 : 1) : '';
      b.root.style.borderColor = def.kind === 'WARD' && warded ? '#ffe08a' : '';
    }
  }

  private updatePuzzle(f: HudFrame): void {
    const { snapshot, map } = f;
    const pressed = map.plateIds.filter((id) => snapshot.triggers[id]).length;
    const lines: string[] = [];
    lines.push(`<div class="mb-2 text-xs uppercase tracking-widest text-amber-200/80">Mecanismos</div>`);
    const bar = (n: number, total: number) =>
      `<div class="mt-1 flex gap-1">${Array.from({ length: total }, (_, i) =>
        `<div class="h-1.5 flex-1 rounded-sm ${i < n ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]' : 'bg-stone-700'}"></div>`).join('')}</div>`;
    lines.push(`<div>🔘 Placas activadas: <b class="${pressed === map.plateIds.length ? 'text-emerald-300' : 'text-amber-200'}">${pressed}/${map.plateIds.length}</b>${bar(pressed, map.plateIds.length)}</div>`);
    // Con pocos mecanismos, uno por línea; con muchos (mapas del editor), un resumen.
    if (map.leverIds.length <= 2) {
      for (const id of map.leverIds) {
        lines.push(`<div class="mt-2">🕹️ Palanca: <b class="${snapshot.triggers[id] ? 'text-emerald-300' : 'text-stone-400'}">${snapshot.triggers[id] ? 'arriba' : 'abajo'}</b></div>`);
      }
    } else {
      const up = map.leverIds.filter((id) => snapshot.triggers[id]).length;
      lines.push(`<div class="mt-2">🕹️ Palancas arriba: <b class="text-amber-200">${up}/${map.leverIds.length}</b></div>`);
    }
    // Los muros móviles no se cuentan: son secretos.
    const doors = [...map.doors.values()].filter((d) => d.kind !== 'WALL');
    if (doors.length <= 2) {
      for (const door of doors) {
        const open = snapshot.doors[door.id] ?? door.isOpen;
        const label = door.kind === 'PORTCULLIS' ? '⛓️ Reja' : '🚪 Puerta';
        lines.push(`<div class="mt-1">${label}: <b class="${open ? 'text-emerald-300' : 'text-red-300'}">${open ? 'abierta' : 'cerrada'}</b></div>`);
      }
    } else {
      const open = doors.filter((d) => snapshot.doors[d.id] ?? d.isOpen).length;
      lines.push(`<div class="mt-1">🚪 Puertas abiertas: <b class="${open === doors.length ? 'text-emerald-300' : 'text-amber-200'}">${open}/${doors.length}</b></div>`);
    }
    // Cuentas atrás de palancas y placas temporizadas.
    for (const [id, until] of Object.entries(snapshot.timers)) {
      const left = Math.max(0, Math.ceil((until - f.now) / 1000));
      const what = map.leverIds.includes(id) ? 'Palanca' : 'Placa';
      lines.push(`<div class="mt-1 text-amber-300">⏳ ${what}: <b>${left} s</b></div>`);
    }
    const enemies = snapshot.entities.filter((e) => e.kind === 'ENEMY');
    const alive = enemies.filter((e) => e.alive).length;
    lines.push(`<div class="mt-2">💀 Enemigos: <b>${alive}/${enemies.length}</b> en pie</div>`);
    // Botín común del grupo.
    const keys = KEY_COLORS.filter((c) => (snapshot.loot.keys[c] ?? 0) > 0)
      .map((c) => `<span class="inline-flex items-center gap-0.5 rounded-sm border border-black/50 bg-black/40 px-1 text-xs" title="Llave ${KEY_COLOR_DEFS[c].name}"><span style="color:${KEY_COLOR_DEFS[c].color}">🗝</span>${snapshot.loot.keys[c]}</span>`)
      .join(' ');
    lines.push(`<div class="mt-2 flex flex-wrap items-center gap-1">💰 <b class="text-amber-200">${snapshot.loot.gold}</b> de oro ${keys}</div>`);
    const cleared = snapshot.clearedBy.includes(f.me.id);
    lines.push(
      `<div class="mt-2 border-t border-amber-900/50 pt-2 text-xs ${cleared ? 'text-emerald-300' : 'text-stone-400'}">${
        cleared ? '🏁 ¡Mazmorra superada!' : '🏁 Objetivo: alcanza la runa de salida'
      }</div>`,
    );
    const html = lines.join('');
    if (html !== this.lastPuzzleHtml) {
      this.puzzleEl.innerHTML = html;
      this.lastPuzzleHtml = html;
    }
  }

  private updateTarget(target: Entity | null): void {
    const frame = $('target-frame');
    if (!target || !target.alive) {
      frame.classList.add('hidden');
      return;
    }
    frame.classList.remove('hidden');
    $('target-name').textContent = target.name;
    $('target-hp-text').textContent = `${target.hp}/${target.maxHp}`;
    $('target-hp').style.width = `${(target.hp / target.maxHp) * 100}%`;
    $('target-windup').classList.toggle('hidden', target.ai?.state !== 'WINDUP');
  }
}
