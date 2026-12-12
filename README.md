# Dungeon Crawler Online

Dungeon crawler 3D multijugador por casillas en el navegador, en la línea de los
clásicos de primera persona con movimiento en rejilla. **TypeScript · Three.js ·
Node.js (WebSockets) · Supabase.**

Estado actual: **Fases 1 y 2**. Hay un prototipo jugable en local (offline y
online) con un mapa de prueba de 12×12.

**Documentación:** la bóveda de Obsidian en [`docs/`](docs/README.md) (en inglés) es,
junto con el código, la fuente de verdad del proyecto: visión, decisiones (ADR),
reglas, sistemas, operación e historial de sesiones.

---

## Estructura

```
dungeon-crawler-online/
├─ packages/
│  ├─ shared/                 Lógica pura (sin DOM ni Node), compartida cliente/servidor
│  │  ├─ src/types.ts         Tile, Door, Entity, DungeonMapData (= dungeons.map_data), eventos
│  │  ├─ src/direction.ts     Orientaciones N/E/S/W, giros, movimiento relativo
│  │  ├─ src/map.ts           validateDungeonData + parseDungeon (JSON -> casillas)
│  │  ├─ src/movement.ts      canMoveTo (muros, fosos, puertas, ocupación) + BFS
│  │  ├─ src/triggers.ts      Palancas / placas (HOLD | LATCH) -> puertas vinculadas
│  │  ├─ src/combat.ts        Habilidades, GCD, cooldowns, fórmula de daño, clases
│  │  ├─ src/ai.ts            IA: detección, persecución y ataque telegrafiado
│  │  ├─ src/simulation.ts    DungeonSimulation: la simulación autoritativa (tick 20 Hz)
│  │  ├─ src/protocol.ts      Mensajes cliente/servidor + validación
│  │  ├─ src/maps/test-dungeon.json   Mapa de prueba 12×12
│  │  └─ test/                Tests (node:test)
│  ├─ client/                 Vite + Three.js + TailwindCSS
│  │  ├─ src/render/          Geometría, piedra procedural en Web Workers (color/normal/rugosidad/desplazamiento), sprites
│  │  ├─ src/hud/             HUD (grupo, habilidades, log/chat, puzles) + minimapa con niebla
│  │  ├─ src/net/             OfflineConnection (sim local) / OnlineConnection (WebSocket)
│  │  └─ src/game/            Orquestador, input, esquemas de teclas (controls.ts), grupo simulado
│  └─ server/                 Node + ws: salas autoritativas, Supabase opcional
├─ supabase/
│  ├─ schema.sql              Esquema completo (tablas, índices, RLS, RPCs)
│  ├─ migrations/             Mismo esquema como migración de la CLI
│  ├─ seed.sql                Mapamundi 32×32 por biomas
│  └─ config.toml             Configuración local de la Supabase CLI
├─ tsconfig.base.json         TypeScript estricto (noUncheckedIndexedAccess, etc.)
└─ .env.example
```

**Decisión clave:** la misma clase `DungeonSimulation` corre en el servidor
(modo online) y en el navegador (modo offline). Así no hay dos implementaciones
de las reglas que mantener en sincronía, y el modo offline sirve como banco de
pruebas exacto del servidor.

---

## Requisitos

