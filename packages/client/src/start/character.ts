// Who you play: name and class. The same form appears on the welcome screen and
// when clicking the character on the map.
import { CLASSES, type CharacterClass } from '@dungeon/shared';
import type { JoinRequest } from '../net/connection';
import { el, picker } from './dom';

export const CLASS_ICONS: Record<CharacterClass, string> = { WARRIOR: '⚔️', MAGE: '🔮', RANGER: '🏹', CLERIC: '✝️' };

/** What to expect from each class, based on its numbers and skills (shared/combat.ts). */
const CLASS_HINTS: Record<CharacterClass, string> = {
  WARRIOR: 'Tanks and interrupts',
  MAGE: 'Hits hard, fragile',
  RANGER: 'Agile, ranged',
  CLERIC: 'Heals and protects',
};

let seq = 0;

export class CharacterForm {
  private readonly input: HTMLInputElement;
  private readonly classes = el('div', { class: 'grid grid-cols-2 gap-2 sm:grid-cols-4' });
  private cls: CharacterClass = 'WARRIOR';

  constructor(box: HTMLElement) {
    this.input = el('input', { class: 'field mb-4' });
    this.input.id = `character-name-${++seq}`;
    this.input.maxLength = 20;
    this.input.autocomplete = 'off';
    const label = el('label', { class: 'section-label', text: 'Name' });
    label.htmlFor = this.input.id;
    box.append(label, this.input, el('div', { class: 'section-label', text: 'Class' }), this.classes);
  }

  get value(): JoinRequest {
    return { name: this.input.value.trim() || 'Adventurer', characterClass: this.cls };
  }

  set value(c: JoinRequest) {
    this.input.value = c.name;
    this.cls = c.characterClass;
    this.renderClasses();
  }

  private renderClasses(): void {
    const options = (Object.keys(CLASSES) as CharacterClass[]).map((value) => ({
      value,
      content: [
        el('span', { class: 'text-2xl', text: CLASS_ICONS[value] }),
        el('span', { class: 'mt-1 font-bold', text: CLASSES[value].label }),
        el('span', { class: 'text-center text-[11px] text-stone-400', text: CLASS_HINTS[value] }),
      ],
    }));
    picker(this.classes, options, this.cls, (v) => {
      this.cls = v;
      this.renderClasses();
    });
  }
}
