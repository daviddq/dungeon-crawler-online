// Orquestador del cliente: une transporte (offline/online), renderer, HUD e input.
import {
  BIOME_LABELS,
  canUseSkill,
  CLASSES,
  ENEMIES,
  getTile,
  isManualDoor,
  KEY_COLOR_DEFS,
  keyName,
  opposite,
  parseDungeon,
  relativeToAbsolute,
  SKILLS,
  step,
  type DungeonMap,
  type DungeonMapData,
  type Entity,
  type GameEvent,
  type GameSnapshot,
  type PlayerCommand,
  type RoomInfo,
  type WorldPlot,
} from '@dungeon/shared';
import type { ConnectionStatus, GameConnection, JoinRequest } from '../net/connection';
import { DungeonRenderer } from '../render/DungeonRenderer';
import { PORTAL_PALETTES } from '../render/portal';
import type { DungeonMaterials } from '../render/textures';
import { Hud, type PartyMember } from '../hud/Hud';
import { Minimap } from '../hud/Minimap';
import { Sfx } from '../audio/Sfx';
import { Input } from './Input';
import { MockParty } from './MockParty';
import { controlsSummary, saveKeyScheme, type KeyScheme } from './controls';

/** Tras superar la mazmorra: tiempo hasta cruzar el portal y duración del fundido. */
const PORTAL_DELAY_MS = 3500;
const PORTAL_FADE_MS = 700;

export class Game {
  private readonly renderer: DungeonRenderer;
  private readonly hud: Hud;
  private readonly minimap: Minimap;
  private readonly input: Input;
  private readonly mockParty: MockParty | null;
  private map: DungeonMap | null = null;
  private snapshot: GameSnapshot | null = null;
  private entityIndex = new Map<string, Entity>();
  private myId: string | null = null;
  private lastPose = '';
  private lastFrame = performance.now();
  private lastMoveDir: PlayerCommand | null = null;
  private wasCleared = false;
  private reconnectNoticeShown = false;
  private room: RoomInfo | null = null;
  private running = false;
  private readonly listeners = new AbortController();
  private readonly sfx = new Sfx();
  /** Última casilla conocida de cada entidad, para las pisadas de los demás. */
  private lastCells = new Map<string, string>();
  /** Enemigos que preparan un golpe contra mi casilla: si fallan, lo he esquivado. */
  private readonly threats = new Set<string>();

  constructor(
    canvas: HTMLCanvasElement,
    private readonly connection: GameConnection,
    private readonly join: JoinRequest,
    private readonly onStatus: (status: ConnectionStatus, detail?: string) => void,
    private keyScheme: KeyScheme,
    materials: DungeonMaterials,
  ) {
    this.renderer = new DungeonRenderer(canvas, materials);
    this.minimap = new Minimap(document.getElementById('minimap') as HTMLCanvasElement);
    this.hud = new Hud({
      onCommand: (cmd) => (cmd.type === 'MOVE' || cmd.type === 'TURN' ? this.input.queue(cmd) : this.sendAction(cmd)),
      onChat: (text) => this.connection.send({ type: 'CHAT', text }),
      onToggleKeyScheme: () => this.setKeyScheme(this.keyScheme === 'TURN_AD' ? 'TURN_QE' : 'TURN_AD'),
    }, this.listeners.signal);
    this.input = new Input(
      {
        isTyping: () => this.hud.isTyping(),
        focusChat: () => this.hud.focusChat(),
        toggleSound: () => this.hud.addLog(this.sfx.toggleMute() ? 'Sonido desactivado (M).' : 'Sonido activado (M).', 'system'),
        sendMovement: (cmd) => this.sendMovement(cmd),
        sendAction: (cmd) => this.sendAction(cmd),
        useSkillSlot: (slot) => {
          const skill = CLASSES[this.join.characterClass].skills[slot];
          if (skill) this.sendAction({ type: 'SKILL', skill });
        },
      },
      canvas,
      keyScheme,
      this.listeners.signal,
    );
    this.mockParty = connection.mode === 'offline' ? new MockParty() : null;
  }

  /** No se pudo entrar: suelta la conexión y el teclado, que vuelve a ser del menú. */
  dispose(): void {
    this.listeners.abort();
    this.connection.dispose();
  }

