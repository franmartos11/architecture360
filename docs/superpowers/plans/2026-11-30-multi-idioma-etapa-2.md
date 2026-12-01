# Multi-idioma, etapa 2 (contenido traducido con IA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que `/en` muestre en inglés el texto que cargó la desarrolladora, traducido con Claude a pedido, guardado en `content_translations` y corregible desde una pantalla "Traducciones" del panel.

**Architecture:** Un solo recorrido del `Project` (`recorrerTraducibles`) define qué campos se traducen y con qué clave; el extractor y el aplicador (`localizarProyecto`) lo usan los dos, así nunca discrepan. Las traducciones viajan con el proyecto cacheado y `getSiteProject` las aplica según el idioma; si faltan, programa con `after()` un trabajo con candado por proyecto que traduce por tandas y tira la caché. El panel lista, corrige y pide traducciones por rutas propias.

**Tech Stack:** Next.js 16 (App Router, `after`, `unstable_cache`), Supabase (RLS, service-role), `@anthropic-ai/sdk` 1.10 (`messages.parse` + `zodOutputFormat`), zod 4, Vitest + RTL, pnpm.

**Spec:** `docs/superpowers/specs/2026-11-25-multi-idioma-design.md` (sección "Contenido de la desarrolladora", "Panel", etapa 2).

## Global Constraints

- La base de Supabase es la de producción: no escribir en ella. El SQL nuevo va en `supabase/schema.sql` y se le pasa al usuario como sentencias sueltas, sin comentarios, en un bloque de código; lo corre él.
- Un idioma nuevo no toca componentes: todo lo de esta etapa recibe `locale: Locale` y solo `'en'` existe además de `'es'`.
- La IA traduce, no agrega ni resume. Conserva números, medidas, monedas, fechas, nombres propios y saltos de línea.
- Modelo: `MODELO` de `lib/whatsapp-bot/ia/turno.ts` (`claude-opus-5-5`), `output_config.effort: 'low'`, cliente `crearClienteClaude`.
- Uso registrado en `wa_uso_ia` con `origen: 'traduccion'`, `bot_id: null`, `conversacion_id: null`.
- No se traduce en cada guardado del panel: solo al visitar `/en` con pendientes, al activar el inglés y con "Traducir ahora"/"Volver a traducir".
- Permisos: corregir traducciones, editor en adelante (rango ≥ 1). Activar el inglés, "Traducir ahora" y "Volver a traducir", administrador en adelante.
- El sitio en castellano no agrega consultas: las traducciones se leen solo si `projects.locales` incluye `'en'`.
- No traducir: nombre del proyecto, edificios, códigos y `modelName` de unidad, nombres de POI, `location`, `parkingSpots[].label`, perfiles, tipo y características de unidad (van por `etiquetaCatalogo`).
- No tocar `app/admin/(authenticated)/(project)/ProjectAdminShell.tsx` (cambios sin commitear del usuario). La pantalla nueva vive en `/admin/sitio/traducciones`, que ya cae dentro de la sección "Sitio web" del menú.
- Texto del panel en castellano rioplatense; el panel no pasa por el diccionario.
- Commits solo cuando el usuario lo pida: los pasos "Commit" de este plan quedan como un único commit al final, a pedido.

## Llamadas mías (corregibles, se informan al usuario)

- También se traducen los bloques del sitio que carga la desarrolladora en `themeConfig` (FAQ, calidades, diferenciales, plan de pagos y su nota, título y bajada del video). La spec no los lista, pero son texto visible del sitio en `/en`.
- Un mismo texto en castellano se traduce una sola vez por corrida ("Dormitorio principal" en 200 unidades = 1 ítem).
- La huella es sha-256 (hex, 64) del texto exacto, sin normalizar.
- Las claves de listas sin id (`beforeAfter`, bloques de `themeConfig`, specs de amenity, hotspots) usan el índice: reordenar vuelve a traducir esos ítems.
- Borrar el inglés de un campo en el panel (dejarlo vacío) borra la fila: ese campo vuelve a "sin traducir".
- Tandas de hasta 40 ítems o 6000 caracteres de castellano, 3 en paralelo, 1 reintento por error de la API.
- Candado de 5 minutos; si una corrida automática deja pendientes por error, las visitas no disparan otra por 15 minutos (el panel sí puede).

## Review Focus

1. Un campo que la desarrolladora edita después de traducido: `/en` muestra el castellano nuevo (nunca la traducción vieja) hasta que corre la traducción, y una traducción `editada` se vuelve a traducir y queda marcada `revisar`.
2. Muchas visitas en inglés a la vez con pendientes: corre un solo trabajo (el candado), y una corrida que falla no se repite en cada visita.
3. La respuesta de la IA incompleta o con ids que no se pidieron: lo que falta queda pendiente, lo inventado se descarta, nada rompe la corrida.
4. La traducción nunca llega al bundle del cliente: `getSiteProject` devuelve el proyecto sin `traducciones`, también en castellano.
5. El costo de traducir no se suma al costo del bot en Métricas.

