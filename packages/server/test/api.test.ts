import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { generateWorld, OFFICIAL_CRYPT_TILE, TEST_DUNGEON, WORLD_SIZE } from '@dungeon/shared';
import { createApi } from '../src/api.ts';
import { hashPassword, verifyPassword } from '../src/auth.ts';
import { connectPglite, type Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrations.ts';
import { Repository } from '../src/db/repository.ts';
import { RoomManager } from '../src/RoomManager.ts';

let db: Db;
let repo: Repository;
let server: Server;
let base = '';
const moderated: string[] = [];

before(async () => {
  db = await connectPglite();
  assert.deepEqual(await migrate(db), [1, 2]);
  assert.deepEqual(await migrate(db), [], 'las migraciones son idempotentes');
  repo = new Repository(db);
  assert.equal(await repo.seedWorld(generateWorld()), true);
  assert.equal(await repo.seedWorld(generateWorld()), false, 'solo se siembra una vez');
  const api = createApi(repo, {
    corsOrigins: ['*'],
    authAttemptsPerMinute: 1000,
    adminAccounts: ['Moderadora'],
    onDungeonModerated: (id) => moderated.push(id),
  });
  server = createServer((req, res) => void api(req, res).then((h) => h || res.writeHead(404).end()));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await db.close();
});

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

const register = async (username: string) => {
  const r = await call('POST', '/api/auth/register', { username, password: 'contraseña-segura' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.token as string;
};

test('scrypt: verifica la contraseña correcta y rechaza otra', async () => {
  const h = await hashPassword('hunter22hunter');
  assert.ok(h.startsWith('scrypt$'));
  assert.equal(await verifyPassword('hunter22hunter', h), true);
  assert.equal(await verifyPassword('otra-cosa', h), false);
});

test('registro, login, /me y logout', async () => {
  const token = await register('Ana');
  assert.equal((await call('POST', '/api/auth/register', { username: 'ana', password: 'xxxxxxxx' })).status, 409, 'usuario único sin distinguir mayúsculas');
  assert.equal((await call('POST', '/api/auth/register', { username: 'a', password: 'xxxxxxxx' })).status, 400);
  assert.equal((await call('POST', '/api/auth/login', { username: 'ana', password: 'mal' })).status, 401);
  const login = await call('POST', '/api/auth/login', { username: 'ANA', password: 'contraseña-segura' });
  assert.equal(login.status, 200);
  assert.equal((await call('GET', '/api/me', undefined, token)).body.account.username, 'Ana');
  assert.equal((await call('POST', '/api/auth/logout', {}, token)).status, 200);
  assert.equal((await call('GET', '/api/me', undefined, token)).status, 401);
});

test('cambiar la contraseña exige la actual y cierra las demás sesiones', async () => {
  const token = await register('Eva');
  const other = (await call('POST', '/api/auth/login', { username: 'eva', password: 'contraseña-segura' })).body.token as string;

  assert.equal((await call('POST', '/api/auth/password', { currentPassword: 'contraseña-segura', newPassword: 'nueva-clave-1' })).status, 401);
  assert.equal((await call('POST', '/api/auth/password', { currentPassword: 'mal', newPassword: 'nueva-clave-1' }, token)).status, 403);
  assert.equal((await call('POST', '/api/auth/password', { currentPassword: 'contraseña-segura', newPassword: 'corta' }, token)).status, 400);

  const changed = await call('POST', '/api/auth/password', { currentPassword: 'contraseña-segura', newPassword: 'nueva-clave-1' }, token);
  assert.equal(changed.status, 200);
  assert.equal(changed.body.account.username, 'Eva');
  const fresh = changed.body.token as string;
  assert.notEqual(fresh, token);
  assert.equal((await call('GET', '/api/me', undefined, token)).status, 401, 'la sesión de antes se cierra');
  assert.equal((await call('GET', '/api/me', undefined, other)).status, 401, 'y la de otros dispositivos');
  assert.equal((await call('GET', '/api/me', undefined, fresh)).status, 200);
  assert.equal((await call('POST', '/api/auth/login', { username: 'eva', password: 'contraseña-segura' })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { username: 'eva', password: 'nueva-clave-1' })).status, 200);
});

test('borrar la cuenta exige la contraseña y se lleva sus mazmorras', async () => {
  const token = await register('Fede');
  const d = (await call('POST', '/api/dungeons', { map: { ...TEST_DUNGEON, name: 'Cripta de Fede' } }, token)).body.dungeon;
  assert.equal((await call('DELETE', '/api/me', { password: 'contraseña-segura' })).status, 401);
  assert.equal((await call('DELETE', '/api/me', { password: 'otra-cosa' }, token)).status, 403);
  assert.equal((await call('GET', '/api/me', undefined, token)).status, 200, 'sigue viva tras el intento fallido');

  assert.equal((await call('DELETE', '/api/me', { password: 'contraseña-segura' }, token)).status, 200);
  assert.equal((await call('GET', '/api/me', undefined, token)).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { username: 'Fede', password: 'contraseña-segura' })).status, 401);
  assert.equal(await repo.getDungeon(d.id), null);
  // El nombre queda libre.
  await register('fede');
});