  start(): void {
    this.connection.connect(this.join, {
      onWelcome: (playerId, mapData, snapshot, room, resumed) => this.onWelcome(playerId, mapData, snapshot, room, resumed),
      onState: (snapshot) => this.onState(snapshot),
      onEvents: (events) => events.forEach((e) => this.onEvent(e)),
      onStatus: (status, detail) => {
        this.onStatus(status, detail);
        if (!this.running) return;
        if (status === 'reconnecting') {
          // Un solo aviso por caída, no uno por intento.
          if (!this.reconnectNoticeShown) this.hud.addLog('Conexión perdida. Reconectando…', 'warn');
          this.reconnectNoticeShown = true;
        } else if (status === 'disconnected') {
          this.hud.addLog('Conexión con el servidor perdida. Recarga la página para volver a entrar.', 'warn');
        }
      },
    });
  }

  private onWelcome(playerId: string, mapData: DungeonMapData, snapshot: GameSnapshot, room: RoomInfo, resumed: boolean): void {
    const reconnecting = this.myId !== null;
    this.reconnectNoticeShown = false;
    if (reconnecting) {
      this.renderer.clearEntities();
      this.lastPose = '';
      // Sin reanudar, somos un jugador nuevo y la sala puede haberse reiniciado.
      if (!resumed) this.wasCleared = false;
    }
    this.myId = playerId;
    this.room = room;
    this.map = parseDungeon(mapData);
    this.renderer.setLocalPlayer(playerId);
    this.renderer.buildMap(this.map, room.plot?.biome ?? null);
    this.minimap.setMap(this.map);
    this.sfx.setMap(this.map);
    this.lastCells.clear();
    this.threats.clear();
    this.hud.show(this.connection.mode, this.map.name, this.join.characterClass, this.keyScheme);
    this.hud.setParty(room.party ?? null, room.party ? inviteUrl(room) : '');
    if (reconnecting) {
      this.hud.addLog(resumed ? 'Reconectado: sigues donde estabas.' : 'Reconectado al servidor como un personaje nuevo.', 'success');
    } else {
      const isTestCrypt = room.dungeonId === null && mapData.name === 'Cripta de Pruebas';
      this.hud.addLog(`Bienvenido a ${this.map.name}. ${isTestCrypt ? 'Busca la palanca para abrir la puerta.' : 'Encuentra la salida.'}`, 'system');
      if (room.validationRun) {
        this.hud.addLog('Modo validación: llega a la salida para publicar tu mazmorra.', 'warn');
      }
      if (room.party) {
        this.hud.addLog(`Grupo privado ${room.party}: solo entra quien tenga el código. Pulsa el código (bajo el minimapa) para copiar el enlace de invitación.`, 'system');
      }
      this.hud.addLog(`${controlsSummary(this.keyScheme)} · F interactuar · 1-4 habilidades · M sonido.`, 'system');
    }
    this.onState(snapshot);
    const me = this.entityIndex.get(playerId);
    if (me) this.renderer.setPlayerPose(me.x, me.y, me.facing, performance.now(), true);
    if (!this.running) {
      this.running = true;
      requestAnimationFrame((t) => this.frame(t));
    }
  }

  private onState(snapshot: GameSnapshot): void {
    this.snapshot = snapshot;
    this.entityIndex = new Map(snapshot.entities.map((e) => [e.id, e]));
    if (this.map) {
      const used = new Set(snapshot.used);
      for (const [id, open] of Object.entries(snapshot.doors)) {
        const d = this.map.doors.get(id);
        if (d) {
          d.isOpen = open;
          if (d.key) d.unlocked = used.has(id);
        }
      }
    }
    const now = performance.now();
    this.renderer.syncSnapshot(snapshot, now);
    const me = this.me();
    if (me) this.sfx.setListener(me.x, me.y, me.facing);
    this.stepSounds(snapshot);
    if (me) {
      const pose = `${me.x},${me.y},${me.facing},${me.alive}`;
      if (pose !== this.lastPose) {
        const teleported = this.lastPose !== '' && !me.alive;
        this.renderer.setPlayerPose(me.x, me.y, me.facing, now, teleported);
        this.minimap.reveal(me);
        this.lastPose = pose;
      }
      if (snapshot.clearedBy.includes(me.id) && !this.wasCleared) {
        this.wasCleared = true;
        const gold = snapshot.loot.gold > 0 ? ` Botín del grupo: ${snapshot.loot.gold} de oro.` : '';
        const plot = this.room?.plot ?? null;
        this.hud.showVictory(
          (this.room?.validationRun
            ? 'Tu mazmorra queda validada y publicada.'
            : this.room?.dungeonId
              ? 'Has superado una mazmorra de la comunidad.'
              : 'Has superado la cripta de pruebas.') +
            gold +
            (plot ? ` El portal te lleva de vuelta a ${BIOME_LABELS[plot.biome]} (${plot.x}, ${plot.y})…` : ''),
        );
        if (plot) this.crossPortal(plot);
      }
    }
  }