---

### Task 1: Base de datos y registro de uso

**Files:**
- Modify: `supabase/schema.sql` (al final)
- Create: `supabase/traducciones.test.ts`
- Modify: `lib/whatsapp-bot/ia/uso.ts` (`RegistroUsoIa.origen`)
- Modify: `lib/whatsapp-bot/metricas.ts` (`resumenCostoIa`, `costoWebUsd`)
- Test: `lib/whatsapp-bot/metricas.test.ts`

**Interfaces:**
- Produces: tabla `content_translations(project_id uuid, locale text, clave text, fuente text, fuente_hash text, texto text, editada boolean, revisar boolean, updated_at timestamptz)`, única `(project_id, locale, clave)`; tabla `content_translation_runs(project_id uuid pk, running_until timestamptz, retry_after timestamptz, last_error text, updated_at timestamptz)`; `RegistroUsoIa['origen']` incluye `'traduccion'`.

- [ ] **Step 1: Write the failing tests**

`supabase/traducciones.test.ts` (lee `schema.sql` como `politicas-insert.test.ts`):
- `content_translations` tiene `enable row level security`, una policy `for select to anon, authenticated` cuyo `using` menciona `p.published` y `project_role_rank(...) >= 1`, y policies de insert/update/delete `to authenticated` con `project_role_rank(...) >= 1` (en `using` y `with check`). Ninguna policy para `anon` que no sea `select`.
- `content_translations` tiene `check (locale in ('en'))` y `unique (project_id, locale, clave)`.
- `content_translation_runs` tiene RLS activado y **ninguna** `create policy ... on content_translation_runs`.
- La constraint `wa_uso_ia_origen_check` se redefine con `'traduccion'`.

`lib/whatsapp-bot/metricas.test.ts`:
```ts
it('la traducción del sitio no cuenta como costo del bot ni del chat', () => {
  const fila = (origen: string) => ({ origen, conversacion_id: null, modelo: 'claude-opus-5-5', input_tokens: 1_000_000, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 });
  const r = resumenCostoIa([fila('respuesta'), fila('traduccion')]);
  expect(r.usd).toBe(4);
  expect(r.turnos).toBe(1);
  expect(costoWebUsd([fila('traduccion')])).toBeNull();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run supabase/traducciones.test.ts lib/whatsapp-bot/metricas.test.ts`
Expected: FAIL (tablas inexistentes en el schema; `usd` 8 y `turnos` 2).

- [ ] **Step 3: Implement**

