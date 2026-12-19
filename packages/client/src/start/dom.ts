// Minimal DOM helpers for the start screens.

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

interface Props {
  class?: string;
  text?: string;
  onClick?: () => void;
}

/** Creates an element. Text always goes through `textContent`: titles and names are written by players. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | null)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (props.class) e.className = props.class;
  if (props.text !== undefined) e.textContent = props.text;
  if (props.onClick) e.addEventListener('click', props.onClick);
  if (e instanceof HTMLButtonElement) e.type = 'button';
  for (const c of children) if (c) e.append(c);
  return e;
}

/** Single-choice buttons (class, graphics, controls). */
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

/** Closes a <dialog> with its ✕ button or by clicking outside (Escape is already handled by the browser). */
export function wireDialog(dialog: HTMLDialogElement): void {
  dialog.querySelector('[data-close]')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (ev) => {
    if (ev.target === dialog) dialog.close();
  });
}

/** Message under the play buttons: there is one on each screen and they all say the same thing. */
export function setStatus(text: string, tone: 'info' | 'error' = 'info'): void {
  for (const e of document.querySelectorAll<HTMLElement>('[data-role=start-status]')) {
    e.textContent = text;
    e.dataset.tone = tone;
  }
}
