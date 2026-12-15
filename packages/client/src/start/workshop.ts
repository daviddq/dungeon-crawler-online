// «Crear»: lo que solo interesa a quien hace mazmorras. El editor, la cuenta y
// las mazmorras propias, con su estado y su parcela.
import { ApiError, loadSession, type DungeonSummary } from '../net/api';
import { mountAccountWidget } from '../ui/account';
import type { Catalog } from './catalog';
import { $, el, wireDialog } from './dom';
import { params } from './prefs';

interface Callbacks {
  /** Jugar un borrador a solas: llegar a la salida lo publica. */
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
      // Puede haber cambiado algo en el editor, abierto en otra pestaña.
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
      el('div', { class: 'section-label', text: 'Tus mazmorras' }),
      mine.length > 0
        ? el('ul', { class: 'space-y-2' }, ...mine.map((d) => this.row(d)))
        : el('p', { class: 'text-sm text-stone-400', text: loading ? 'Cargando…' : 'Aún no has guardado ninguna. Empieza una en el editor.' }),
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
      state = `Retirada por moderación: ${d.moderationReason ?? 'sin motivo'}.`;
    } else if (!d.isValidated) {
      state = 'Borrador: llega tú a la salida para publicarla.';
      actions.push(action('Jugar y publicar', closeAnd(this.cb.onValidate)));
    } else if (d.tileX === null) {
      state = 'Publicada, pero sin parcela: no sale en el mapa.';
      actions.push(action('Elegir parcela', closeAnd(this.cb.onPickPlot)));
    } else {
      state = `Publicada en la parcela (${d.tileX}, ${d.tileY}).`;
      actions.push(
        action('Ver en el mapa', closeAnd(this.cb.onShow)),
        action('Cambiar de parcela', closeAnd(this.cb.onPickPlot)),
        action('Dejar la parcela', () => void this.leavePlot(d)),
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
    if (!window.confirm(`¿Dejar la parcela de «${d.title}»? Desaparecerá del mapa hasta que elijas otra.`)) return;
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