- Node.js ≥ 22 (probado con 24) y npm ≥ 10
- (Opcional) [Supabase CLI](https://supabase.com/docs/guides/cli) + Docker para la base de datos local

## Puesta en marcha

```powershell
cd dungeon-crawler-online
npm install
copy .env.example .env     # opcional; sin .env todo funciona en memoria
```

### Jugar en modo offline (lo más rápido)

```powershell
npm run dev:client
```

Abre <http://localhost:5173>, elige clase y pulsa **Entrar en la mazmorra**.

### Jugar en modo online (servidor autoritativo)

```powershell
npm run dev
```

Arranca servidor (`ws://localhost:2567`) y cliente a la vez. Abre
<http://localhost:5173/?mode=online> en **dos pestañas** para ver a dos
jugadores en la misma mazmorra.

Atajos por URL: `?mode=online|offline`, `?name=Ana`, `?class=mage`,
`?server=ws://host:2567`, `?autostart` (entra sin pasar por el menú).
El modo por defecto se puede fijar con `VITE_GAME_MODE` en `.env`.

Salud del servidor: <http://localhost:2567/health>

### Controles

| Tecla | Acción |
| --- | --- |
| `W` / `↑`, `S` / `↓` | Avanzar / retroceder 1 casilla |
| `A` / `←`, `D` / `→` | Girar 90° *(por defecto)* |
| `Q`, `E` | Paso lateral *(por defecto)* |
| `F` o clic en la escena | Interactuar (palancas, puertas) |
| `1` (o `Espacio`) `2` `3` `4` | Golpe · Bloqueo · Hechizo/Disparo · Poción |
| `Intro` | Chat |

El esquema giro/paso lateral es configurable: **«A/D giran»** (por defecto) o
**«Q/E giran»** (clásico). Se elige en la pantalla inicial o con el botón ⚙ bajo
la cruceta, y se guarda en `localStorage`. Las flechas ←/→ siempre giran.

También hay controles clicables (cruceta con la tecla de cada botón y barra de
habilidades) en el HUD.

### Gráficos

La piedra (paredes, suelo y techo) se genera por código al cargar la página, sin descargar imágenes. `src/render/stone.ts` calcula un mapa de alturas por superficie: sillares irregulares con cantos desconchados, relieve de cincel, picaduras, grietas, juntas hundidas, suciedad, humedad y musgo. De ese mapa salen cuatro texturas:

| Mapa | Para qué sirve |
| --- | --- |
| Color | Tono de cada bloque, con oclusión de cavidades ya aplicada |
| Normales | Detalle fino de la iluminación |
| Rugosidad | Brillo húmedo en las zonas sucias |
| Desplazamiento | Mueve los vértices: los bloques sobresalen de verdad y proyectan sombra |

- **Variantes:** hay 3 variantes de pared y 2 de suelo, asignadas por casilla. El suelo además rota 90° al azar para que no se note la repetición.
- **Carga:** la generación corre en un pool de Web Workers mientras se muestra el menú (unos 2-3 s).
- **Sombras:** las de las antorchas son estáticas y solo se recalculan cuando se mueve una puerta, palanca, placa o trampa cercana.
- **Calidad:** se elige en la pantalla inicial («Gráficos») y se guarda en el navegador. También se puede forzar con `?quality=low` o `?quality=high`.
  - **Alta:** 1024 px, geometría subdividida y desplazamiento.
  - **Baja:** 512 px, solo mapa de normales. Para GPUs modestas.

#### Personajes y enemigos

Los personajes son billboards animados a partir de hojas de sprites pintadas (`packages/client/public/sprites/*.webp`). Cada hoja es un atlas de 4×4 celdas de 512×768:

| Fila | Contenido |
| --- | --- |
| 0 · 1 · 2 | Vista de frente, de perfil (mirando a la derecha; la izquierda se refleja) y de espaldas: reposo · paso A · paso B · ataque |
| 3 | Acciones de frente. Esqueleto: preparar golpe · recibir golpe · desmoronarse · muerto. Clases: bloquear · lanzar habilidad · recibir golpe · caído |

Hay hojas para el esqueleto y las cuatro clases (guerrero, mago, exploradora y clérigo).

El cliente elige la vista comparando hacia dónde mira la entidad con la dirección a la cámara, y la pose según los eventos (`WINDUP`, `SKILL_USED`, `DAMAGE`, muerte) y el movimiento por casillas. La disposición de cada hoja está en `src/render/spriteSheets.ts`; las entidades sin hoja usan el sprite procedural.

Las hojas se montan con `python tools/sprites/build_sheets.py` (Pillow + NumPy + SciPy) a partir de 4 tiras 16:9 por personaje sobre fondo magenta, guardadas en `art/raw/` (no versionado). El script recorta el fondo, separa las figuras, iguala escala y línea de pies, y genera el atlas y una vista previa en `art/preview/`. Con `glowTint` en `sheets.json` se recolorean los bordes de resplandores cálidos que el fondo magenta tiñe de rosa (lo usa el clérigo).

Al generar las tiras en Gemini hay que activar la herramienta **Crear imagen** (botón `+` → «Imágenes», relación 16:9); sin ella, en conversaciones largas a veces responde solo con texto.

### Cómo superar la Cripta de Pruebas

1. Gira hacia el oeste en la sala inicial y acciona la **palanca** (abre la puerta del este).
2. Un **esqueleto** patrulla la sala central. Cuando alza el arma (signo `!`, barra naranja) tienes ~0,9 s para apartarte de la casilla o bloquear (`2`).
3. Pisa las **dos placas de presión** (esquina SO y fondo de saco al E). En este mapa se quedan activadas (`LATCH`); en mazmorras cooperativas pueden ser `HOLD` (alguien tiene que quedarse encima).
4. Cruza la **reja** y alcanza la **runa de salida**.

---

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor (tsx watch) + cliente (Vite) |
| `npm run dev:client` / `npm run dev:server` | Cada uno por separado |
| `npm run build` | Compila `shared` → `server` → `client` (tsc estricto + vite build) |
| `npm run typecheck` | Comprobación de tipos en todos los paquetes |
| `npm test` | Tests de la lógica compartida |
| `npm start` | Servidor compilado (`packages/server/dist`) |
| `npm run preview` | Sirve el build del cliente |

En desarrollo, cliente y servidor consumen `@dungeon/shared` **desde el código
fuente** (condición de exportación `source`), así que no hace falta recompilar
`shared` para ver cambios. El build de producción usa `shared/dist`.

---

## Supabase

El esquema (`supabase/schema.sql`) crea:

| Tabla | Contenido |
| --- | --- |
| `profiles` | 1:1 con `auth.users` (username, avatar). Se crea sola al registrarse (trigger). |
| `characters` | Clase, nivel, xp, `stats`/`inventory` (JSONB), posición en el mapamundi. |
| `world_tiles` | Mapamundi: PK `(x, y)`, bioma, tipo de casilla. Índice GiST sobre `point(x,y)` para consultas por ventana. |
| `dungeons` | Mazmorras oficiales/UGC: `map_data` (JSONB, mismo formato que `test-dungeon.json`), `is_validated`, `expires_at`, contadores. |

Seguridad (RLS + permisos por columna):

- Los clientes solo leen lo público y crean o editan lo suyo. El progreso
  (xp, nivel, inventario, contadores, validación) solo lo escribe el servidor
  con la *service role key*.
- **Anti-troll:** una mazmorra se inserta con `is_validated = false`. Si se edita
  `map_data` vuelve a quedar sin validar. Solo el servidor la marca como
  validada, cuando su creador la supera.
- **Rotación de parcelas:** `expires_at` + la función `release_expired_plots()`
  (pensada para programarse con `pg_cron`).
- RPC `increment_dungeon_stat(id, 'clear'|'death')` para las estadísticas.

### Opción A: Supabase local (CLI + Docker)

```powershell
npm i -g supabase          # o: scoop install supabase
cd dungeon-crawler-online
supabase start             # aplica supabase/migrations y seed.sql
supabase status            # copia API URL, anon key y service_role key a .env
```

`config.toml` se escribió a mano porque la CLI no estaba instalada. Si la CLI
protesta por la versión, ejecuta `supabase init --force` y conserva las carpetas
`migrations/` y `seed.sql`.

### Opción B: proyecto en la nube

1. Crea un proyecto en Supabase.
2. *SQL Editor* → pega `supabase/schema.sql` → **Run**. Opcional: `supabase/seed.sql`.
3. Copia `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` en `.env`.
   **Nunca** expongas la service role key al cliente ni la subas al repo.

Con credenciales en `.env`, el servidor activa la persistencia (lo indica en el
arranque y en `/health`). Si defines `DUNGEON_ID`, carga ese `map_data` desde
la tabla `dungeons` en lugar del mapa de prueba.

---

## Arquitectura de red

```
Cliente ──{JOIN, MOVE, TURN, INTERACT, SKILL, CHAT}──▶ Servidor (Room → DungeonSimulation, 20 Hz)
Cliente ◀──{WELCOME, STATE(snapshot), EVENTS, ERROR}── Servidor
```

- **Autoritativo:** el cliente solo envía intenciones. El servidor valida
  colisiones, cooldowns (GCD y por habilidad), ritmo de movimiento (con 40 ms
  de tolerancia de red) y limita a 30 mensajes/s por conexión.
- Los snapshots solo se emiten si algo cambió. Los eventos (daño, palancas,
  telegrafiado…) alimentan el log y los efectos visuales.
- Sin predicción en cliente: la interpolación de 150 ms oculta la latencia en
  LAN. Con latencias altas habrá que añadir predicción y reconciliación (ver hoja de ruta).

---

## Hoja de ruta

**Fase 3: Editor 2D de mazmorras**
- Editor en canvas sobre el formato `DungeonMapData` (pintar muros/suelo/fosos, colocar antorchas, palancas, placas, puertas, enemigos; enlazar disparadores → puertas).
- Validación en vivo con `validateDungeonData` + comprobación de alcanzabilidad (BFS) de la salida.
- Modo "probar" con la simulación offline, y flujo de publicación anti-troll: el servidor marca `is_validated` cuando el creador la supera.
- Auth de Supabase en el cliente; guardado en `dungeons` (RLS ya preparada).

**Fase 4: Mapamundi y campamentos**
- Mapamundi 2D por biomas leyendo `world_tiles` (consultas por ventana con el índice GiST).
- Alquiler y mantenimiento de parcelas (`expires_at`, `release_expired_plots` con `pg_cron`).
- Campamento/hub previo: sala de reclutamiento y `min_players` antes de instanciar.
- `RoomManager`: una instancia por grupo y mazmorra; autenticación del WebSocket con el JWT de Supabase.

**Fase 5: Progresión y contenido**
- XP, niveles e inventario persistidos por el servidor; más clases, habilidades y enemigos (a distancia, lanzadores, jefes).
- Predicción de movimiento en cliente + reconciliación, audio posicional, más trampas (dardos, foso con caída), teletransportes, llaves.
