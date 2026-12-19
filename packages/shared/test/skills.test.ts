import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLASSES,
  computeDamage,
  createRng,
  DungeonSimulation,
  INTERRUPT_MS,
  isFrontal,
  MAX_BLOCK_CHANCE,
  parseClientMessage,
  rollBlock,
  SKILL_IDS,
  SKILLS,
  type CharacterClass,
  type DungeonMapData,
  type Entity,
  type GameEvent,
  type SkillId,
} from '../src/index.ts';

/** 9x5 room with floor from (1,1) to (7,3). */
function room(extra: Partial<DungeonMapData> = {}): DungeonMapData {
  return {
    version: 1,
    name: 'Test Room',
    width: 9,
    height: 5,
    rows: ['#########', '#.......#', '#.......#', '#.......#', '#########'],
    spawn: { x: 1, y: 2, facing: 'E' },
    exit: { x: 7, y: 3 },
    ...extra,
  };
}

const enemy = (type: 'RAT' | 'OGRE' | 'SKELETON' | 'CULTIST', x: number, y = 2): Partial<DungeonMapData> => ({
  enemies: [{ id: 'e', type, x, y, facing: 'W' }],
});

/** Game with a player `p` of that class at (x, 2) facing east. */
function game(cls: CharacterClass, x: number, extra: Partial<DungeonMapData> = {}, rng = createRng(7)) {
  const s = new DungeonSimulation(room(extra), { rng, now: 0 });
  const p = s.addPlayer('p', 'Ana', cls);
  place(p, x, 2);
  s.drainEvents();
  return { s, p };
}

function place(e: Entity, x: number, y: number, facing: Entity['facing'] = 'E') {
  e.x = x;
  e.y = y;
  e.facing = facing;
}

const use = (s: DungeonSimulation, skill: SkillId, now = 1000, id = 'p'): GameEvent[] => {
  s.handleCommand(id, { type: 'SKILL', skill }, now);
  return s.drainEvents();
};

const has = (events: GameEvent[], type: GameEvent['type']) => events.some((e) => e.type === type);

test('each class has 4 skills: 3 of its own and the shared potion', () => {
  const own = Object.values(CLASSES).flatMap((c) => c.skills.slice(0, 3));
  assert.equal(new Set(own).size, 12, 'none is repeated across classes');
  for (const c of Object.values(CLASSES)) {
    assert.equal(c.skills[3], 'POTION');
    assert.equal(SKILLS[c.skills[1]].triggersGcd, false, 'the answer to a hit does not wait for the GCD');
  }
  for (const id of SKILL_IDS) assert.equal(SKILLS[id].id, id);
});

test('parseClientMessage accepts the new skills and rejects the old ones', () => {
  assert.deepEqual(parseClientMessage({ type: 'SKILL', skill: 'BLINK' }), { type: 'SKILL', skill: 'BLINK' });
  assert.equal(parseClientMessage({ type: 'SKILL', skill: 'BLOCK' }), null);
});

test('skills of another class cannot be used', () => {
  const { s, p } = game('WARRIOR', 2);
  assert.deepEqual(use(s, 'BLINK'), []);
  assert.equal(p.x, 2);
});

test('cooldowns (GCD and per-skill) are respected, and key 2 ignores the GCD', () => {
  const { s, p } = game('WARRIOR', 1);
  assert.ok(has(use(s, 'HEAVY_STRIKE', 1000), 'SKILL_USED'));
  assert.ok(p.cooldownUntil > 1000);
  assert.ok(!has(use(s, 'THROWN_AXE', 1100), 'SKILL_USED'), 'on GCD');
  assert.ok(has(use(s, 'CHARGE', 1100), 'SKILL_USED'), 'the charge does not wait for the GCD');
  assert.ok(!has(use(s, 'CHARGE', 3000), 'SKILL_USED'), 'on cooldown');
});