  /** Pisadas: las propias sin posición; las de los demás, por cercanía. */
  private stepSounds(snapshot: GameSnapshot): void {
    const seen = new Set<string>();
    for (const e of snapshot.entities) {
      seen.add(e.id);
      const cell = `${e.x},${e.y}`;
      const prev = this.lastCells.get(e.id);
      this.lastCells.set(e.id, cell);
      if (prev === undefined || prev === cell || !e.alive) continue;
      // Más de una casilla de golpe es un teletransporte (reaparición), no un paso.
      const [px, py] = prev.split(',').map(Number) as [number, number];
      if (Math.abs(px - e.x) + Math.abs(py - e.y) !== 1) continue;
      if (e.id === this.myId) this.sfx.step();
      else if (e.kind === 'ENEMY' && e.enemyType) this.sfx.enemyStep(e.enemyType, e);
      else this.sfx.step(e, 0.8);
    }
    for (const id of [...this.lastCells.keys()]) if (!seen.has(id)) this.lastCells.delete(id);
  }

  /** Sonido de cada evento, situado donde ocurre. */
  private eventSound(ev: GameEvent): void {
    const myId = this.myId;
    const at = (id: string | undefined) => (id ? this.entityIndex.get(id) : undefined);
    switch (ev.type) {
      case 'DAMAGE': {
        const pos = at(ev.targetId);
        if (ev.cause === 'TRAP') this.sfx.spikes(pos);
        if (ev.blocked) this.sfx.clang(pos);
        else if (ev.cause === 'SPELL') this.sfx.zap(pos);
        else this.sfx.hit(pos);
        break;
      }
      case 'HEAL':
        this.sfx.heal(ev.targetId === myId ? undefined : at(ev.targetId));
        break;
      case 'SKILL_USED': {
        const pos = ev.sourceId === myId ? undefined : at(ev.sourceId);
        switch (SKILLS[ev.skill].kind) {
          case 'MELEE':
            this.sfx.swing(pos);
            break;
          case 'RAY':
            // Hacha y flecha cortan el aire; lo demás es magia.
            if (ev.skill === 'THROWN_AXE' || ev.skill === 'LONG_SHOT') this.sfx.throwWeapon(pos);
            else this.sfx.cast(pos);
            break;
          case 'CHARGE':
          case 'RETREAT':
            this.sfx.dash(pos);
            break;
          case 'BLINK':
            this.sfx.blink(pos);
            break;
          case 'WARD':
            this.sfx.ward(pos);
            break;
          default:
            break;
        }
        break;
      }
      case 'INTERRUPT':
        this.sfx.clang(at(ev.targetId), 0.6);
        break;
      case 'WINDUP':
        this.sfx.windup(at(ev.sourceId)?.enemyType, at(ev.sourceId) ?? ev);
        break;
      case 'MISS':
        if (ev.sourceId !== myId) this.sfx.swing(at(ev.sourceId));
        break;
      case 'PROJECTILE':
        this.sfx.darkBolt({ x: ev.fromX, y: ev.fromY });
        break;
      case 'LOOT': {
        const pos = ev.playerId === myId ? undefined : (this.sfx.posOf(ev.sourceId) ?? at(ev.playerId));
        if (this.map?.chests.has(ev.sourceId)) this.sfx.chest(this.sfx.posOf(ev.sourceId));
        if (ev.gold > 0) this.sfx.coins(pos);
        if (ev.key) this.sfx.keyPickup(pos);
        if (ev.potion) this.sfx.bottle(pos);
        break;
      }
      case 'UNLOCK':
        this.sfx.unlock(this.sfx.posOf(ev.doorId));
        break;
      case 'DEATH': {
        const e = at(ev.entityId);
        this.sfx.death(e?.kind === 'PLAYER', ev.entityId === myId ? undefined : e);
        break;
      }
      case 'RESPAWN':
        if (ev.entityId === myId) this.sfx.respawn();
        break;
      case 'TRIGGER': {
        const pos = this.sfx.posOf(ev.id);
        if (this.map?.leverIds.includes(ev.id)) this.sfx.lever(pos);
        else this.sfx.plate(pos);
        break;
      }
      case 'DOOR': {
        const door = this.map?.doors.get(ev.id);
        if (door) this.sfx.door(door.kind, ev.isOpen, door);
        break;
      }
      case 'BUMP':
        if (ev.entityId === myId && ev.reason !== 'COOLDOWN' && ev.reason !== 'DEAD') this.sfx.bump();
        break;
      case 'CLEARED':
        if (ev.playerId === myId) this.sfx.victory();
        break;
      default:
        break;
    }
  }

