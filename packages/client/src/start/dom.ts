// Utilidades mínimas de DOM para las pantallas de inicio.

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

interface Props {
  class?: string;
  text?: string;
  onClick?: () => void;
}

/** Crea un elemento. El texto va siempre por `textContent`: los títulos y nombres los escriben jugadores. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | null)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (props.class) e.className = props.class;
  if (props.text !== undefined) e.textContent = props.text;
  if (props.onClick) e.addEventListener('click', props.onClick);
  if (e instanceof HTMLButtonElement) e.type = 'button';
  for (const c of children) if (c) e.append(c);
  return e;
}

/** Botones de elección única (clase, gráficos, controles). */
export function picker<T extends string>(box: HTMLElement, options: { value: T; content: Node[] }[], current: T, onPick: (v: T) => void): void {
  box.replaceChildren(
    ...options.map((o) => {
      const b = el('button', { class: 'pick', onClick: () => onPick(o.value) }, ...o.content);
      b.dataset.active = String(o.value === current);
      b.setAttribute('aria-pressed', String(o.value === current));
      return b;
    }),
  );
}

/** Cierra un <dialog> con su botón ✕ o pulsando fuera (Escape ya lo hace el navegador). */
export function wireDialog(dialog: HTMLDialogElement): void {
  dialog.querySelector('[data-close]')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (ev) => {
    if (ev.target === dialog) dialog.close();
  });
}

/** Mensaje bajo los botones de jugar: hay uno en cada pantalla y todos dicen lo mismo. */
export function setStatus(text: string, tone: 'info' | 'error' = 'info'): void {
  for (const e of document.querySelectorAll<HTMLElement>('[data-role=start-status]')) {
    e.textContent = text;
    e.dataset.tone = tone;
  }
}