`schema.sql`, bloque nuevo "Traducciones del contenido (2026-11-30)" con: las dos tablas (`content_translations.editada` y `revisar` `boolean not null default false`; `updated_at default now()`; FK `project_id references projects(id) on delete cascade` en ambas), índice por `project_id`, RLS y policies descriptas en Step 1 (con `drop policy if exists` antes de cada una), y el `drop constraint` / `add constraint wa_uso_ia_origen_check check (origen in ('respuesta','seguimiento','simulador','web','traduccion'))`.
`uso.ts`: sumar `'traduccion'` al tipo. `metricas.ts`: `resumenCostoIa` saltea `origen === 'traduccion'` (junto a `'web'`).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm exec vitest run supabase lib/whatsapp-bot`
Expected: PASS.

- [ ] **Step 5: Pasarle al usuario el SQL** (las sentencias nuevas del bloque, sueltas, sin comentarios) y esperar su "listo" antes de probar contra la base.

---

### Task 2: Qué se traduce (recorrido, extractor, huella)

**Files:**
- Create: `lib/i18n/contenido/campos.ts`
- Test: `lib/i18n/contenido/campos.test.ts`

**Interfaces:**
- Consumes: `etiquetaCatalogo`, `etiquetaPiso` de `lib/i18n/catalogo.ts`; tipos de `@/types`; `FinancingPlan` de `lib/financing.ts`.
- Produces:
  ```ts
  export type Seccion = 'proyecto' | 'sitio' | 'obra' | 'amenities' | 'unidades' | 'pisos' | 'recorridos' | 'ubicacion' | 'otros';
  export type Campo = { clave: string; texto: string; seccion: Seccion; contexto: string };
  export function huella(texto: string): string; // sha-256 hex (node:crypto)
  export function recorrerTraducibles(p: Project, visitar: (c: Campo, poner: (nuevo: string) => void) => void): void;
  export function extraerTraducibles(p: Project): Campo[];
  export function extraerPlanes(planes: FinancingPlan[]): Campo[];
  ```
  `contexto` es la etiqueta para el panel, en castellano (p. ej. `"Amenity · Pileta · Descripción"`). `poner` escribe sobre el objeto recorrido (el aplicador le pasa un clon).

Claves (estables, por id donde lo hay):

| Fuente | Claves |
|---|---|
| Proyecto | `proyecto:description`, `proyecto:tagline`, `antesdespues:<i>:label` |
| `themeConfig` | `sitio:faq:<i>:question\|answer`, `sitio:calidad:<i>:category\|detail`, `sitio:destacado:<i>:kicker\|title\|detail`, `sitio:plan:<i>:label\|value\|note`, `sitio:planNota`, `sitio:video:title\|caption` |
| Recorridos (`TourData`) | prefijo `tour:proyecto`, `tour:edificio:<buildingId>` o `tour:unidad:<unit.dbId>`, más `:<nodeId>:name\|note`, `:<nodeId>:link:<i>:label`, `:<nodeId>:info:<i>:title\|description` |
| Avance de obra | `obra:etapa:<id>:label`, `obra:entrega`, `obra:novedad:<id>:title\|body\|view` |
| Pisos | `piso:<id>:label`, `piso:<id>:descripcion` |
| Unidades | `unidad:<dbId>:otrosAmbientes`, `unidad:<dbId>:ambiente:<roomId>:name\|notes`, `unidad:<dbId>:nivel:<levelId>:label`, `unidad:<dbId>:nivel:<levelId>:ambiente:<roomId>:name\|notes` |
| Vista aérea | `aerea:<slideId>:label` |
| Amenities | `amenity:<id>:name\|description\|category\|location`, `amenity:<id>:spec:<i>:key\|value` |
| Puntos de interés | `poi:<id>:description\|distancia` |
| BIM | `bim:<id>:title\|description` |
| Equipo | `colaborador:<handle>:contribution` |
| Planes de pago | `plan:<id>:name\|note` |

Reglas de exclusión: texto vacío o sin ninguna letra (`/\p{L}/u`); `piso:*:label` de 2 caracteres o menos o que `etiquetaPiso(label, 'en') !== label` (lo genera la plataforma); `amenity:*:category` con `etiquetaCatalogo(cat, 'en') !== cat` (catálogo).

- [ ] **Step 1: Write the failing tests** (`campos.test.ts`, con un `Project` armado a mano):
  - `extrae la descripción, la bajada y las novedades de obra con su clave` → contiene `{ clave: 'proyecto:description', seccion: 'proyecto' }`, `obra:novedad:u1:title`, `obra:entrega`.
  - `no extrae nombres propios ni valores de catálogo` → ninguna clave para `name` del proyecto/edificio/POI, `modelName`, `amenity:a1:category` cuando es `'Aire libre'`, `piso:f1:label` cuando es `'Piso 3'`, `'PB'` o `'L'`; sí `piso:f2:label` para `'Terraza Norte'`.
  - `saltea textos vacíos o sin letras` → `tagline: ''` y spec `value: '240'` no aparecen.
  - `recorre los tres recorridos 360 con su prefijo` → `tour:proyecto:n1:name`, `tour:edificio:b1:n2:info:0:title`, `tour:unidad:uuid-1:n3:note`.
  - `poner escribe sobre el objeto recorrido` → recorrer un clon y llamar `poner('X')` en `amenity:a1:description` deja `clon.amenities[0].description === 'X'` y el original intacto.
  - `extraerPlanes` → `plan:p1:name`, `plan:p1:note`, sección `'otros'`.
  - `huella` → `huella('hola') === huella('hola')`, distinta de `huella('hola ')`, 64 caracteres hex.
  - `tolera datos viejos` → un `Project` con `constructionProgress: undefined`, `themeConfig: undefined`, `rooms: undefined`, `tourData: { nodes: undefined }` no tira.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm exec vitest run lib/i18n/contenido/campos.test.ts`
Expected: FAIL (módulo inexistente).

- [ ] **Step 3: Implement `lib/i18n/contenido/campos.ts`** (sin imports de next/react; `node:crypto` para la huella). `extraerTraducibles` = `recorrerTraducibles` juntando los `Campo`.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm exec vitest run lib/i18n/contenido/campos.test.ts`
Expected: PASS.

---

### Task 3: Aplicar las traducciones (`localizarProyecto`)

**Files:**
- Create: `lib/i18n/contenido/localizar.ts`
- Test: `lib/i18n/contenido/localizar.test.ts`
- Modify: `types/index.ts` (`Project.traducciones?`)

**Interfaces:**
- Consumes: `recorrerTraducibles`, `extraerPlanes`, `huella` (Task 2).
- Produces:
  ```ts
  export type TraduccionGuardada = { locale: Locale; clave: string; fuente_hash: string; texto: string };
  // en types/index.ts, Project:  /** Solo servidor: getSiteProject lo saca antes de devolver. */ traducciones?: TraduccionGuardada[];
  export function localizarProyecto(p: Project, locale: Locale): { project: Project; pendientes: number };
  export function localizarPlanes(planes: FinancingPlan[], traducciones: TraduccionGuardada[], locale: Locale): FinancingPlan[];
  ```
  `localizarProyecto` siempre devuelve el proyecto **sin** `traducciones`. En `'es'` no clona ni recorre (pendientes 0). En otro idioma: `structuredClone`, recorre, y por cada campo pone la traducción si `fuente_hash === huella(texto)`; si no, deja el castellano y suma un pendiente. Después de traducir pisos, actualiza `unit.parkingSpots[].floorLabel` de las cocheras cuyo `floorId` es ese piso.

- [ ] **Step 1: Write the failing tests**:
  - `en castellano devuelve el mismo proyecto, sin traducciones` → `project.traducciones` undefined, `pendientes` 0, descripción en castellano.
  - `en inglés reemplaza los campos con huella vigente` → `description` en inglés, `amenities[0].name` en inglés.
  - `si el castellano cambió, queda el castellano y cuenta como pendiente` → traducción con `fuente_hash: huella('viejo')` y `description: 'nuevo'` → `description === 'nuevo'`, `pendientes >= 1`.
  - `cuenta como pendiente un campo sin traducción` → proyecto con 3 campos y 1 traducción → `pendientes === 2`.
  - `ignora traducciones de otro idioma o de claves que ya no existen`.
  - `la etiqueta de piso traducida llega a las cocheras` → `units[0].parkingSpots[0].floorLabel === 'Basement level'`.
  - `no modifica el proyecto de entrada` → el original conserva el castellano.
  - `localizarPlanes` → `name` y `note` traducidos con huella vigente; sin traducción, igual al original; en `'es'`, mismo array.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm exec vitest run lib/i18n/contenido/localizar.test.ts`