  /**
   * La salida es un portal a la parcela de la mazmorra: tras la victoria, la
   * pantalla se funde con el color del bioma, se sale de la sala (cierre
   * limpio: el servidor no guarda al jugador) y se vuelve a la pantalla de
   * inicio con el mapamundi centrado en la parcela.
   */
  private crossPortal(plot: WorldPlot): void {
    window.setTimeout(() => {
      const veil = document.createElement('div');
      veil.style.cssText = `position:fixed;inset:0;z-index:100;pointer-events:none;opacity:0;transition:opacity ${PORTAL_FADE_MS}ms ease-in;background:radial-gradient(circle, ${PORTAL_PALETTES[plot.biome].core}, ${PORTAL_PALETTES[plot.biome].edge})`;
      document.body.append(veil);
      requestAnimationFrame(() => (veil.style.opacity = '1'));
      window.setTimeout(() => {
        this.connection.dispose();
        window.location.assign(portalReturnUrl(plot, this.room?.dungeonId ?? null));
      }, PORTAL_FADE_MS);
    }, PORTAL_DELAY_MS);
  }

  setKeyScheme(scheme: KeyScheme): void {
    this.keyScheme = scheme;
    saveKeyScheme(scheme);
    this.input.setScheme(scheme);
    this.hud.setKeyScheme(scheme);
    this.hud.addLog(`Controles: ${controlsSummary(scheme)}.`, 'system');
  }

  private me(): Entity | undefined {
    return this.myId ? this.entityIndex.get(this.myId) : undefined;
  }

  private nameOf(id: string | undefined): string {
    if (!id) return '???';
    return this.entityIndex.get(id)?.name ?? 'alguien';
  }

  // ------------------------------------------------------------ comandos
  private sendMovement(cmd: PlayerCommand): void {
    const me = this.me();
    if (!me?.alive) return;
    this.lastMoveDir = cmd;
    this.connection.send(cmd);
  }

  private sendAction(cmd: PlayerCommand): void {
    const me = this.me();
    if (!me) return;
    if (cmd.type === 'SKILL') {
      const check = canUseSkill(me, cmd.skill, this.connection.serverNow());
      if (!check.ok) {
        // El servidor también lo rechazaría: evitamos tráfico inútil.
        this.hud.denySkill(cmd.skill);
        return;
      }
    }
    this.connection.send(cmd);
  }