test('the charge advances to the enemy, hits it and interrupts its attack', () => {
  const { s, p } = game('WARRIOR', 2, enemy('OGRE', 5));
  const ogre = s.getEntity('e') as Entity;
  Object.assign(ogre.ai!, { state: 'WINDUP', targetId: 'p', windupStartedAt: 900, windupUntil: 2300 });
  const events = use(s, 'CHARGE');
  assert.deepEqual([p.x, p.y], [4, 2]);
  assert.ok(ogre.hp < ogre.maxHp);
  assert.ok(has(events, 'INTERRUPT'));
  assert.equal(ogre.ai?.state, 'CHASE');
  for (let t = 1050; t < 1000 + INTERRUPT_MS; t += 50) s.update(t);
  assert.ok(!has(s.drainEvents(), 'WINDUP'), 'it takes a while to wind up another strike');
  assert.equal(p.hp, p.maxHp);
});

test('the charge also interrupts an adjacent enemy, without moving', () => {
  const { s, p } = game('WARRIOR', 4, enemy('RAT', 5));
  Object.assign((s.getEntity('e') as Entity).ai!, { state: 'WINDUP', targetId: 'p', windupStartedAt: 900, windupUntil: 1450 });
  assert.ok(has(use(s, 'CHARGE'), 'INTERRUPT'));
  assert.equal(p.x, 4);
});

test('charging or stepping back against a wall does not spend the skill', () => {
  const w = game('WARRIOR', 7);
  assert.ok(!has(use(w.s, 'CHARGE'), 'SKILL_USED'));
  assert.equal(w.p.skillCooldowns.CHARGE, undefined);
  const r = game('RANGER', 1);
  assert.ok(!has(use(r.s, 'STEP_BACK'), 'SKILL_USED'));
  assert.equal(r.p.skillCooldowns.STEP_BACK, undefined);
});

test('the charge steps on the tiles it passes (plates and spikes)', () => {
  const { s, p } = game('WARRIOR', 2, {
    plates: [{ id: 'pl', x: 3, y: 2, targetId: 'd', mode: 'LATCH' }],
    doors: [{ id: 'd', x: 6, y: 1, lockedBy: ['pl'] }],
    traps: [{ x: 4, y: 2, type: 'SPIKES' }],
  });
  use(s, 'CHARGE');
  assert.equal(p.x, 4);
  assert.equal(s.triggers.pl, true);
  assert.ok(p.hp < p.maxHp);
});

test('step back retreats while facing forward and dodges a strike', () => {
  const { s, p } = game('RANGER', 4, enemy('SKELETON', 5));
  Object.assign((s.getEntity('e') as Entity).ai!, { state: 'WINDUP', targetId: 'p', windupStartedAt: 500, windupUntil: 1400 });
  use(s, 'STEP_BACK');
  assert.deepEqual([p.x, p.facing], [2, 'E']);
  s.update(1400);
  assert.ok(has(s.drainEvents(), 'MISS'));
  assert.equal(p.hp, p.maxHp);
});

test('blink jumps over an enemy', () => {
  const { s, p } = game('MAGE', 4, enemy('OGRE', 5));
  use(s, 'BLINK');
  assert.equal(p.x, 6);
});

test('blink does not cross pits, walls or closed doors, and falls short if needed', () => {
  const pit = game('MAGE', 3, { rows: ['#########', '#.......#', '#...O...#', '#.......#', '#########'] });
  assert.ok(!has(use(pit.s, 'BLINK'), 'SKILL_USED'));
  assert.equal(pit.p.x, 3);
  const door = game('MAGE', 3, { doors: [{ id: 'd', x: 4, y: 2 }] });
  use(door.s, 'BLINK');
  assert.equal(door.p.x, 3);
  const short = game('MAGE', 6);
  use(short.s, 'BLINK');
  assert.equal(short.p.x, 7);
});

test('blink releases the HOLD plate that was being pressed', () => {
  const { s, p } = game('MAGE', 1, {
    plates: [{ id: 'pl', x: 2, y: 2, targetId: 'd', mode: 'HOLD' }],
    doors: [{ id: 'd', x: 6, y: 1, lockedBy: ['pl'] }],
  });
  s.handleCommand('p', { type: 'MOVE', dir: 'FORWARD' }, 500);
  assert.equal(s.triggers.pl, true);
  use(s, 'BLINK');
  assert.equal(p.x, 4);
  assert.equal(s.triggers.pl, false);
});

