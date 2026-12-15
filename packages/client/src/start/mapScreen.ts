// El mapa es el menú: a pantalla completa, con una ficha de la mazmorra elegida
// para entrar en ella. También se elige aquí la parcela de una mazmorra propia.
import { normalizePartyCode } from '@dungeon/shared';
import { ApiError, type DungeonSummary } from '../net/api';
import { WorldMap } from '../ui/worldMap';
import type { Catalog } from './catalog';
import { $, el, setStatus, wireDialog } from './dom';
import type { Destination } from './launch';
import { editorTestMap, linkedDungeon, linkedParty, linkedPlot, mode } from './prefs';

const CRYPT_NAME = 'Cripta de Pruebas';
const PICK_HINT = 'Pulsa una parcela libre (verde).';

const clearsText = (d: DungeonSummary) =>
  d.clearCount === 0 ? 'nadie la ha superado aún' : `superada ${d.clearCount} ${d.clearCount === 1 ? 'vez' : 'veces'}`;

export class MapScreen {
  private readonly map: WorldMap;
  private readonly list = $<HTMLDialogElement>('list-dialog');
  private selected = linkedDungeon;
  /** Invitación del enlace; se olvida si el jugador prefiere entrar sin el grupo. */
  private invite = linkedParty;
  private friendsOpen = false;
  /** Mazmorra propia a la que se le busca parcela. */
  private picking: string | null = null;
  private worldShown = false;

  constructor(
    private readonly catalog: Catalog,
    private readonly onEnter: (to: Destination) => void,
  ) {
    this.map = new WorldMap($<HTMLCanvasElement>('world-map'), {
      onSelect: (id) => this.select(id),
      onPick: (x, y) => void this.place(x, y),
      onHover: (text) => {
        $('pick-hint').textContent = text || PICK_HINT;
      },
    });
    wireDialog(this.list);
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

  select(id: string, center = false): void {
    if (id !== this.selected) {
      this.friendsOpen = false;
      setStatus('');
    }
    this.selected = id;
    this.render();
    const at = center ? this.catalog.plotOf(id) : null;
    if (at) this.map.centerOn(at.x, at.y);
  }

  pickPlotFor(id: string): void {
    this.picking = id;
    $('pick-title').textContent = `Elige una parcela para «${this.catalog.get(id)?.title ?? ''}»`;
    $('pick-hint').textContent = PICK_HINT;
    this.select(id, true);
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
    else this.select(d.id, true);
  }

  render(): void {
    this.renderMap();
    this.renderCard();
    const picking = this.picking !== null;
    $('pick-banner').hidden = !picking;
    $('list-btn').hidden = picking;
    $('dungeon-card').hidden = picking;
    if (this.list.open) this.renderList();
  }

  private renderMap(): void {
    const { world, published, takenPlots } = this.catalog;
    if (world && !this.worldShown) {
      this.worldShown = true;
      this.map.setWorld(world);
      const back = linkedPlot();
      const at = this.catalog.plotOf(this.selected);
      if (back) this.map.focus(back.x, back.y);
      else if (at) this.map.centerOn(at.x, at.y);
    }
    const dungeons = published.flatMap((d) =>
      d.tileX !== null && d.tileY !== null ? [{ id: d.id, title: d.title, ownerName: d.ownerName, x: d.tileX, y: d.tileY }] : [],
    );
    const onMap = this.selected === '' || dungeons.some((d) => d.id === this.selected);
    this.map.setState({ dungeons, taken: takenPlots, selected: onMap ? this.selected : null, picking: this.picking !== null });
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
      el('h2', { class: 'text-lg font-bold leading-tight text-amber-300', text: this.destinationName ?? 'Mazmorra enlazada' }),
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
    content.push(this.serverError(), this.moderation(d));
    $('card-body').replaceChildren(...content.filter((c) => c !== null));
  }

  private friends(): HTMLElement {
    if (!this.friendsOpen) {
      return el('button', {
        class: 'link-btn mt-2',
        text: 'Jugar con amigos',
        onClick: () => {
          this.friendsOpen = true;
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

  private serverError(): HTMLElement | null {
    if (!this.catalog.error) return null;
    return el(
      'div',
      { class: 'mt-3 text-xs text-red-300' },
      el('p', { text: `${this.catalog.error} Faltan las mazmorras de otros jugadores.` }),
      el('button', { class: 'link-btn mt-1', text: 'Reintentar', onClick: () => void this.catalog.refresh() }),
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
            this.select(id, true);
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
