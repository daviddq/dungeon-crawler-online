// Ajustes (⚙): gráficos, animaciones y teclas. Nada de esto hace falta para empezar a jugar.
import { controlsSummary, KEY_SCHEMES, loadKeyScheme, saveKeyScheme, type KeyScheme } from '../game/controls';
import type { Quality } from '../render/textures';
import { motionOn, setMotion } from '../ui/motion';
import { $, el, picker, wireDialog } from './dom';
import { loadQuality, saveQuality } from './prefs';

const QUALITIES: Record<Quality, { label: string; description: string }> = {
  high: { label: 'Alta', description: 'piedra con relieve real' },
  low: { label: 'Baja', description: 'para equipos modestos' },
};

const MOTION = {
  on: { label: 'Sí', description: 'nubes, vuelos y transiciones' },
  off: { label: 'No', description: 'mapa y menús quietos' },
};

const option = (o: { label: string; description: string }) => [
  el('span', { class: 'font-bold', text: o.label }),
  el('span', { class: 'text-[11px] text-stone-400', text: o.description }),
];

export function mountSettings(onQuality: (q: Quality) => void): void {
  const dialog = $<HTMLDialogElement>('settings-dialog');
  wireDialog(dialog);
  let quality = loadQuality();
  let scheme = loadKeyScheme();
  const render = () => {
    picker(
      $('quality-picker'),
      (Object.keys(QUALITIES) as Quality[]).map((value) => ({ value, content: option(QUALITIES[value]) })),
      quality,
      (q) => {
        if (q === quality) return;
        quality = q;
        saveQuality(q);
        onQuality(q);
        render();
      },
    );
    picker(
      $('motion-picker'),
      (['on', 'off'] as const).map((value) => ({ value, content: option(MOTION[value]) })),
      motionOn() ? 'on' : 'off',
      (v) => {
        setMotion(v === 'on');
        render();
      },
    );
    picker(
      $('scheme-picker'),
      (Object.keys(KEY_SCHEMES) as KeyScheme[]).map((value) => ({ value, content: option(KEY_SCHEMES[value]) })),
      scheme,
      (s) => {
        scheme = s;
        saveKeyScheme(s);
        render();
      },
    );
    $('controls-hint').textContent = `${controlsSummary(scheme)} · F o clic interactuar · 1-4 habilidades · Intro chat · M sonido`;
  };
  render();
  $('settings-btn').addEventListener('click', () => dialog.showModal());
}