test('mazmorras: crear, permisos, validar y despublicar al editar', async () => {
  const owner = await register('Bea');
  const other = await register('Carlos');
  const map = { ...structuredClone(TEST_DUNGEON), name: 'Cripta de Bea', extra: 'basura' };

  assert.equal((await call('POST', '/api/dungeons', { map })).status, 401);
  const broken = await call('POST', '/api/dungeons', { map: { ...map, exit: { x: 0, y: 0 } } }, owner);
  assert.equal(broken.status, 422);
  assert.ok(Array.isArray(broken.body.issues));

  const created = await call('POST', '/api/dungeons', { map }, owner);
  assert.equal(created.status, 201);
  const d = created.body.dungeon;
  assert.equal(d.isValidated, false);
  assert.equal(d.map.extra, undefined, 'los campos desconocidos se descartan');

  // Borrador: invisible para otros y fuera de la lista pública.
  assert.equal((await call('GET', `/api/dungeons/${d.id}`, undefined, other)).status, 404);
  assert.equal((await call('GET', `/api/dungeons/${d.id}`, undefined, owner)).status, 200);
  assert.equal((await call('GET', '/api/dungeons')).body.dungeons.length, 0);
  assert.equal((await call('PUT', `/api/dungeons/${d.id}`, { map }, other)).status, 404);

  // Validación ligada a la revisión jugada.
  assert.equal(await repo.markValidated(d.id, d.revision + 1), false);
  assert.equal(await repo.markValidated(d.id, d.revision), true);
  const published = await call('GET', '/api/dungeons');
  assert.equal(published.body.dungeons.length, 1);
  assert.equal(published.body.dungeons[0].ownerName, 'Bea');

  // Editar el mapa sube la revisión y la despublica; cambiar nada no.
  const same = await call('PUT', `/api/dungeons/${d.id}`, { map }, owner);
  assert.equal(same.body.dungeon.isValidated, true);
  const edited = await call('PUT', `/api/dungeons/${d.id}`, { map: { ...map, rows: map.rows.map((r, y) => (y === 1 ? '#.##.......#' : r)) } }, owner);
  assert.equal(edited.status, 200);
  assert.equal(edited.body.dungeon.revision, d.revision + 1);
  assert.equal(edited.body.dungeon.isValidated, false);

  assert.equal((await call('DELETE', `/api/dungeons/${d.id}`, undefined, other)).status, 404);
  assert.equal((await call('DELETE', `/api/dungeons/${d.id}`, undefined, owner)).status, 200);
});

test('salas: borradores solo para su autor; publicadas para todos', async () => {
  const token = await register('Dani');
  const account = (await call('GET', '/api/me', undefined, token)).body.account;
  const d = (await call('POST', '/api/dungeons', { map: { ...TEST_DUNGEON, name: 'Sala de Dani' } }, token)).body.dungeon;
  const rooms = new RoomManager(repo, 4);

  assert.deepEqual(await rooms.open(d.id, null), { error: 'Esa mazmorra aún no está publicada.' });
  const draft = await rooms.open(d.id, account);
  assert.ok(!('error' in draft));
  assert.equal(draft.info.validationRun, true);

  await repo.markValidated(d.id, d.revision);
  const pub = await rooms.open(d.id, null);
  assert.ok(!('error' in pub));
  assert.equal(pub.info.validationRun, false);
  assert.deepEqual(await rooms.open('00000000-0000-0000-0000-000000000000', null), { error: 'Esa mazmorra no existe.' });
});