  // ------------------------------------------------------------ eventos
  private onEvent(ev: GameEvent): void {
    const myId = this.myId;
    const now = performance.now();
    this.renderer.handleEvent(ev, now, this.entityIndex);
    this.eventSound(ev);
    switch (ev.type) {
      case 'LOG':
        if (!ev.onlyFor || ev.onlyFor === myId) this.hud.addLog(ev.text, ev.tone);
        break;
      case 'CHAT':
        this.hud.addLog(`[${ev.name}] ${ev.text}`, 'chat');
        break;
      case 'DAMAGE': {
        const target = this.nameOf(ev.targetId);
        const blocked = ev.blocked ? ' (parado con el escudo)' : ev.warded ? ' (bendición)' : '';
        if (ev.targetId === myId) {
          if (ev.sourceId) this.threats.delete(ev.sourceId);
          this.hud.flashDamage(ev.blocked || ev.warded === true);
          this.hud.portraitHit(ev.targetId);
          if (ev.cause === 'TRAP') this.hud.addLog(`Las púas te hieren: −${ev.amount} PV.`, 'warn');
          else if (ev.cause === 'SPELL') this.hud.addLog(`El rayo de ${this.nameOf(ev.sourceId)} te alcanza: −${ev.amount} PV${blocked}.`, 'warn');
          else this.hud.addLog(`${this.nameOf(ev.sourceId)} te golpea: −${ev.amount} PV${blocked}.`, 'warn');
        } else if (ev.sourceId === myId) {
          this.hud.addLog(`Golpeas a ${target}: ${ev.amount} de daño.`, 'combat');
        } else if (ev.sourceId) {
          this.hud.addLog(`${this.nameOf(ev.sourceId)} golpea a ${target}: ${ev.amount}${blocked}.`, 'combat');
          this.hud.portraitHit(ev.targetId);
        }
        break;
      }
      case 'HEAL':
        if (ev.targetId === myId) {
          this.hud.addLog(ev.sourceId ? `La luz de ${this.nameOf(ev.sourceId)} te cura: +${ev.amount} PV.` : `Bebes una poción: +${ev.amount} PV.`, 'success');
        } else if (ev.sourceId === myId) {
          this.hud.addLog(`Tu luz cura a ${this.nameOf(ev.targetId)}: +${ev.amount} PV.`, 'success');
        }
        break;
      case 'SKILL_USED':
        this.skillFeedback(ev);
        break;
      case 'INTERRUPT':
        this.threats.delete(ev.targetId);
        break;
      case 'WINDUP': {
        const me = this.me();
        if (me && ev.x === me.x && ev.y === me.y) {
          this.threats.add(ev.sourceId);
          const type = this.entityIndex.get(ev.sourceId)?.enemyType;
          const answer = `usa ${SKILLS[CLASSES[this.join.characterClass].skills[1]].name} (2)`;
          this.hud.addLog(
            type && ENEMIES[type].range
              ? `¡${this.nameOf(ev.sourceId)} carga un rayo! ¡Sal de su línea o ${answer}!`
              : `¡${this.nameOf(ev.sourceId)} alza su arma! ¡Apártate o ${answer}!`,
            'warn',
          );
        }
        break;
      }
      case 'LOOT':
        if (ev.playerId === myId && (ev.gold > 0 || ev.key)) this.hud.flashLoot();
        break;
      case 'MISS':
        if (ev.sourceId === myId) this.hud.addLog('Golpeas el aire.', 'info');
        else if (this.threats.delete(ev.sourceId) && this.me()?.alive) {
          this.hud.addLog(`¡Esquivas! ${this.nameOf(ev.sourceId)} golpea el aire.`, 'success');
        }
        break;
      case 'BUMP':
        if (ev.entityId === myId && (ev.reason === 'WALL' || ev.reason === 'DOOR_CLOSED' || ev.reason === 'OCCUPIED' || ev.reason === 'PIT' || ev.reason === 'OBJECT')) {
          const me = this.me();
          const cmd = this.lastMoveDir;
          if (me && cmd?.type === 'MOVE') this.renderer.bump(relativeToAbsolute(me.facing, cmd.dir), now);
        }
        break;
      default:
        break;
    }
  }

  /** Respuesta en pantalla a una habilidad: la propia, o una bendición que me alcanza. */
  private skillFeedback(ev: Extract<GameEvent, { type: 'SKILL_USED' }>): void {
    const mine = ev.sourceId === this.myId;
    const def = SKILLS[ev.skill];
    if (def.kind === 'WARD') {
      const me = this.me();
      if (me && me.wardUntil > this.connection.serverNow()) {
        this.hud.addLog(mine ? 'Una luz protectora te envuelve.' : `${this.nameOf(ev.sourceId)} te bendice: recibes menos daño.`, 'success');
      }
      return;
    }
    if (!mine) return;
    if (def.kind === 'MELEE' || (def.kind === 'CHARGE' && ev.targetId)) this.hud.swing();
    if (def.kind === 'RAY' && !ev.targetId) this.hud.addLog(`Tu ${def.name.toLowerCase()} se pierde en la oscuridad.`, 'info');
  }