Expected: FAIL (módulo inexistente).

- [ ] **Step 3: Implement** según Interfaces.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm exec vitest run lib/i18n/contenido`
Expected: PASS.

---

### Task 4: El traductor (Claude por tandas)

**Files:**
- Create: `lib/i18n/contenido/traductor.ts`
- Test: `lib/i18n/contenido/traductor.test.ts`

**Interfaces:**
- Consumes: `MODELO` (`lib/whatsapp-bot/ia/turno.ts`), `sumarUso`, `USO_VACIO`, `UsoTurno` (`lib/whatsapp-bot/ia/uso.ts`).
- Produces:
  ```ts
  type ClienteTraductor = Pick<Anthropic, 'messages'>;
  export const TANDA = { maxItems: 40, maxCaracteres: 6000, paralelo: 3 } as const;
  export function armarTandas(textos: string[]): string[][];
  export async function traducirTextos(cliente: ClienteTraductor, textos: string[], locale: Exclude<Locale, 'es'>):
    Promise<{ traducciones: Map<string, string>; uso: UsoTurno; fallidos: number }>;
  ```
  `traducirTextos` deduplica `textos`, arma tandas, y por tanda llama `cliente.messages.parse({ model: MODELO, max_tokens: 16000, output_config: { effort: 'low', format: zodOutputFormat(Salida) }, system, messages })` con `Salida = z.object({ traducciones: z.array(z.object({ id: z.string(), texto: z.string() })) })`. El mensaje del usuario es el JSON `[{ id: 't0', texto }, …]` (ids por posición en la tanda). Acepta solo ids pedidos y textos no vacíos; lo que falta suma a `fallidos`. Un `Anthropic.APIError` se reintenta una vez; si vuelve a fallar, la tanda entera es `fallidos`. Errores que no son de la API se propagan.

System (copia exacta):
```
You translate real-estate project content from Spanish (Argentina) into English for international home buyers.
Translate each item faithfully: do not add, remove, summarize or embellish information.
Keep numbers, measurements, currencies, dates, proper names (project, building, street, brand and place names) and line breaks exactly as they are.
Keep the tone of the original. If an item is already in English or is only a name or code, return it unchanged.
Return exactly one translation for each input id.
```

- [ ] **Step 1: Write the failing tests** (cliente falso con `messages.parse` = `vi.fn()` que devuelve `{ parsed_output, model, usage }`):
  - `armarTandas corta por cantidad y por caracteres` → 85 textos cortos → tandas de 40, 40, 5; 3 textos de 4000 caracteres → 3 tandas; un texto de 9000 va solo en su tanda.
  - `traduce y devuelve el mapa castellano → inglés` → `traducciones.get('Pileta climatizada') === 'Heated pool'`.
  - `un texto repetido se manda una sola vez` → `['Baño', 'Baño', 'Cocina']` → el JSON enviado tiene 2 ítems.
  - `descarta ids que no se pidieron y cuenta los que faltan` → respuesta con `t0` y `t9` para 2 textos → 1 traducción, `fallidos === 1`.
  - `reintenta una vez un error de la API y después da la tanda por fallida` → `parse` rechaza dos veces con `new Anthropic.APIError(...)` → `fallidos === n`, sin tirar.
  - `suma el uso de todas las llamadas` → 2 tandas → `uso.llamadas === 2`, tokens sumados.
  - `pide el modelo del bot con effort low` → `parse` llamado con `model: 'claude-opus-5-5'` y `output_config.effort === 'low'`.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm exec vitest run lib/i18n/contenido/traductor.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** según Interfaces (concurrencia de 3 tandas con un pool simple).

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm exec vitest run lib/i18n/contenido/traductor.test.ts`
Expected: PASS.

---

### Task 5: El trabajo de traducción (candado, guardado, limpieza)