test('moderación: solo un administrador retira y restaura; una retirada no se lista ni se juega', async () => {
  const owner = await register('Gala');
  const player = await register('Hugo');
  const admin = await register('moderadora'); // ADMIN_ACCOUNTS no distingue mayúsculas
  assert.equal((await call('GET', '/api/me', undefined, admin)).body.isAdmin, true);
  assert.equal((await call('GET', '/api/me', undefined, player)).body.isAdmin, false);

  const d = (await call('POST', '/api/dungeons', { map: { ...TEST_DUNGEON, name: 'Cripta de Gala' } }, owner)).body.dungeon;
  await repo.markValidated(d.id, d.revision);
  const listed = async () => (await call('GET', '/api/dungeons')).body.dungeons.some((x: { id: string }) => x.id === d.id);
  assert.equal(await listed(), true);

  const unpublish = (token?: string, reason: unknown = 'Contenido ofensivo') =>
    call('POST', `/api/admin/dungeons/${d.id}/unpublish`, { reason }, token);
  assert.equal((await unpublish()).status, 401);
  assert.equal((await unpublish(owner)).status, 403, 'ni siquiera su autor');
  assert.equal((await unpublish(admin, '   ')).status, 400, 'hace falta un motivo');
  assert.equal((await unpublish(admin, 'x'.repeat(201))).status, 400);
  assert.equal((await call('POST', '/api/admin/dungeons/00000000-0000-0000-0000-000000000000/unpublish', { reason: 'x' }, admin)).status, 404);

  const res = await unpublish(admin);
  assert.equal(res.status, 200);
  assert.equal(res.body.dungeon.moderationReason, 'Contenido ofensivo');
  assert.ok(res.body.dungeon.moderatedAt);
  assert.deepEqual(moderated, [d.id], 'avisa para cerrar sus salas');

  assert.equal(await listed(), false);
  assert.equal((await call('GET', `/api/dungeons/${d.id}`, undefined, player)).status, 404);
  assert.equal((await call('GET', `/api/dungeons/${d.id}`, undefined, owner)).status, 200, 'su autor la sigue viendo');
  const mine = (await call('GET', '/api/dungeons/mine', undefined, owner)).body.dungeons;
  assert.equal(mine.find((x: { id: string }) => x.id === d.id).moderationReason, 'Contenido ofensivo');
  assert.equal((await call('GET', '/api/admin/dungeons', undefined, player)).status, 403);
  assert.deepEqual((await call('GET', '/api/admin/dungeons', undefined, admin)).body.dungeons.map((x: { id: string }) => x.id), [d.id]);

  const rooms = new RoomManager(repo, 4);
  const ownerAccount = (await call('GET', '/api/me', undefined, owner)).body.account;
  assert.deepEqual(await rooms.open(d.id, null), { error: 'Esa mazmorra ha sido retirada por moderación.' });
  assert.deepEqual(await rooms.open(d.id, ownerAccount), { error: 'Esa mazmorra ha sido retirada por moderación.' });

  assert.equal((await call('POST', `/api/admin/dungeons/${d.id}/restore`, {}, player)).status, 403);
  const restored = await call('POST', `/api/admin/dungeons/${d.id}/restore`, {}, admin);
  assert.equal(restored.status, 200);
  assert.equal(restored.body.dungeon.moderatedAt, null);
  assert.equal(await listed(), true, 'vuelve publicada: seguía validada');
  assert.ok(!('error' in (await rooms.open(d.id, null))));
});

/** Parcelas del mundo sembrado, de la API. */
async function plots(): Promise<{ x: number; y: number }[]> {
  const r = await call('GET', '/api/world');
  assert.equal(r.status, 200);
  const types = r.body.world.types as string;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < types.length; i++) if (types[i] === 'P') out.push({ x: i % WORLD_SIZE, y: Math.floor(i / WORLD_SIZE) });
  return out;
}

