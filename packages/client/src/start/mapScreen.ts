// The map is the menu, full screen. Clicking a dungeon centers the camera on it
// and a bubble opens above it to enter; it follows the map as it moves.
// The plot for one of your own dungeons is also chosen here.
import { normalizePartyCode } from '@dungeon/shared';
import { ApiError, type DungeonSummary } from '../net/api';
import { motionOn } from '../ui/motion';
import { WorldMap } from '../ui/worldMap';
import type { Catalog } from './catalog';
import { $, el, setStatus, wireDialog } from './dom';
import type { Destination } from './launch';
import { editorTestMap, linkedDungeon, linkedParty, linkedPlot, mode } from './prefs';

const CRYPT_NAME = 'Test Crypt';
/** Gap between the marker and the bubble (taken up by the beak), and margin to the edges. */
const BEAK_GAP = 12;
const EDGE = 8;
/** The character and settings are at the top: when centering, the bubble does not cover them. */
const TOP_BAR = 60;
const PICK_HINT = 'Click a free plot (green).';

const clearsText = (d: DungeonSummary) =>
  d.clearCount === 0 ? 'nobody has cleared it yet' : `cleared ${d.clearCount} ${d.clearCount === 1 ? 'time' : 'times'}`;

export class MapScreen {
  private readonly map: WorldMap;
  private readonly list = $<HTMLDialogElement>('list-dialog');
  private selected = linkedDungeon;
  /** Invite from the link; forgotten if the player prefers to enter without the party. */
  private invite = linkedParty;
  /**
   * The bubble is open. Initially only if the link already brings a destination (a
   * dungeon, a party, the return from a portal); otherwise it opens when one is clicked.
   */
  private open = linkedDungeon !== '' || linkedParty !== null || linkedPlot() !== null || editorTestMap !== null;
  /** The camera still has to be taken to the chosen dungeon (its location may not be known yet). */
  private toCenter = this.open;
  private readonly card = $('dungeon-card');
  private readonly bubble = $('card-bubble');
  private closing: Animation | null = null;
  private friendsOpen = false;
  /** Own dungeon that a plot is being sought for. */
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
    // The bubble grows when options unfold or a message shows: it stays attached to the marker.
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

  /** Where “Enter” leads: the chosen dungeon and, if the link brings it, the invite. */
  get destination(): Destination {
    const invited = this.invite !== null && this.selected === linkedDungeon;
    return { dungeonId: this.selected, ...(invited && this.invite ? { party: this.invite } : {}) };
  }

  /** Name of the chosen dungeon, or null if not yet known. */
  get destinationName(): string | null {
    if (editorTestMap) return editorTestMap.name;
    return this.selected === '' ? CRYPT_NAME : (this.catalog.get(this.selected)?.title ?? null);
  }

  /** Picks a dungeon: centers it and opens its bubble. */
  select(id: string): void {
    const changed = id !== this.selected || !this.open;
    if (id !== this.selected) {
      this.friendsOpen = false;
      setStatus('');
    }
    this.selected = id;
    this.show(changed);
  }

