// El mapa es el menú, a pantalla completa. Al pulsar una mazmorra la cámara la
// centra y sobre ella se abre un globo para entrar; sigue al mapa al moverlo.
// También se elige aquí la parcela de una mazmorra propia.
import { normalizePartyCode } from '@dungeon/shared';
import { ApiError, type DungeonSummary } from '../net/api';
import { motionOn } from '../ui/motion';
import { WorldMap } from '../ui/worldMap';
import type { Catalog } from './catalog';
import { $, el, setStatus, wireDialog } from './dom';
import type { Destination } from './launch';
import { editorTestMap, linkedDungeon, linkedParty, linkedPlot, mode } from './prefs';

const CRYPT_NAME = 'Cripta de Pruebas';
/** Hueco entre el marcador y el globo (lo ocupa el pico), y margen con los bordes. */
const BEAK_GAP = 12;
const EDGE = 8;
/** Arriba están el personaje y los ajustes: al centrar, el globo no los tapa. */
const TOP_BAR = 60;
const PICK_HINT = 'Pulsa una parcela libre (verde).';

const clearsText = (d: DungeonSummary) =>
  d.clearCount === 0 ? 'nadie la ha superado aún' : `superada ${d.clearCount} ${d.clearCount === 1 ? 'vez' : 'veces'}`;

export class MapScreen {
  private readonly map: WorldMap;
  private readonly list = $<HTMLDialogElement>('list-dialog');
  private selected = linkedDungeon;
  /** Invitación del enlace; se olvida si el jugador prefiere entrar sin el grupo. */
  private invite = linkedParty;
  /**
   * El globo está abierto. De entrada solo si el enlace ya trae un destino (una
   * mazmorra, un grupo, la vuelta de un portal); si no, se abre al pulsar una.
   */
  private open = linkedDungeon !== '' || linkedParty !== null || linkedPlot() !== null || editorTestMap !== null;
  /** Falta llevar la cámara a la mazmorra elegida (puede que aún no se sepa dónde está). */
  private toCenter = this.open;
  private readonly card = $('dungeon-card');
  private readonly bubble = $('card-bubble');
  private closing: Animation | null = null;
  private friendsOpen = false;
  /** Mazmorra propia a la que se le busca parcela. */
  private picking: string | null = null;
  private worldShown = false;
  private firstView = true;

