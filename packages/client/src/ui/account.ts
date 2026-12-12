// Widget de cuenta (iniciar sesión / crear cuenta / salir), usado en la
// pantalla de inicio y en el editor.
import { ApiError, loadSession, type ApiClient } from '../net/api';

const INPUT = 'w-full rounded-sm border border-amber-900/60 bg-black/60 px-2 py-1.5 text-sm text-stone-100 outline-none focus:border-amber-500';
const BUTTON = 'rounded-sm border border-amber-700 bg-amber-900/50 px-3 py-1.5 text-xs font-bold tracking-wider text-amber-100 hover:bg-amber-800/60 disabled:opacity-50';

export function mountAccountWidget(container: HTMLElement, api: () => ApiClient): void {
  const render = () => {
    const session = loadSession();
    container.innerHTML = '';
    if (session) {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between gap-2 text-sm';
      row.innerHTML = `<span class="text-stone-300">Sesión: <b class="text-amber-200"></b></span>`;
      (row.querySelector('b') as HTMLElement).textContent = session.username;
      const out = document.createElement('button');
      out.className = BUTTON;
      out.textContent = 'Salir';
      out.addEventListener('click', () => void api().logout().catch(() => {}));
      row.appendChild(out);
      container.appendChild(row);
      return;
    }
    const form = document.createElement('form');
    form.className = 'grid grid-cols-2 gap-2';
    form.innerHTML = `
      <input name="username" autocomplete="username" placeholder="Usuario" maxlength="20" class="${INPUT}" />
      <input name="password" type="password" autocomplete="current-password" placeholder="Contraseña" maxlength="128" class="${INPUT}" />
      <button type="submit" data-action="login" class="${BUTTON}">Entrar</button>
      <button type="submit" data-action="register" class="${BUTTON}">Crear cuenta</button>
      <div data-role="msg" class="col-span-2 min-h-4 text-xs text-stone-400">Opcional para jugar; necesaria para crear mazmorras.</div>`;
    const msg = form.querySelector('[data-role=msg]') as HTMLElement;
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const submitter = (ev as SubmitEvent).submitter as HTMLButtonElement | null;
      const action = submitter?.dataset.action === 'register' ? 'register' : 'login';
      const data = new FormData(form);
      const username = String(data.get('username') ?? '').trim();
      const password = String(data.get('password') ?? '');
      form.querySelectorAll('button').forEach((b) => (b.disabled = true));
      msg.className = 'col-span-2 min-h-4 text-xs text-stone-400';
      msg.textContent = action === 'register' ? 'Creando cuenta…' : 'Entrando…';
      const call = action === 'register' ? api().register(username, password) : api().login(username, password);
      call.catch((err: unknown) => {
        form.querySelectorAll('button').forEach((b) => (b.disabled = false));
        msg.className = 'col-span-2 min-h-4 text-xs text-red-300';
        msg.textContent = err instanceof ApiError ? err.message : String(err);
      });
    });
    container.appendChild(form);
  };
  window.addEventListener('dungeon:session', render);
  render();
}