  /** Opens the bubble of the already chosen dungeon (e.g. to say why entering failed). */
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
    // With the keyboard, Enter enters and Escape closes.
    this.bubble.querySelector<HTMLElement>('.cta')?.focus({ preventScroll: true });
  }

  private close(): void {
    if (!this.open || this.picking) return;
    this.open = false;
    this.friendsOpen = false;
    setStatus('');
    if (motionOn()) {
      // Stays visible while it shrinks towards the dungeon; `render` hides it when done.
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

  /** Where the bubble is anchored, or null if the dungeon is not on the map. */
  private get anchor(): { x: number; y: number } | null {
    return editorTestMap ? null : this.catalog.plotOf(this.selected);
  }

  /** Moves the camera to the chosen dungeon; if the bubble does not fit above, leaves it a bit lower. */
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

  /** Attaches the bubble to its dungeon, above if it fits and below otherwise, with the beak pointing at it. */
  private placeCard(): void {
    const card = this.card;
    if (card.hidden) return;
    const { clientWidth: W, clientHeight: H } = $('world-map');
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const at = this.anchor;
    const spot = at && this.map.spot(at.x, at.y);
    const landed = at && this.map.spot(at.x, at.y, true);
    // No known location yet (loading): better nothing than a bubble that jumps.
    const waiting = at ? !spot : this.selected !== '' && this.catalog.loading && !this.catalog.get(this.selected);
    card.style.visibility = waiting ? 'hidden' : '';
    if (!spot || !landed) {
      card.dataset.side = 'none';
      this.bubble.style.transformOrigin = 'center';
      card.style.transform = `translate(${Math.round((W - w) / 2)}px, ${Math.round((H - h) / 2)}px)`;
      return;
    }
    const gap = spot.r * 1.3 + BEAK_GAP;
    // The side is decided by where the flight will end: so it does not change midway.
    const above = landed.y - gap - h >= EDGE || landed.y + gap + h > H - EDGE;
    // Next to an edge the bubble stays on screen and it is the beak that shifts.
    const inside = Math.min(W - w - EDGE, Math.max(EDGE, spot.x - w / 2));
    const beak = Math.min(w - 20, Math.max(20, spot.x - inside));
    card.dataset.side = above ? 'above' : 'below';
    card.style.setProperty('--beak', `${beak}px`);
    this.bubble.style.transformOrigin = `${beak}px ${above ? h + BEAK_GAP : -BEAK_GAP}px`;
    card.style.transform = `translate(${Math.round(spot.x - beak)}px, ${Math.round(above ? spot.y - gap - h : spot.y + gap)}px)`;
  }

  pickPlotFor(id: string): void {
    this.picking = id;
    $('pick-title').textContent = `Pick a plot for “${this.catalog.get(id)?.title ?? ''}”`;
    $('pick-hint').textContent = PICK_HINT;
    this.select(id);
  }

  private async place(x: number, y: number): Promise<void> {
    const d = this.picking ? this.catalog.get(this.picking) : undefined;
    if (!d || !window.confirm(`Move “${d.title}” to plot (${x}, ${y})?`)) return;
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
      // The first time there is no flight: the map already appears centered.
      this.centerSelected(this.firstView);
    }
    if (this.worldShown) this.firstView = false;
    if (this.list.open) this.renderList();
  }

  /** The bubble, or the hint that invites opening one. */
  private renderVisibility(): void {
    const picking = this.picking !== null;
    this.card.hidden = picking || (!this.open && !this.closing);
    $('map-hint').hidden = picking || this.open;
    const error = $('map-error');
    error.hidden = picking || !this.catalog.error;
    $('map-error-text').textContent = this.catalog.error ? `${this.catalog.error} Other players' dungeons are missing.` : '';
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

  // ------------------------------------------------------------ card
  private describe(d: DungeonSummary | undefined): string {
    if (editorTestMap) return 'Editor test map.';
    if (this.selected === '') return 'Official dungeon, ideal to start with.';
    if (!d) return this.catalog.loading ? 'Loading…' : 'Not available: its author may have removed it.';
    if (d.moderatedAt) return `Removed by moderation: ${d.moderationReason ?? 'no reason given'}.`;
    if (!d.isValidated) return 'Draft: enter alone and reach the exit to publish it.';
    const at = this.catalog.plotOf(d.id);
    const biome = at && this.catalog.biomeLabel(at.x, at.y);
    return [`By ${d.ownerName ?? 'official'}`, biome, `${d.width}×${d.height}`, clearsText(d)].filter(Boolean).join(' · ');
  }

  private renderCard(): void {
    const d = this.catalog.get(this.selected);
    const { party } = this.destination;
    const known = this.selected === '' || d !== undefined;
    const content: (HTMLElement | null)[] = [
      el('h2', { class: 'pr-7 text-lg font-bold leading-tight text-amber-300', text: this.destinationName ?? 'Linked dungeon' }),
      el('p', { class: 'mb-3 mt-1 text-xs text-stone-300', text: this.describe(d) }),
    ];
    if (party && !d?.moderatedAt) {
      content.push(
        el('p', { class: 'mb-2 text-sm text-amber-100', text: `You have been invited to party ${party}.` }),
        el('button', { class: 'cta', text: 'Join the party', onClick: () => this.onEnter(this.destination) }),
        el('button', {
          class: 'link-btn mt-2',
          text: 'Enter without the party',
          onClick: () => {
            this.invite = null;
            setStatus('');
            this.render();
          },
        }),
      );
    } else if (known && !d?.moderatedAt) {
      content.push(el('button', { class: 'cta', text: 'Enter', onClick: () => this.onEnter(this.destination) }));
      // Drafts are validated solo.
      if (mode === 'online' && (!d || d.isValidated)) content.push(this.friends());
    }
    content.push(this.moderation(d));
    $('card-body').replaceChildren(...content.filter((c) => c !== null));
  }

  private friends(): HTMLElement {
    if (!this.friendsOpen) {
      return el('button', {
        class: 'link-btn mt-2',
        text: 'Play with friends',
        onClick: () => {
          this.friendsOpen = true;
          this.toCenter = true; // the bubble grows: keep it fitting
          this.render();
        },
      });
    }
    const code = el('input', { class: 'field min-w-0 flex-1 !py-1 uppercase tracking-widest placeholder:normal-case placeholder:tracking-normal' });
    code.maxLength = 9;
    code.placeholder = 'K7M2QX';
    code.setAttribute('aria-label', 'Party code');
    code.autocomplete = 'off';
    const join = el('button', { class: 'small-btn', text: 'Join' });
    join.type = 'submit';
    const form = el('form', { class: 'flex gap-2' }, code, join);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const party = normalizePartyCode(code.value);
      if (party) this.onEnter({ dungeonId: this.selected, party });
      else setStatus('That code is not valid: it is 6 letters and digits.', 'error');
    });
    return el(
      'div',
      { class: 'mt-3 space-y-2 border-t border-amber-900/50 pt-3' },
      el('button', { class: 'small-btn w-full', text: 'Create a private party', onClick: () => this.onEnter({ dungeonId: this.selected, party: 'new' }) }),
      el('p', { class: 'text-[11px] text-stone-400', text: 'Inside you will see a link to invite others. Already have a code?' }),
      form,
    );
  }

  /** Remove or restore the chosen dungeon (admins only). */
  private moderation(d: DungeonSummary | undefined): HTMLElement | null {
    if (!this.catalog.isAdmin || !d || (!d.moderatedAt && !d.isValidated)) return null;
    const button = el('button', {
      class: 'mt-3 rounded-sm border border-red-800 bg-red-950/60 px-2 py-1 text-[11px] font-bold text-red-200 hover:bg-red-900/60 disabled:opacity-50',
      text: d.moderatedAt ? 'Restore (moderation)' : 'Remove (moderation)',
      onClick: () => {
        const reason = d.moderatedAt ? null : window.prompt(`Reason for removing “${d.title}” (its author will see it):`)?.trim();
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

  // ------------------------------------------------------------ list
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
      row('', CRYPT_NAME, 'Official · ideal to start with'),
      ...published.map((d) => row(d.id, d.title, `By ${d.ownerName ?? 'official'} · ${d.width}×${d.height} · ${clearsText(d)}`)),
    ];
    if (isAdmin && moderated.length > 0) {
      rows.push(el('div', { class: 'section-label pt-2', text: 'Removed by moderation' }));
      rows.push(...moderated.map((d) => row(d.id, d.title, `By ${d.ownerName ?? 'official'} · ${d.moderationReason ?? 'no reason given'}`)));
    }
    $('dungeon-list').replaceChildren(...rows);
  }
}
