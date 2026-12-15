// Widget de cuenta (iniciar sesión / crear cuenta / salir / gestionar la
// cuenta), usado en la pantalla de inicio y en el editor.
import { ApiError, loadSession, type ApiClient } from '../net/api';

const INPUT = 'w-full rounded-sm border border-amber-900/60 bg-black/60 px-2 py-1.5 text-sm text-stone-100 outline-none focus:border-amber-500';
const BUTTON = 'rounded-sm border border-amber-700 bg-amber-900/50 px-3 py-1.5 text-xs font-bold tracking-wider text-amber-100 hover:bg-amber-800/60 disabled:opacity-50';
const DANGER = 'rounded-sm border border-red-800 bg-red-950/60 px-3 py-1.5 text-xs font-bold tracking-wider text-red-200 hover:bg-red-900/60 disabled:opacity-50';
const MSG = 'min-h-4 text-xs';

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : String(err));

/** Formulario con mensaje de estado y botones que se desactivan mientras trabaja. */
function asyncForm(form: HTMLFormElement, msg: HTMLElement, run: (data: FormData) => Promise<string | null>): void {
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const buttons = form.querySelectorAll('button');
    buttons.forEach((b) => (b.disabled = true));
    msg.className = `${MSG} text-stone-400`;
    msg.textContent = 'Un momento…';
    run(new FormData(form))
      .then((ok) => {
        msg.className = `${MSG} text-emerald-300`;
        msg.textContent = ok ?? '';
        form.reset();
      })
      .catch((err: unknown) => {
        msg.className = `${MSG} text-red-300`;
        msg.textContent = errorText(err);
      })
      .finally(() => buttons.forEach((b) => (b.disabled = false)));
  });
}

/** `done(text)`: la acción terminó; el widget se cierra y muestra el texto. */
function manageAccountPanel(api: () => ApiClient, done: (text: string) => void): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'mt-2 space-y-3 rounded-sm border border-amber-900/40 bg-black/30 p-2';

  const pw = document.createElement('form');
  pw.className = 'grid grid-cols-2 gap-2';
  pw.innerHTML = `
    <div class="col-span-2 text-[11px] uppercase tracking-widest text-amber-200/70">Cambiar contraseña</div>
    <input name="current" type="password" autocomplete="current-password" placeholder="Contraseña actual" maxlength="128" required class="col-span-2 ${INPUT}" />
    <input name="next" type="password" autocomplete="new-password" placeholder="Nueva" maxlength="128" required class="${INPUT}" />
    <input name="repeat" type="password" autocomplete="new-password" placeholder="Repite la nueva" maxlength="128" required class="${INPUT}" />
    <button type="submit" class="col-span-2 ${BUTTON}">Cambiar contraseña</button>
    <div data-role="msg" class="col-span-2 ${MSG} text-stone-500">Cierra la sesión en tus otros dispositivos.</div>`;
  asyncForm(pw, pw.querySelector('[data-role=msg]') as HTMLElement, async (data) => {
    const next = String(data.get('next') ?? '');
    if (next !== String(data.get('repeat') ?? '')) throw new Error('Las dos contraseñas nuevas no coinciden.');
    await api().changePassword(String(data.get('current') ?? ''), next);
    done('Contraseña cambiada. Las demás sesiones se han cerrado.');
    return null;
  });

  const del = document.createElement('form');
  del.className = 'grid grid-cols-2 gap-2';
  del.innerHTML = `
    <div class="col-span-2 text-[11px] uppercase tracking-widest text-red-300/80">Borrar la cuenta</div>
    <input name="password" type="password" autocomplete="current-password" placeholder="Contraseña" maxlength="128" required class="${INPUT}" />
    <button type="submit" class="${DANGER}">Borrar cuenta</button>
    <div data-role="msg" class="col-span-2 ${MSG} text-stone-500">Se borran también todas tus mazmorras. No se puede deshacer.</div>`;
  asyncForm(del, del.querySelector('[data-role=msg]') as HTMLElement, async (data) => {
    const session = loadSession();
    if (!window.confirm(`¿Borrar la cuenta «${session?.username ?? ''}» y todas sus mazmorras? No se puede deshacer.`)) return null;
    await api().deleteAccount(String(data.get('password') ?? ''));
    done('Cuenta borrada.');
    return null;
  });

  panel.append(pw, del);
  return panel;
}

export function mountAccountWidget(container: HTMLElement, api: () => ApiClient): void {
  let managing = false;
  /** Aviso tras cambiar la contraseña o borrar la cuenta; se muestra una vez. */
  let notice: string | null = null;
  const render = () => {
    const session = loadSession();
    container.innerHTML = '';
    if (session) {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between gap-2 text-sm';
      row.innerHTML = `<span class="text-stone-300">Sesión: <b class="text-amber-200"></b></span><span class="flex gap-2"></span>`;
      (row.querySelector('b') as HTMLElement).textContent = session.username;
      const buttons = row.querySelector('span:last-child') as HTMLElement;
      const manage = document.createElement('button');
      manage.className = BUTTON;
      manage.textContent = managing ? 'Cerrar' : 'Cuenta';
      manage.addEventListener('click', () => {
        managing = !managing;
        render();
      });
      const out = document.createElement('button');
      out.className = BUTTON;
      out.textContent = 'Salir';
      out.addEventListener('click', () => void api().logout().catch(() => {}));
      buttons.append(manage, out);
      container.appendChild(row);
      if (managing) container.appendChild(manageAccountPanel(api, finish));
      showNotice();
      return;
    }
    managing = false;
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
        msg.textContent = errorText(err);
      });
    });
    container.appendChild(form);
    showNotice();
  };
  const showNotice = () => {
    if (!notice) return;
    const el = document.createElement('div');
    el.className = `mt-1 ${MSG} text-emerald-300`;
    el.textContent = notice;
    notice = null;
    container.appendChild(el);
  };
  const finish = (text: string) => {
    managing = false;
    notice = text;
    render();
  };
  window.addEventListener('dungeon:session', render);
  render();
}
