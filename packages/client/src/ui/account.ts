// Account widget (sign in / create account / sign out / manage the
// account), used on the start screen and in the editor.
import { ApiError, loadSession, type ApiClient } from '../net/api';

const INPUT = 'w-full rounded-sm border border-amber-900/60 bg-black/60 px-2 py-1.5 text-sm text-stone-100 outline-none focus:border-amber-500';
const BUTTON = 'rounded-sm border border-amber-700 bg-amber-900/50 px-3 py-1.5 text-xs font-bold tracking-wider text-amber-100 hover:bg-amber-800/60 disabled:opacity-50';
const DANGER = 'rounded-sm border border-red-800 bg-red-950/60 px-3 py-1.5 text-xs font-bold tracking-wider text-red-200 hover:bg-red-900/60 disabled:opacity-50';
const MSG = 'min-h-4 text-xs';

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : String(err));

/** Form with a status message and buttons that are disabled while it works. */
function asyncForm(form: HTMLFormElement, msg: HTMLElement, run: (data: FormData) => Promise<string | null>): void {
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const buttons = form.querySelectorAll('button');
    buttons.forEach((b) => (b.disabled = true));
    msg.className = `${MSG} text-stone-400`;
    msg.textContent = 'One moment…';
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

/** `done(text)`: the action finished; the widget closes and shows the text. */
function manageAccountPanel(api: () => ApiClient, done: (text: string) => void): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'mt-2 space-y-3 rounded-sm border border-amber-900/40 bg-black/30 p-2';

  const pw = document.createElement('form');
  pw.className = 'grid grid-cols-2 gap-2';
  pw.innerHTML = `
    <div class="col-span-2 text-[11px] uppercase tracking-widest text-amber-200/70">Change password</div>
    <input name="current" type="password" autocomplete="current-password" placeholder="Current password" maxlength="128" required class="col-span-2 ${INPUT}" />
    <input name="next" type="password" autocomplete="new-password" placeholder="New" maxlength="128" required class="${INPUT}" />
    <input name="repeat" type="password" autocomplete="new-password" placeholder="Repeat the new one" maxlength="128" required class="${INPUT}" />
    <button type="submit" class="col-span-2 ${BUTTON}">Change password</button>
    <div data-role="msg" class="col-span-2 ${MSG} text-stone-500">Signs you out on your other devices.</div>`;
  asyncForm(pw, pw.querySelector('[data-role=msg]') as HTMLElement, async (data) => {
    const next = String(data.get('next') ?? '');
    if (next !== String(data.get('repeat') ?? '')) throw new Error('The two new passwords do not match.');
    await api().changePassword(String(data.get('current') ?? ''), next);
    done('Password changed. Your other sessions have been closed.');
    return null;
  });

  const del = document.createElement('form');
  del.className = 'grid grid-cols-2 gap-2';
  del.innerHTML = `
    <div class="col-span-2 text-[11px] uppercase tracking-widest text-red-300/80">Delete account</div>
    <input name="password" type="password" autocomplete="current-password" placeholder="Password" maxlength="128" required class="${INPUT}" />
    <button type="submit" class="${DANGER}">Delete account</button>
    <div data-role="msg" class="col-span-2 ${MSG} text-stone-500">All your dungeons are deleted too. This cannot be undone.</div>`;
  asyncForm(del, del.querySelector('[data-role=msg]') as HTMLElement, async (data) => {
    const session = loadSession();
    if (!window.confirm(`Delete the account “${session?.username ?? ''}” and all its dungeons? This cannot be undone.`)) return null;
    await api().deleteAccount(String(data.get('password') ?? ''));
    done('Account deleted.');
    return null;
  });

  panel.append(pw, del);
  return panel;
}

export function mountAccountWidget(container: HTMLElement, api: () => ApiClient): void {
  let managing = false;
  /** Notice after changing the password or deleting the account; shown once. */
  let notice: string | null = null;
  const render = () => {
    const session = loadSession();
    container.innerHTML = '';
    if (session) {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between gap-2 text-sm';
      row.innerHTML = `<span class="text-stone-300">Signed in: <b class="text-amber-200"></b></span><span class="flex gap-2"></span>`;
      (row.querySelector('b') as HTMLElement).textContent = session.username;
      const buttons = row.querySelector('span:last-child') as HTMLElement;
      const manage = document.createElement('button');
      manage.className = BUTTON;
      manage.textContent = managing ? 'Close' : 'Account';
      manage.addEventListener('click', () => {
        managing = !managing;
        render();
      });
      const out = document.createElement('button');
      out.className = BUTTON;
      out.textContent = 'Sign out';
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
      <input name="username" autocomplete="username" placeholder="Username" maxlength="20" class="${INPUT}" />
      <input name="password" type="password" autocomplete="current-password" placeholder="Password" maxlength="128" class="${INPUT}" />
      <button type="submit" data-action="login" class="${BUTTON}">Sign in</button>
      <button type="submit" data-action="register" class="${BUTTON}">Create account</button>
      <div data-role="msg" class="col-span-2 min-h-4 text-xs text-stone-400">Optional to play; required to create dungeons.</div>`;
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
      msg.textContent = action === 'register' ? 'Creating account…' : 'Signing in…';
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
