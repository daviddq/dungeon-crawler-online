// Compañeros simulados (solo modo offline) para visualizar el panel de grupo.
import { CLASSES, type CharacterClass } from '@dungeon/shared';
import type { PartyMember } from '../hud/Hud';

const MOCKS: { id: string; name: string; cls: CharacterClass; phase: number }[] = [
  { id: 'mock-1', name: 'Brunhild', cls: 'WARRIOR', phase: 0 },
  { id: 'mock-2', name: 'Elandor', cls: 'MAGE', phase: 2.1 },
  { id: 'mock-3', name: 'Sera', cls: 'CLERIC', phase: 4.2 },
];

export class MockParty {
  members(nowMs: number, count: number): PartyMember[] {
    const t = nowMs / 1000;
    return MOCKS.slice(0, Math.max(0, count)).map((m) => {
      const maxHp = CLASSES[m.cls].maxHp;
      // Vida que oscila suavemente para que el panel "respire".
      const hp = Math.round(maxHp * (0.62 + 0.33 * Math.sin(t * 0.35 + m.phase)));
      return {
        id: m.id,
        name: m.name,
        characterClass: m.cls,
        hp,
        maxHp,
        alive: true,
        blocking: Math.sin(t * 0.8 + m.phase) > 0.93,
        isMe: false,
        away: false,
        simulated: true,
      };
    });
  }
}
