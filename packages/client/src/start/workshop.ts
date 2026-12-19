// “Create”: what only matters to someone making dungeons. The editor, the
// account and your own dungeons, with their status and plot.
import { ApiError, loadSession, type DungeonSummary } from '../net/api';
import { mountAccountWidget } from '../ui/account';
import type { Catalog } from './catalog';
import { $, el, wireDialog } from './dom';
import { params } from './prefs';

interface Callbacks {
  /** Play a draft solo: reaching the exit publishes it. */
  onValidate(id: string): void;
  onShow(id: string): void;
  onPickPlot(id: string): void;
}

export class Workshop {
  private readonly dialog = $<HTMLDialogElement>('workshop-dialog');

  constructor(
    private readonly catalog: Catalog,
    private readonly cb: Callbacks,
  ) {
    wireDialog(this.dialog);
    mountAccountWidget($('account-box'), () => catalog.api);
    const server = params.get('server');
    $<HTMLAnchorElement>('editor-link').href = `editor.html${server ? `?server=${encodeURIComponent(server)}` : ''}`;
    $('workshop-btn').addEventListener('click', () => {
      this.say('');
      this.dialog.showModal();
      // Something may have changed in the editor, open in another tab.
      void this.catalog.refresh();
    });
  }

  render(): void {
    const box = $('my-dungeons');
    const session = loadSession();
    box.hidden = !session;
    if (!session) return;
    const { mine, loading } = this.catalog;
    box.replaceChildren(
      el('div', { class: 'section-label', text: 'Your dungeons' }),
      mine.length > 0
        ? el('ul', { class: 'space-y-2' }, ...mine.map((d) => this.row(d)))
        : el('p', { class: 'text-sm text-stone-400', text: loading ? 'Loading…' : 'You have not saved any yet. Start one in the editor.' }),
    );
  }

  private row(d: DungeonSummary): HTMLElement {
    const closeAnd = (then: (id: string) => void) => () => {
      this.dialog.close();
      then(d.id);
    };
    const action = (text: string, onClick: () => void) => el('button', { class: 'small-btn', text, onClick });
    const actions: HTMLElement[] = [];
    let state: string;
    if (d.moderatedAt) {
      state = `Removed by moderation: ${d.moderationReason ?? 'no reason given'}.`;
    } else if (!d.isValidated) {
      state = 'Draft: reach the exit yourself to publish it.';
      actions.push(action('Play and publish', closeAnd(this.cb.onValidate)));
    } else if (d.tileX === null) {
      state = 'Published, but without a plot: it does not appear on the map.';
      actions.push(action('Pick a plot', closeAnd(this.cb.onPickPlot)));
    } else {
      state = `Published on plot (${d.tileX}, ${d.tileY}).`;
      actions.push(
        action('View on map', closeAnd(this.cb.onShow)),
        action('Change plot', closeAnd(this.cb.onPickPlot)),
        action('Leave plot', () => void this.leavePlot(d)),
      );
    }
    return el(
      'li',
      { class: 'rounded-sm border border-amber-900/50 bg-black/40 p-2' },
      el('div', { class: 'truncate font-bold text-amber-100', text: d.title }),
      el('div', { class: 'text-xs text-stone-400', text: state }),
      actions.length > 0 ? el('div', { class: 'mt-2 flex flex-wrap gap-2' }, ...actions) : null,
    );
  }

  private async leavePlot(d: DungeonSummary): Promise<void> {
    if (!window.confirm(`Leave the plot of “${d.title}”? It will disappear from the map until you pick another.`)) return;
    try {
      await this.catalog.api.clearPlot(d.id);
      this.say('');
    } catch (err) {
      this.say(err instanceof ApiError ? err.message : String(err));
    }
    await this.catalog.refresh();
  }

  private say(error: string): void {
    $('workshop-error').textContent = error;
  }
}