  // ------------------------------------------------------------ frame
  private interactionHint(me: Entity): { hint: string; target: Entity | null } {
    const map = this.map;
    if (!map) return { hint: '', target: null };
    const front = step(me.x, me.y, me.facing);
    let target: Entity | null = null;
    for (const e of this.entityIndex.values()) {
      if (e.kind === 'ENEMY' && e.alive && e.x === front.x && e.y === front.y) target = e;
    }
    if (target) return { hint: '', target };
    // Enemigo visible en línea recta
    const reach = SKILLS[CLASSES[this.join.characterClass].skills[2]].range ?? 5;
    for (let i = 2; i <= reach && !target; i++) {
      const p = step(me.x, me.y, me.facing, i);
      const t = getTile(map, p.x, p.y);
      if (!t || t.type === 'WALL' || (t.door && !t.door.isOpen)) break;
      for (const e of this.entityIndex.values()) {
        if (e.kind === 'ENEMY' && e.alive && e.x === p.x && e.y === p.y) target = e;
      }
    }
    const tile = getTile(map, front.x, front.y);
    if (tile?.wall?.leverId && tile.wall.leverFace === opposite(me.facing)) return { hint: '[F] Accionar palanca', target };
    const door = tile?.door;
    if (door?.kind === 'WALL') return { hint: '', target };
    if (door && door.key && !door.unlocked) {
      const have = this.snapshot?.loot.keys[door.key] ?? 0;
      return {
        hint: have > 0 ? `[F] Abrir con la ${keyName(door.key)}` : `Cerradura de ${KEY_COLOR_DEFS[door.key].gem}: necesitas una ${keyName(door.key)}`,
        target,
      };
    }
    if (door && !door.isOpen) {
      return { hint: isManualDoor(door) ? '[F] Abrir puerta' : door.kind === 'PORTCULLIS' ? 'Una reja cerrada por un mecanismo' : 'Puerta sin picaporte', target };
    }
    if (door && isManualDoor(door)) return { hint: '[F] Cerrar puerta', target };
    if (tile?.floor?.chestId) {
      const opened = this.snapshot?.used.includes(tile.floor.chestId);
      return { hint: opened ? 'Un cofre vacío' : '[F] Abrir cofre', target };
    }
    return { hint: '', target };
  }

  private party(me: Entity, now: number): PartyMember[] {
    const real: PartyMember[] = [...this.entityIndex.values()]
      .filter((e) => e.kind === 'PLAYER')
      .sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : a.name.localeCompare(b.name)))
      .map((e) => ({
        id: e.id,
        name: e.name,
        characterClass: e.characterClass ?? 'WARRIOR',
        hp: e.hp,
        maxHp: e.maxHp,
        alive: e.alive,
        warded: now < e.wardUntil,
        away: e.away === true,
        isMe: e.id === me.id,
        simulated: false,
      }));
    if (this.mockParty) real.push(...this.mockParty.members(performance.now(), 4 - real.length));
    return real;
  }

  private frame(t: number): void {
    const dt = Math.min(0.1, (t - this.lastFrame) / 1000);
    this.lastFrame = t;
    this.input.update(t);
    this.sfx.update(t);
    const me = this.me();
    const snapshot = this.snapshot;
    if (me && snapshot && this.map && this.myId) {
      const simNow = this.connection.serverNow();
      const { hint, target } = this.interactionHint(me);
      this.hud.update({ me, snapshot, map: this.map, now: simNow, party: this.party(me, simNow), hint, target });
      this.minimap.draw(snapshot, this.myId, t);
    }
    this.renderer.render(t, dt);
    requestAnimationFrame((n) => this.frame(n));
  }
}

/** Pantalla de inicio tras cruzar el portal: misma mazmorra elegida y el mapa centrado en su parcela. */
function portalReturnUrl(plot: WorldPlot, dungeonId: string | null): string {
  const url = new URL(window.location.href);
  for (const key of ['autostart', 'testmap', 'party']) url.searchParams.delete(key);
  if (dungeonId) url.searchParams.set('dungeon', dungeonId);
  else url.searchParams.delete('dungeon');
  url.searchParams.set('plot', `${plot.x},${plot.y}`);
  return url.toString();
}

/** Enlace para unirse al mismo grupo privado: la página actual con `party` y la mazmorra. */
function inviteUrl(room: RoomInfo): string {
  const url = new URL(window.location.href);
  for (const key of ['name', 'class', 'autostart', 'testmap']) url.searchParams.delete(key);
  url.searchParams.set('mode', 'online');
  if (room.dungeonId) url.searchParams.set('dungeon', room.dungeonId);
  else url.searchParams.delete('dungeon');
  url.searchParams.set('party', room.party ?? '');
  return url.toString();
}