test('mundo: la API sirve el terreno sembrado y las parcelas ocupadas', async () => {
  const r = await call('GET', '/api/world');
  assert.equal(r.status, 200);
  assert.equal(r.body.world.width, WORLD_SIZE);
  assert.equal(r.body.world.biomes.length, WORLD_SIZE * WORLD_SIZE);
  assert.equal(r.body.world.types[OFFICIAL_CRYPT_TILE.y * WORLD_SIZE + OFFICIAL_CRYPT_TILE.x], 'O');
  assert.ok(Array.isArray(r.body.taken));
  assert.ok((await plots()).length > 200);
});

test('parcelas: solo el autor coloca su mazmorra publicada en una parcela libre', async () => {
  const owner = await register('Parcelera');
  const rival = await register('Rival');
  const [p1, p2] = await plots();
  assert.ok(p1 && p2);
  const mk = async (token: string, name: string) => (await call('POST', '/api/dungeons', { map: { ...TEST_DUNGEON, name } }, token)).body.dungeon;
  const d = await mk(owner, 'Mina de la parcela');

  assert.equal((await call('PUT', `/api/dungeons/${d.id}/plot`, p1)).status, 401);
  assert.equal((await call('PUT', `/api/dungeons/${d.id}/plot`, p1, owner)).status, 409, 'un borrador no ocupa parcela');
  assert.equal(await repo.markValidated(d.id, d.revision), true);
  assert.equal((await call('PUT', `/api/dungeons/${d.id}/plot`, { x: 0, y: 0 }, owner)).status, 400, 'ahí no hay parcela');
  assert.equal((await call('PUT', `/api/dungeons/${d.id}/plot`, OFFICIAL_CRYPT_TILE, owner)).status, 400, 'la casilla oficial no es parcela');
  assert.equal((await call('PUT', `/api/dungeons/${d.id}/plot`, { x: 'a', y: 1 }, owner)).status, 400);
  assert.equal((await call('PUT', `/api/dungeons/${d.id}/plot`, p1, rival)).status, 404, 'no es suya');

  const placed = await call('PUT', `/api/dungeons/${d.id}/plot`, p1, owner);
  assert.equal(placed.status, 200);
  assert.deepEqual([placed.body.dungeon.tileX, placed.body.dungeon.tileY], [p1.x, p1.y]);
  const listed = (await call('GET', '/api/dungeons')).body.dungeons.find((x: { id: string }) => x.id === d.id);
  assert.deepEqual([listed.tileX, listed.tileY], [p1.x, p1.y]);

  const r = await mk(rival, 'Mina rival');
  await repo.markValidated(r.id, r.revision);
  assert.equal((await call('PUT', `/api/dungeons/${r.id}/plot`, p1, rival)).status, 409, 'ocupada');

  // Mudarse deja libre la anterior.
  assert.equal((await call('PUT', `/api/dungeons/${d.id}/plot`, p2, owner)).status, 200);
  assert.equal((await call('PUT', `/api/dungeons/${r.id}/plot`, p1, rival)).status, 200);
  const taken = (await call('GET', '/api/world')).body.taken as { x: number; y: number }[];
  assert.ok(taken.some((t) => t.x === p2.x && t.y === p2.y));

  assert.equal((await call('DELETE', `/api/dungeons/${d.id}/plot`, {}, rival)).status, 404);
  const freed = await call('DELETE', `/api/dungeons/${d.id}/plot`, {}, owner);
  assert.equal(freed.status, 200);
  assert.equal(freed.body.dungeon.tileX, null);
});

test('sembrar el mundo reparte parcelas a las mazmorras ya publicadas', async () => {
  const fresh = await connectPglite();
  try {
    await migrate(fresh);
    const r = new Repository(fresh);
    const account = await r.createAccount('Veterana', 'x');
    assert.ok(account);
    const d = await r.createDungeon(account.id, { ...TEST_DUNGEON, name: 'Anterior al mundo' });
    const draft = await r.createDungeon(account.id, { ...TEST_DUNGEON, name: 'Borrador sin publicar' });
    await r.markValidated(d.id, d.revision);
    await r.seedWorld(generateWorld());
    const placed = await r.getDungeon(d.id);
    assert.ok(placed?.tileX !== null && placed?.tileY !== null, 'la publicada recibe parcela');
    assert.equal((await r.getDungeon(draft.id))?.tileX, null, 'el borrador no');
  } finally {
    await fresh.close();
  }
});
