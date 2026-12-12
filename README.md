# Dungeon Crawler Online

Dungeon crawler 3D multijugador por casillas en el navegador, en la línea de los
clásicos de primera persona con movimiento en rejilla. **TypeScript · Three.js ·
Node.js (WebSockets) · PostgreSQL.**

Estado actual: **fase 3**. Prototipo jugable (offline y online) con la cripta
de pruebas de 12×12, cuentas de usuario y un **editor 2D de mazmorras**: las
mazmorras se publican cuando su autor las supera.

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
│  │  ├─ src/lint.ts          lintDungeon (ids, enlaces, alcanzabilidad) + normalizeDungeonData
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
│  │  ├─ src/net/             OfflineConnection / OnlineConnection (WebSocket, reconexión) + API HTTP
│  │  ├─ src/game/            Orquestador, input, esquemas de teclas (controls.ts), grupo simulado
│  │  ├─ src/editor/          Editor 2D de mazmorras (editor.html)
│  │  └─ src/ui/              Widget de cuenta (inicio y editor)
│  └─ server/                 Node: WebSocket + API HTTP, salas por mazmorra, PostgreSQL
│     ├─ src/db/              Conexión (pg / PGlite), migraciones SQL, repositorio
│     ├─ src/api.ts           Cuentas y mazmorras (HTTP)
│     └─ src/RoomManager.ts   Cripta de pruebas, salas publicadas y salas de validación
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
- Nada más: en desarrollo la base de datos es [PGlite](https://pglite.dev) (PostgreSQL en WebAssembly,
  dentro del proceso del servidor), guardada en `.data/pglite`.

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

## Base de datos y cuentas

PostgreSQL (ver la ADR-0007 en `docs/`). El servidor aplica las migraciones al
arrancar (`packages/server/src/db/migrations.ts`).

- **Producción:** `DATABASE_URL=postgres://…` (contenedor Postgres compartido en vm-core).
- **Desarrollo y tests:** sin `DATABASE_URL` se usa PGlite en `.data/pglite`
  (`PGLITE_DIR=memory` para una base efímera). Bórrala para empezar de cero.

Cuentas propias con usuario y contraseña (hash scrypt, tokens de sesión cuyo hash
se guarda en la base). El cliente nunca toca la base de datos: todo pasa por la
API HTTP del propio servidor (`/api/auth/*`, `/api/dungeons*`).

### Editor de mazmorras

`editor.html` (enlace «Editor de mazmorras →» en el menú online). Pinta el mapa,
coloca entrada, salida, antorchas, palancas, placas, puertas, pinchos y
esqueletos, y enlaza disparadores con puertas. Los problemas se muestran en vivo.

1. **Probar offline:** juega el mapa en el navegador, sin servidor ni cuenta.
2. **Guardar** (requiere cuenta): queda como **borrador**.
3. **Validar online:** entras tú solo; al llegar a la salida se **publica** y
   aparece en el menú para todos. Cualquier cambio posterior del mapa la devuelve a borrador.

---

## Arquitectura de red

```
Cliente ──{JOIN, MOVE, TURN, INTERACT, SKILL, CHAT}──▶ Servidor (Room → DungeonSimulation, 20 Hz)
Cliente ◀──{WELCOME, STATE(snapshot), EVENTS, ERROR}── Servidor
Cliente ──HTTP /api/*──▶ Servidor (cuentas, mazmorras del editor) ──▶ PostgreSQL
```

`JOIN` lleva opcionalmente el token de sesión y la mazmorra elegida
(`PROTOCOL_VERSION` 2).

- **Autoritativo:** el cliente solo envía intenciones. El servidor valida
  colisiones, cooldowns (GCD y por habilidad), ritmo de movimiento (con 40 ms
  de tolerancia de red) y limita a 30 mensajes/s por conexión.
- Los snapshots solo se emiten si algo cambió. Los eventos (daño, palancas,
  telegrafiado…) alimentan el log y los efectos visuales.
- Sin predicción en cliente: la interpolación de 150 ms oculta la latencia en
  LAN. Con latencias altas habrá que añadir predicción y reconciliación (ver hoja de ruta).

---

## Hoja de ruta

La hoja de ruta viva está en [`docs/10-Vision/roadmap.md`](docs/10-Vision/roadmap.md).
En resumen: fase 4 (mapamundi por biomas, parcelas, campamentos) y fase 5
(progresión, más enemigos, predicción en cliente, audio).