**Files:**
- Create: `lib/i18n/contenido/trabajo.ts` (orquestación pura, con dependencias inyectadas)
- Create: `lib/i18n/contenido/repo.ts` (Supabase service-role; `import 'server-only'`)
- Create: `lib/i18n/contenido/ejecutar.ts` (`import 'server-only'`; arma las dependencias reales)
- Modify: `data/project-repository.ts` (exportar `loadProjectForTranslation`)
- Test: `lib/i18n/contenido/trabajo.test.ts`, `lib/i18n/contenido/repo.test.ts`

**Interfaces:**
- Consumes: Tasks 2–4; `revalidateProjectById` (`lib/revalidate-project.ts`); `registrarUsoIa` (`lib/whatsapp-bot/repo.ts`); `readFinancingPlans` (`lib/financing-server.ts`); `createAdminClient`; `crearClienteClaude`.
- Produces:
  ```ts
  // repo.ts
  export const CANDADO_MS = 5 * 60_000; export const ESPERA_TRAS_FALLA_MS = 15 * 60_000;
  export async function tomarCandado(sb: SupabaseClient, projectId: string, modo: 'auto' | 'panel', ahora?: Date): Promise<boolean>;
  export async function soltarCandado(sb: SupabaseClient, projectId: string, r: { fallo: string | null }, ahora?: Date): Promise<void>;
  export type FilaTraduccion = { clave: string; fuente: string; fuente_hash: string; texto: string; editada: boolean; revisar: boolean };
  export async function leerFilas(sb: SupabaseClient, projectId: string, locale: Locale): Promise<FilaTraduccion[]>;
  export async function guardarFilas(sb: SupabaseClient, projectId: string, locale: Locale, filas: FilaTraduccion[]): Promise<void>; // upsert onConflict 'project_id,locale,clave'
  export async function borrarClaves(sb: SupabaseClient, projectId: string, locale: Locale, claves: string[]): Promise<void>;
  // data/project-repository.ts
  export async function loadProjectForTranslation(supabase: ProjectQueryClient, projectId: string): Promise<Project | undefined>; // por id → slug → fetchProjectBySlug, sin novedades borrador
  // trabajo.ts
  export type ResumenTraduccion = { estado: 'ok' | 'ocupado' | 'sin-proyecto'; traducidos: number; fallidos: number; pendientes: number };
  export type DepsTrabajo = { tomarCandado; soltarCandado; cargarProyecto; cargarPlanes; leerFilas; guardarFilas; borrarClaves; traducir; registrarUso; revalidar }; // cada una ya ligada a sb/cliente
  export async function correrTraduccion(deps: DepsTrabajo, projectId: string, opciones: { modo: 'auto' | 'panel'; locale: 'en'; reTraducir?: string[] }): Promise<ResumenTraduccion>;
  // ejecutar.ts
  export function traducirProyecto(projectId: string, opciones: { modo: 'auto' | 'panel'; reTraducir?: string[] }): Promise<ResumenTraduccion>; // locale 'en'; nunca rechaza (loguea y devuelve fallidos)
  ```
  `tomarCandado`: primero `insert` con `ignoreDuplicates` (fila nueva = candado tomado, `running_until = ahora + CANDADO_MS`); si no insertó, `update ... set running_until` filtrando `running_until < ahora` y, en modo `'auto'`, también `retry_after < ahora`, con `.select()`: tomado si devolvió una fila. `soltarCandado`: `running_until = ahora`, `retry_after = fallo ? ahora + ESPERA_TRAS_FALLA_MS : ahora`, `last_error = fallo`.

`correrTraduccion`, en orden: candado (si no, `'ocupado'`); cargar proyecto (si no, soltar y `'sin-proyecto'`) y planes; `campos = extraerTraducibles + extraerPlanes`; filas actuales; pendientes = campos sin fila, con `fuente_hash !== huella(texto)` o en `reTraducir`; traducir los textos pendientes; por cada pendiente traducido, fila nueva `{ fuente: texto, fuente_hash, texto: traducción, editada: false, revisar: filaVieja?.editada === true && filaVieja.fuente_hash !== huella }`; guardar; borrar las claves de filas que ya no están en `campos`; registrar uso; si guardó o borró algo, `revalidar`; soltar candado con `fallo` = `'N textos sin traducir'` si `fallidos > 0`. El candado se suelta también si algo tira (try/finally).

- [ ] **Step 1: Write the failing tests**