test('the blessing protects the nearby party and expires', () => {
  const { s, p } = game('CLERIC', 4);
  const near = s.addPlayer('near', 'Bea', 'MAGE');
  const far = s.addPlayer('far', 'Carlos', 'MAGE');
  place(near, 2, 2);
  place(far, 1, 1);
  use(s, 'BLESSING');
  assert.ok(p.wardUntil > 1000 && near.wardUntil > 1000);
  assert.equal(far.wardUntil, 0);

  const hit = (at: number) => {
    const foe = { ...p, id: 'foe', x: 3, y: 2, stats: { ...p.stats, attack: 0 } };
    s.update(at);
    s.drainEvents();
    s.dealDamage(foe, near, 30, 'MELEE');
    const ev = s.drainEvents().find((e) => e.type === 'DAMAGE');
    assert.ok(ev?.type === 'DAMAGE');
    return ev;
  };
  const during = hit(1500);
  const after = hit(1000 + (SKILLS.BLESSING.durationMs ?? 0) + 50);
  assert.equal(during.warded, true);
  assert.equal(after.warded, undefined);
  assert.ok(during.amount < after.amount / 1.8);
});

test('holy light heals the wounded, passes through the healthy and damages the enemy', () => {
  const { s } = game('CLERIC', 1, enemy('OGRE', 5));
  const ogre = s.getEntity('e') as Entity;
  const ally = s.addPlayer('b', 'Bea', 'WARRIOR');
  place(ally, 3, 2);
  s.drainEvents();
  ally.hp = 50;
  const heal = use(s, 'HOLY_LIGHT', 1000).find((e) => e.type === 'HEAL');
  assert.deepEqual(heal, { type: 'HEAL', targetId: 'b', sourceId: 'p', amount: 25 });
  assert.equal(ally.hp, 75);
  assert.equal(ogre.hp, ogre.maxHp);
  ally.hp = ally.maxHp;
  use(s, 'HOLY_LIGHT', 9000);
  assert.ok(ogre.hp < ogre.maxHp);
});

test('projectile reach depends on the class', () => {
  const ranger = game('RANGER', 1, enemy('OGRE', 7));
  use(ranger.s, 'LONG_SHOT');
  assert.ok((ranger.s.getEntity('e') as Entity).hp < 170);
  const warrior = game('WARRIOR', 1, enemy('OGRE', 7));
  use(warrior.s, 'THROWN_AXE');
  assert.equal((warrior.s.getEntity('e') as Entity).hp, 170);
});

test('passive block only stops frontal hits, with a cap', () => {
  const { p } = game('WARRIOR', 4);
  assert.ok(isFrontal(p, { x: 5, y: 2 }));
  assert.ok(isFrontal(p, { x: 7, y: 2 }), 'a distant ray too');
  for (const from of [{ x: 3, y: 2 }, { x: 4, y: 1 }, { x: 4, y: 3 }]) assert.ok(!isFrontal(p, from));
  assert.ok(rollBlock(p, { x: 5, y: 2 }, () => 0.24));
  assert.ok(!rollBlock(p, { x: 5, y: 2 }, () => 0.25));
  assert.ok(!rollBlock(p, { x: 3, y: 2 }, () => 0), 'never from behind');
  p.stats.block = 90;
  assert.ok(!rollBlock(p, { x: 5, y: 2 }, () => MAX_BLOCK_CHANCE / 100));
  const mage = game('MAGE', 4).p;
  assert.ok(!rollBlock(mage, { x: 5, y: 2 }, () => 0), 'no shield, no block');
});

test('a blocked hit does 70% less damage and is flagged as blocked', () => {
  // First roll: the block (0 = blocks). Second: the damage variance.
  const { s, p } = game('WARRIOR', 4, enemy('OGRE', 5), () => 0);
  s.dealDamage(s.getEntity('e') as Entity, p, 30, 'MELEE');
  const ev = s.drainEvents().find((e) => e.type === 'DAMAGE');
  assert.ok(ev?.type === 'DAMAGE');
  assert.equal(ev.blocked, true);
  const full = { power: 30, attack: 10, defense: 4, rng: () => 0 };
  assert.equal(ev.amount, computeDamage({ ...full, mitigation: 0.7 }));
  assert.ok(ev.amount < computeDamage({ ...full, mitigation: 0 }) / 3);
});