  constructor(
    private readonly catalog: Catalog,
    private readonly onEnter: (to: Destination) => void,
  ) {
    this.map = new WorldMap($<HTMLCanvasElement>('world-map'), {
      onSelect: (id) => this.select(id),
      onEmpty: () => this.close(),
      onView: () => this.placeCard(),
      onPick: (x, y) => void this.place(x, y),
      onHover: (text) => {
        $('pick-hint').textContent = text || PICK_HINT;
      },
    });
    wireDialog(this.list);
    $('card-close').addEventListener('click', () => this.close());
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || $('start-screen').inert || document.querySelector('dialog[open]')) return;
      this.close();
    });
    // El globo crece al desplegar opciones o mostrar un mensaje: sigue pegado al marcador.
    new ResizeObserver(() => this.placeCard()).observe(this.card);
    $('map-retry').addEventListener('click', () => void this.catalog.refresh());
    $('zoom-in').addEventListener('click', () => this.map.zoomBy(1.5));
    $('zoom-out').addEventListener('click', () => this.map.zoomBy(1 / 1.5));
    $('pick-cancel').addEventListener('click', () => {
      this.picking = null;
      this.render();
    });
    $('list-btn').addEventListener('click', () => {
      this.renderList();
      this.list.showModal();
    });
  }

  /** Adónde lleva «Entrar»: la mazmorra elegida y, si el enlace la trae, la invitación. */
  get destination(): Destination {
    const invited = this.invite !== null && this.selected === linkedDungeon;
    return { dungeonId: this.selected, ...(invited && this.invite ? { party: this.invite } : {}) };
  }

  /** Nombre de la mazmorra elegida, o null si aún no se conoce. */
  get destinationName(): string | null {
    if (editorTestMap) return editorTestMap.name;
    return this.selected === '' ? CRYPT_NAME : (this.catalog.get(this.selected)?.title ?? null);
  }

  /** Elige una mazmorra: la centra y abre su globo. */
  select(id: string): void {
    const changed = id !== this.selected || !this.open;
    if (id !== this.selected) {
      this.friendsOpen = false;
      setStatus('');
    }
    this.selected = id;
    this.show(changed);
  }

  /** Abre el globo de la mazmorra ya elegida (p. ej., para decir por qué no se pudo entrar). */
  reopen(): void {
    this.show(!this.open);
  }

  private show(pop: boolean): void {
    this.open = true;
    this.toCenter = true;
    this.render();
    if (this.picking) return;
    this.placeCard();
    if (pop) {
      this.closing?.cancel();
      if (motionOn()) {
        this.bubble.animate(
          [
            { opacity: 0, transform: 'scale(0.6)' },
            { opacity: 1, transform: 'scale(1.04)', offset: 0.7 },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 280, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
        );
      }
    }
    // Con el teclado, Intro entra y Escape cierra.
    this.bubble.querySelector<HTMLElement>('.cta')?.focus({ preventScroll: true });
  }

  private close(): void {
    if (!this.open || this.picking) return;
    this.open = false;
    this.friendsOpen = false;
    setStatus('');
    if (motionOn()) {
      // Se sigue viendo mientras se encoge hacia la mazmorra; `render` lo oculta al acabar.
      const a = this.bubble.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.7)' }], { duration: 140, easing: 'ease-in' });
      this.closing = a;
      a.onfinish = a.oncancel = () => {
        if (this.closing === a) this.closing = null;
        this.renderVisibility();
      };
    }
    this.renderMap();
    this.renderVisibility();
  }

  /** Dónde se ancla el globo, o null si la mazmorra no está en el mapa. */
  private get anchor(): { x: number; y: number } | null {
    return editorTestMap ? null : this.catalog.plotOf(this.selected);
  }

  /** Lleva la cámara a la mazmorra elegida; si el globo no cabe encima, la deja algo más abajo. */
  private centerSelected(instant = false): void {
    const at = this.anchor;
    if (!at) return;
    const { clientHeight: h } = $('world-map');
    const r = this.map.spot(at.x, at.y)?.r ?? 0;
    const need = TOP_BAR + this.card.offsetHeight + BEAK_GAP + r * 1.3;
    const dy = Math.max(0, Math.min(need, h - 40) - h / 2);
    if (instant) this.map.centerOn(at.x, at.y, dy);
    else this.map.flyTo(at.x, at.y, dy);
  }

  /** Pega el globo a su mazmorra, encima si cabe y si no debajo, con el pico hacia ella. */
  private placeCard(): void {
    const card = this.card;
    if (card.hidden) return;
    const { clientWidth: W, clientHeight: H } = $('world-map');
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const at = this.anchor;
    const spot = at && this.map.spot(at.x, at.y);
    const landed = at && this.map.spot(at.x, at.y, true);
    // Sin sitio conocido todavía (cargando), mejor nada que un globo que salta.
    const waiting = at ? !spot : this.selected !== '' && this.catalog.loading && !this.catalog.get(this.selected);
    card.style.visibility = waiting ? 'hidden' : '';
    if (!spot || !landed) {
      card.dataset.side = 'none';
      this.bubble.style.transformOrigin = 'center';
      card.style.transform = `translate(${Math.round((W - w) / 2)}px, ${Math.round((H - h) / 2)}px)`;
      return;
    }
    const gap = spot.r * 1.3 + BEAK_GAP;
    // El lado se decide por dónde acabará el vuelo: así no cambia a mitad de camino.
    const above = landed.y - gap - h >= EDGE || landed.y + gap + h > H - EDGE;
    // Junto a un borde el globo se queda en pantalla y es el pico el que se corre.
    const inside = Math.min(W - w - EDGE, Math.max(EDGE, spot.x - w / 2));
    const beak = Math.min(w - 20, Math.max(20, spot.x - inside));
    card.dataset.side = above ? 'above' : 'below';
    card.style.setProperty('--beak', `${beak}px`);
    this.bubble.style.transformOrigin = `${beak}px ${above ? h + BEAK_GAP : -BEAK_GAP}px`;
    card.style.transform = `translate(${Math.round(spot.x - beak)}px, ${Math.round(above ? spot.y - gap - h : spot.y + gap)}px)`;
  }

  pickPlotFor(id: string): void {
    this.picking = id;
    $('pick-title').textContent = `Elige una parcela para «${this.catalog.get(id)?.title ?? ''}»`;
    $('pick-hint').textContent = PICK_HINT;
    this.select(id);
  }

  private async place(x: number, y: number): Promise<void> {
    const d = this.picking ? this.catalog.get(this.picking) : undefined;
    if (!d || !window.confirm(`¿Llevar «${d.title}» a la parcela (${x}, ${y})?`)) return;
    let error = '';
    try {
      await this.catalog.api.setPlot(d.id, x, y);
      this.picking = null;
    } catch (err) {
      error = err instanceof ApiError ? err.message : String(err);
    }
    await this.catalog.refresh();
    if (error) $('pick-hint').textContent = error;
    else this.select(d.id);
  }

  render(): void {
    this.renderMap();
    this.renderCard();
    const picking = this.picking !== null;
    $('pick-banner').hidden = !picking;
    $('list-btn').hidden = picking;
    this.renderVisibility();
    if (this.toCenter && this.worldShown && this.anchor) {
      this.toCenter = false;
      // La primera vez no hay vuelo: el mapa ya aparece centrado.
      this.centerSelected(this.firstView);
    }
    if (this.worldShown) this.firstView = false;
    if (this.list.open) this.renderList();
  }

  /** El globo, o la pista que invita a abrir uno. */
  private renderVisibility(): void {
    const picking = this.picking !== null;
    this.card.hidden = picking || (!this.open && !this.closing);
    $('map-hint').hidden = picking || this.open;
    const error = $('map-error');
    error.hidden = picking || !this.catalog.error;
    $('map-error-text').textContent = this.catalog.error ? `${this.catalog.error} Faltan las mazmorras de otros jugadores.` : '';
  }

  private renderMap(): void {
    const { world, published, takenPlots } = this.catalog;
    if (world && !this.worldShown) {
      this.worldShown = true;
      this.map.setWorld(world);
      const back = linkedPlot();
      if (back) this.map.focus(back.x, back.y);
    }
    const dungeons = published.flatMap((d) =>
      d.tileX !== null && d.tileY !== null ? [{ id: d.id, title: d.title, ownerName: d.ownerName, x: d.tileX, y: d.tileY }] : [],
    );
    const onMap = this.selected === '' || dungeons.some((d) => d.id === this.selected);
    this.map.setState({ dungeons, taken: takenPlots, selected: onMap && this.open ? this.selected : null, picking: this.picking !== null });
  }

  // ------------------------------------------------------------ ficha
  private describe(d: DungeonSummary | undefined): string {
    if (editorTestMap) return 'Mapa de prueba del editor.';
    if (this.selected === '') return 'Mazmorra oficial, ideal para empezar.';
    if (!d) return this.catalog.loading ? 'Cargando…' : 'No está disponible: puede que su autor la haya retirado.';
    if (d.moderatedAt) return `Retirada por moderación: ${d.moderationReason ?? 'sin motivo'}.`;
    if (!d.isValidated) return 'Borrador: entra tú solo y llega a la salida para publicarla.';
    const at = this.catalog.plotOf(d.id);
    const biome = at && this.catalog.biomeLabel(at.x, at.y);
    return [`De ${d.ownerName ?? 'oficial'}`, biome, `${d.width}×${d.height}`, clearsText(d)].filter(Boolean).join(' · ');
  }

  private renderCard(): void {
    const d = this.catalog.get(this.selected);
    const { party } = this.destination;
    const known = this.selected === '' || d !== undefined;
    const content: (HTMLElement | null)[] = [
      el('h2', { class: 'pr-7 text-lg font-bold leading-tight text-amber-300', text: this.destinationName ?? 'Mazmorra enlazada' }),
      el('p', { class: 'mb-3 mt-1 text-xs text-stone-300', text: this.describe(d) }),
    ];
    if (party && !d?.moderatedAt) {
      content.push(
        el('p', { class: 'mb-2 text-sm text-amber-100', text: `Te han invitado al grupo ${party}.` }),
        el('button', { class: 'cta', text: 'Unirme al grupo', onClick: () => this.onEnter(this.destination) }),
        el('button', {
          class: 'link-btn mt-2',
          text: 'Entrar sin el grupo',
          onClick: () => {
            this.invite = null;
            setStatus('');
            this.render();
          },
        }),
      );
    } else if (known && !d?.moderatedAt) {
      content.push(el('button', { class: 'cta', text: 'Entrar', onClick: () => this.onEnter(this.destination) }));
      // Los borradores se validan a solas.
      if (mode === 'online' && (!d || d.isValidated)) content.push(this.friends());
    }
    content.push(this.moderation(d));
    $('card-body').replaceChildren(...content.filter((c) => c !== null));
  }

  private friends(): HTMLElement {
    if (!this.friendsOpen) {
      return el('button', {
        class: 'link-btn mt-2',
        text: 'Jugar con amigos',
        onClick: () => {
          this.friendsOpen = true;
          this.toCenter = true; // el globo crece: que siga cabiendo
          this.render();
        },
      });
    }
    const code = el('input', { class: 'field min-w-0 flex-1 !py-1 uppercase tracking-widest placeholder:normal-case placeholder:tracking-normal' });
    code.maxLength = 9;
    code.placeholder = 'K7M2QX';
    code.setAttribute('aria-label', 'Código del grupo');
    code.autocomplete = 'off';
    const join = el('button', { class: 'small-btn', text: 'Unirme' });
    join.type = 'submit';
    const form = el('form', { class: 'flex gap-2' }, code, join);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const party = normalizePartyCode(code.value);
      if (party) this.onEnter({ dungeonId: this.selected, party });
      else setStatus('Ese código no es válido: son 6 letras y números.', 'error');
    });
    return el(
      'div',
      { class: 'mt-3 space-y-2 border-t border-amber-900/50 pt-3' },
      el('button', { class: 'small-btn w-full', text: 'Crear un grupo privado', onClick: () => this.onEnter({ dungeonId: this.selected, party: 'new' }) }),
      el('p', { class: 'text-[11px] text-stone-400', text: 'Dentro verás un enlace para invitar. ¿Ya tienes un código?' }),
      form,
    );
  }

  /** Retirar o restaurar la mazmorra elegida (solo administradores). */
  private moderation(d: DungeonSummary | undefined): HTMLElement | null {
    if (!this.catalog.isAdmin || !d || (!d.moderatedAt && !d.isValidated)) return null;
    const button = el('button', {
      class: 'mt-3 rounded-sm border border-red-800 bg-red-950/60 px-2 py-1 text-[11px] font-bold text-red-200 hover:bg-red-900/60 disabled:opacity-50',
      text: d.moderatedAt ? 'Restaurar (moderación)' : 'Retirar (moderación)',
      onClick: () => {
        const reason = d.moderatedAt ? null : window.prompt(`Motivo para retirar «${d.title}» (lo verá su autor):`)?.trim();
        if (reason === undefined || reason === '') return;
        button.disabled = true;
        const call = reason === null ? this.catalog.api.restore(d.id) : this.catalog.api.unpublish(d.id, reason);
        call
          .then(() => this.catalog.refresh())
          .catch((err: unknown) => {
            button.disabled = false;
            setStatus(err instanceof ApiError ? err.message : String(err), 'error');
          });
      },
    });
    return button;
  }

  // ------------------------------------------------------------ lista
  private renderList(): void {
    const row = (id: string, title: string, sub: string) => {
      const b = el(
        'button',
        {
          class: 'pick w-full !items-start !px-3 text-left',
          onClick: () => {
            this.list.close();
            this.select(id);
          },
        },
        el('span', { class: 'text-sm font-bold', text: title }),
        el('span', { class: 'text-[11px] text-stone-400', text: sub }),
      );
      b.dataset.active = String(id === this.selected);
      return b;
    };
    const { published, moderated, isAdmin } = this.catalog;
    const rows: HTMLElement[] = [
      row('', CRYPT_NAME, 'Oficial · ideal para empezar'),
      ...published.map((d) => row(d.id, d.title, `De ${d.ownerName ?? 'oficial'} · ${d.width}×${d.height} · ${clearsText(d)}`)),
    ];
    if (isAdmin && moderated.length > 0) {
      rows.push(el('div', { class: 'section-label pt-2', text: 'Retiradas por moderación' }));
      rows.push(...moderated.map((d) => row(d.id, d.title, `De ${d.ownerName ?? 'oficial'} · ${d.moderationReason ?? 'sin motivo'}`)));
    }
    $('dungeon-list').replaceChildren(...rows);
  }
}