`trabajo.test.ts` (deps falsas con `vi.fn()`):
  - `con el candado tomado no hace nada` → `estado: 'ocupado'`, `traducir` no llamado.
  - `traduce solo lo que falta o cambió` → 3 campos: uno con fila vigente, uno con huella vieja, uno sin fila → `traducir` recibe 2 textos.
  - `una traducción corregida no se pisa mientras el castellano no cambie` → fila `editada: true` con huella vigente → no se traduce.
  - `si el castellano cambió, re-traduce la corregida y la marca para revisar` → fila guardada con `editada: false, revisar: true`.
  - `"Volver a traducir" fuerza la clave aunque esté vigente` → `reTraducir: ['proyecto:description']` → se traduce.
  - `borra las filas de campos que ya no existen` → `borrarClaves` con la clave huérfana.
  - `registra el uso, tira la caché y suelta el candado` → `registrarUso` con el uso; `revalidar` una vez; `soltarCandado` con `{ fallo: null }`.
  - `si la IA deja textos sin traducir, suelta con falla` → `fallidos: 2` → `soltarCandado` con `{ fallo: '2 textos sin traducir' }`, lo traducido igual se guarda.
  - `suelta el candado aunque algo tire` → `guardarFilas` rechaza → la promesa rechaza y `soltarCandado` fue llamado.
  - `sin nada pendiente no llama a la IA ni tira la caché`.

`repo.test.ts` (con `mockSupabase` de `lib/test-helpers/supabase-mock`):
  - `tomarCandado: fila nueva → true`; `fila existente vencida → true`; `en uso → false`.
  - `en modo auto respeta la espera tras una falla; en modo panel no` → el `update` de `'auto'` filtra también `retry_after`, el de `'panel'` no.
  - `soltarCandado con falla deja retry_after 15 minutos después`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run lib/i18n/contenido/trabajo.test.ts lib/i18n/contenido/repo.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** `repo.ts`, `trabajo.ts`, `loadProjectForTranslation` y `ejecutar.ts` (admin client, `crearClienteClaude(process.env)`, `registrarUsoIa` con `origen: 'traduccion'`, `revalidateProjectById`).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm exec vitest run lib/i18n/contenido`
Expected: PASS.

---

### Task 6: El sitio en inglés usa las traducciones y las pide

**Files:**
- Modify: `data/project-repository.ts` (`fetchProjectBySlug`, `getSiteProject`)
- Modify: `app/api/admin/project/idiomas/route.ts`
- Test: `app/api/admin/project/idiomas/route.test.ts`, `data/project-repository.test.ts` (nuevo)

**Interfaces:**
- Consumes: `localizarProyecto` (Task 3), `traducirProyecto` (Task 5), `getLocale` (`lib/i18n/server.ts`).
- Produces: `getSiteProject(slug)` devuelve el proyecto ya localizado al idioma de la página y sin `traducciones`.

Comportamiento:
- `fetchProjectBySlug`: si `parseLocales(project.locales)` incluye `'en'`, suma al `Promise.all` la consulta `content_translations` (`select('locale, clave, fuente_hash, texto')`, `eq('project_id', id)`) y la pone en `mapped.traducciones`. Sin inglés, no consulta.
- `getSiteProject`: después de resolver la vista, `const { project, pendientes } = localizarProyecto(vista.project, await getLocale())`. Si `pendientes > 0`, el locale no es `'es'` y `project.locales` lo incluye: `after(() => traducirProyecto(project.id, { modo: 'auto' }))`. Devuelve la vista con ese `project`.
- `idiomas` PATCH: al activar (`ingles: true`), `after(() => traducirProyecto(projectId, { modo: 'panel' }))`. Al desactivar, nada (las filas quedan para cuando se vuelva a activar).

- [ ] **Step 1: Write the failing tests**
  - `idiomas`: `activar el inglés dispara la traducción del proyecto` (mock de `next/server` `after` que ejecuta el callback y de `@/lib/i18n/contenido/ejecutar`) → `traducirProyecto` llamado con `('p1', { modo: 'panel' })`; `desactivar no traduce`.
  - `data/project-repository.test.ts` (mocks: `server-only`, `next/cache` con `unstable_cache` que llama directo, `next/server` `after`, `@/lib/i18n/server` `getLocale`, `@/lib/supabase/public` con `mockSupabase`, `@/lib/i18n/contenido/ejecutar`):
    - `en inglés devuelve el contenido traducido y sin traducciones adentro`.
    - `con pendientes en inglés programa una traducción automática` → `traducirProyecto` con `{ modo: 'auto' }`.
    - `en castellano no programa nada y tampoco deja traducciones adentro`.
    - `un proyecto sin inglés no consulta content_translations` → `from` nunca llamado con `'content_translations'`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run app/api/admin/project/idiomas data/project-repository.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** según Comportamiento. Si armar `data/project-repository.test.ts` exige mockear demasiado (`mapProject` con filas reales), extraer `vistaLocalizada(vista: SiteProjectView, locale: Locale, programar: (id: string) => void): SiteProjectView` a `lib/i18n/contenido/localizar.ts`, testearla ahí, y dejar en el repositorio solo el cableado (ruling en el ledger).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm exec vitest run app/api/admin/project/idiomas data lib/i18n`
Expected: PASS.

- [ ] **Step 5: Verificación manual** (servidor local, sin escribir en la base desde el navegador): con un proyecto con inglés activado, abrir `/proyecto/<slug>/en`; en el log del servidor, una sola corrida (`[traduccion]`) aunque se recargue varias veces; al terminar, recargar y ver la descripción en inglés. Confirmar que `revalidateTag` dentro de `after()` no tira el error "during render" (en Next 16.2 el `after` corre en fase `'after'`). **Esto gasta llamadas a la IA y escribe en la base de producción: pedirle permiso al usuario antes, o dejarlo para que lo pruebe él.**

---

### Task 7: Planes de pago en inglés en la calculadora

**Files:**
- Modify: `app/api/settings/route.ts` (GET)
- Modify: `hooks/useCalculatorSettings.ts`
- Test: `app/api/settings/route.test.ts`, `hooks/useCalculatorSettings.test.tsx`

**Interfaces:**
- Consumes: `localizarPlanes` (Task 3).
- Produces: `GET /api/settings?projectSlug=<slug>&locale=en` devuelve `financingPlans` traducidos. `useCalculatorSettings(projectSlug)` lee `useLocale()` y cachea por `` `${projectSlug}:${locale}` ``, mandando `&locale=` cuando no es `'es'`.

- [ ] **Step 1: Write the failing tests**
  - `settings GET con locale=en aplica las traducciones de los planes` → con filas de `content_translations` `plan:p1:name` → `financingPlans[0].name` en inglés.
  - `sin locale o con es no consulta content_translations`.
  - `locale desconocido se trata como es`.
  - hook: `en inglés pide los planes con locale=en` → `fetch` llamado con `...&locale=en`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run app/api/settings hooks`
Expected: FAIL.

- [ ] **Step 3: Implement** (la consulta filtra `like('clave', 'plan:%')` y `eq('locale', locale)`).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm exec vitest run app/api/settings hooks`
Expected: PASS.

---

### Task 8: Rutas del panel para las traducciones

**Files:**
- Create: `lib/i18n/contenido/listado.ts`
- Create: `app/api/admin/traducciones/route.ts` (GET, PATCH)
- Create: `app/api/admin/traducciones/traducir/route.ts` (POST)
- Test: `lib/i18n/contenido/listado.test.ts`, `app/api/admin/traducciones/route.test.ts`, `app/api/admin/traducciones/traducir/route.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 5; `requireProjectAccess`, `resolveRequestedProjectId`, `serverError`.
- Produces:
  ```ts
  export type EstadoTraduccion = 'ok' | 'sin-traducir' | 'cambio-original' | 'revisar';
  export type ItemTraduccion = { clave: string; seccion: Seccion; contexto: string; fuente: string; texto: string | null; estado: EstadoTraduccion; editada: boolean };
  export function armarListado(campos: Campo[], filas: FilaTraduccion[]): ItemTraduccion[]; // en el orden de campos
  ```
  Estado: sin fila → `'sin-traducir'`; huella distinta → `'cambio-original'` (texto = la traducción vieja); `revisar` → `'revisar'`; si no, `'ok'`.

Rutas (todas `?projectId=`):
- `GET /api/admin/traducciones` — editor en adelante. Carga el proyecto con el cliente de sesión (`loadProjectForTranslation`), planes y filas `en`; responde `{ activo: boolean, items: ItemTraduccion[], resumen: { total, pendientes } }`. `activo` = el proyecto tiene `'en'` en `locales`.
- `PATCH /api/admin/traducciones` — editor en adelante. Cuerpo `{ clave: string (≤ 300), texto: string (≤ 20000) }`. Recalcula los campos del proyecto; clave inexistente → 404. `texto.trim()` vacío → borra la fila. Si no, upsert `{ fuente, fuente_hash: huella(fuente actual), texto, editada: true, revisar: false }`. Revalida el sitio (`requireProjectAccess(..., { revalidate: true })`). Responde el `ItemTraduccion` actualizado.
- `POST /api/admin/traducciones/traducir` — administrador en adelante; `export const maxDuration = 300`. Cuerpo `{ claves?: string[] }` (≤ 500). Sin inglés activado → 409 `{ error: 'Activá el sitio en inglés primero.' }`. Llama `traducirProyecto(projectId, { modo: 'panel', reTraducir: claves })` y espera. `'ocupado'` → 409 `{ error: 'Ya hay una traducción en curso. Probá en un rato.' }`; si no, 200 con el `ResumenTraduccion`.

- [ ] **Step 1: Write the failing tests**
  - `armarListado`: los cuatro estados; orden igual al de `campos`; una fila huérfana no aparece.
  - GET: `editor puede ver el listado` (`requireProjectAccess` con `minRole` por defecto); `sin acceso → 401`.
  - PATCH: `guarda la corrección como editada con la huella actual`; `vacío borra la fila`; `clave que no existe → 404`; `cuerpo inválido → 400`; `revalida el sitio` (`{ revalidate: true }`).
  - POST traducir: `es de administrador en adelante`; `sin inglés activado → 409`; `ocupado → 409 con el mensaje`; `pasa las claves a re-traducir` → `traducirProyecto('p1', { modo: 'panel', reTraducir: ['proyecto:description'] })`.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run lib/i18n/contenido/listado.test.ts app/api/admin/traducciones`
Expected: FAIL.

- [ ] **Step 3: Implement** según Interfaces.

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm exec vitest run lib/i18n/contenido app/api/admin/traducciones`
Expected: PASS.

---

### Task 9: Pantalla "Traducciones" del panel

**Files:**
- Create: `app/admin/(authenticated)/(project)/sitio/traducciones/page.tsx`
- Create: `components/admin/traducciones/TraduccionesPanel.tsx`
- Modify: `components/admin/SitioEnIngles.tsx` (texto y link)
- Test: `components/admin/traducciones/TraduccionesPanel.test.tsx`, `components/admin/SitioEnIngles.test.tsx`

**Interfaces:**
- Consumes: rutas de Task 8; `useActiveProjectId`/`withActiveProject` (`lib/active-project-context`), `useToast`, `useProjectRole()` + `hasRole(role, 'administrador')` (igual que `settings/page.tsx`) para mostrar los botones que gastan IA.
- Produces: pantalla en `/admin/sitio/traducciones`.

Diseño (siguiendo el panel: tarjetas `border-[#ECE9E3]`, `brand-700`, tipografía de `settings/page.tsx`):
- Encabezado "Traducciones" + bajada "Lo que cargaste, en inglés. Se traduce solo; corregí lo que quieras y se guarda al instante." y, para administradores, botón "Traducir ahora" (deshabilitado mientras corre, con "Traduciendo…"; al terminar, toast "Listo: N textos traducidos." o el error de la ruta, y recarga el listado).
- Sin inglés activado: aviso "El sitio en inglés está apagado." con link a `/admin/settings`, sin listado.
- Filtro: "Todo" / "Para revisar" (estados distintos de `'ok'`), con el número de pendientes.
- Agrupado por `seccion` con títulos: Proyecto, Sitio, Avance de obra, Amenities, Unidades, Pisos, Recorridos 360°, Ubicación, Otros. Cada ítem: `contexto` arriba; castellano a la izquierda (solo lectura); inglés a la derecha en `textarea` autoajustable (en mobile, uno debajo del otro). Marcas: "Sin traducir" (`'sin-traducir'`), "Cambió el original, revisá la traducción" (`'cambio-original'` y `'revisar'`), "Corregida" (`editada`). Para administradores, botón chico "Volver a traducir" por ítem (llama a traducir con `claves: [clave]`).
- Autoguardado: PATCH 800 ms después de dejar de tipear y al salir del campo; reemplaza el ítem con la respuesta. Error → toast "No se pudo guardar la traducción." y el texto queda en el campo.
- `SitioEnIngles`: la bajada pasa a "Tu sitio también en inglés, en /en, con un selector de idioma. Lo que cargaste se traduce solo con IA." y, si está activo, un link "Revisar traducciones" a `/admin/sitio/traducciones`.

- [ ] **Step 1: Write the failing tests** (`fetch` mockeado):
  - `muestra castellano e inglés agrupados por sección`.
  - `marca lo sin traducir y lo que cambió`.
  - `"Para revisar" deja solo los pendientes`.
  - `corregir guarda solo después de dejar de tipear` (fake timers: dos cambios seguidos → un PATCH con el último texto, cuerpo `{ clave, texto }`).
  - `un editor no ve "Traducir ahora" ni "Volver a traducir"`.
  - `"Traducir ahora" avisa cuántos textos tradujo y recarga`.
  - `sin inglés activado muestra el aviso con link a Configuración`.
  - `SitioEnIngles` activo → link "Revisar traducciones" a `/admin/sitio/traducciones`; apagado → sin link.

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm exec vitest run components/admin/traducciones components/admin/SitioEnIngles.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement** según Diseño (la página es `'use client'` como `sitio/page.tsx`, con `Skeleton` mientras carga y `ErrorState` si falla el GET).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm exec vitest run components/admin`
Expected: PASS.

---

### Task 10: Verificación final

- [ ] **Step 1:** `pnpm exec vitest run` → todo verde (la suite entera; anotar el total).
- [ ] **Step 2:** `pnpm exec tsc --noEmit -p .` → sin errores.
- [ ] **Step 3:** `pnpm lint` → 0 errores.
- [ ] **Step 4:** `pnpm build` → OK.
- [ ] **Step 5:** Revisión final de toda la etapa (Opus) con este plan, la spec y el Review Focus; una sola pasada de arreglos con TDD.
- [ ] **Step 6:** Commit único al final, solo cuando el usuario lo pida:
```bash
git add supabase/schema.sql supabase/traducciones.test.ts lib/i18n/contenido data/project-repository.ts types/index.ts lib/whatsapp-bot app/api/admin/traducciones app/api/admin/project/idiomas app/api/settings hooks/useCalculatorSettings.ts "app/admin/(authenticated)/(project)/sitio/traducciones" components/admin/traducciones components/admin/SitioEnIngles.tsx components/admin/SitioEnIngles.test.tsx
git commit -m "Sitio en inglés, etapa 2: el contenido de la desarrolladora traducido con IA"
```
