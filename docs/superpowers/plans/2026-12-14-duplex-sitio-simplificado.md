# Sitio de dúplex simplificado — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tres interruptores por proyecto (recorrido del proyecto, plano conjunto, listado de unidades) para que el sitio de un dúplex vaya directo a la unidad, muestre todas las unidades en una imagen y no tenga listado con filtros.

**Architecture:** Una columna `projects.site_display jsonb` guarda los tres ajustes y la imagen compartida. Una sola función pura, `resolveSiteDisplay()` (lib/site-display.ts), decide qué ve el sitio, con defaults por tipo y caídas seguras; todo el sitio (barra, portada, páginas, sitemap) le pregunta a ella. El plano conjunto se arma en el servidor como un piso virtual y lo dibuja el mismo FloorPlanViewer.

**Tech Stack:** Next.js (app router, server components), React, TypeScript, Supabase (Postgres jsonb), zod, vitest + Testing Library, pnpm.

**Spec:** docs/superpowers/specs/2026-12-14-duplex-sitio-simplificado-design.md

## Global Constraints

- Trabajar directo en `main` de `my-app`, sin worktrees ni ramas; `git fetch` + fast-forward antes de empezar.
- No commitear ni pushear hasta que el usuario lo pida: los pasos "Commit" de este plan quedan como "dejar listo para commit" (verificar `git status`).
- Dev y prod comparten la base de Supabase: no tocar el admin en el navegador para probar (guarda solo). El SQL se le pasa al usuario como una sentencia suelta.
- Identidad de unidades en el sitio: `Unit.dbId`. `Unit.id` es el código y se repite entre dúplex. Links a `/unidad/` con `unitPathSegment(unit, project.units)`.
- Textos del sitio público en es y en (`lib/i18n/messages/{es,en}/sitio.ts`); el admin solo en castellano.
- `html { font-size: 18px }`: medidas nuevas del sitio en px o en las variables del tema.
- Valores por defecto: `projectTour` = `false` si `canonicalProjectType(projectType) === 'duplex'`, si no `true`; `unitsPlan` = `'per-building'`; `unitsList` = `true`.
- SQL: `alter table projects add column if not exists site_display jsonb;`
- Tests: `pnpm vitest run <archivo>`; antes de cerrar cada tarea, `pnpm vitest run` completo y `pnpm lint`.

## Review Focus

1. **Códigos repetidos en el plano conjunto** (Manantiales dos tiene dos "Modelo A"): elegir o pasar por encima de una unidad no ilumina la otra, y "Ingresar a la unidad" abre la correcta. Tests en las tareas 4 y 5.
2. **Unidades agregadas o borradas después de ubicarlas:** si se agrega una unidad, el plano conjunto queda incompleto y el sitio vuelve a una imagen por dúplex, sin romperse. Una clave de una unidad borrada se ignora. Test en la tarea 1.
3. **Links viejos con los interruptores apagados:** `/recorrido?capitulo=…` y `/unidades?modelo=…` redirigen, no dan 404. `?embed=true` sigue sirviendo el capítulo. Tests en las tareas 2 y 3.
4. **Listado apagado sin ningún plano cargado:** el listado se sigue mostrando y "Unidades" sigue llevando a `/unidades`. Test en la tarea 1.
5. **Dos guardados a la vez** (la tarjeta de Configuración y el editor del plano conjunto): el PATCH mezcla las claves y no pisa la otra. Test en la tarea 1.

---

### Task 1: Datos y resolución de `site_display`

**Files:**
- Modify: `supabase/schema.sql` (agregar el `alter table` de Global Constraints junto a `project_tour_settings`)
- Modify: `types/index.ts` (cerca de `ProjectTourSettings`, línea ~712; campo en `Project`, línea ~707)
- Modify: `types/database.ts:35` (`site_display?: SiteDisplay | null`)
- Modify: `data/project-repository.ts:254` (`siteDisplay: project.site_display ?? null`)
- Modify: `app/api/admin/project/route.ts:68` y `:274` (schema + merge)
- Create: `lib/site-display.ts`
- Test: `lib/site-display.test.ts`, `app/api/admin/project/route.test.ts`

**Interfaces:**
- Produces (types/index.ts):
  ```ts
  export interface CombinedPlanUnit { polygon?: { x: number; y: number }[]; x: number; y: number }
  /** units: clave = Unit.dbId. x/y y polígono en % sobre imageUrl. */
  export interface CombinedPlan { imageUrl: string; units: Record<string, CombinedPlanUnit> }
  export interface SiteDisplay {
    projectTour?: boolean;
    unitsPlan?: 'per-building' | 'combined';
    unitsList?: boolean;
    combinedPlan?: CombinedPlan | null;
  }
  // Project: siteDisplay?: SiteDisplay | null;
  ```
- Produces (lib/site-display.ts):
  ```ts
  export type SiteDisplaySource = Pick<Project, 'projectType' | 'saleMode' | 'siteDisplay' | 'units' | 'buildings'>;
  export interface ResolvedSiteDisplay {
    projectTour: boolean;
    /** null = el sitio muestra una imagen por edificio. */
    combinedPlan: CombinedPlan | null;
    unitsList: boolean;
    /** Edificio al que lleva "Plano de unidades" / "Unidades" sin listado; null si no hay plano. */
    plansBuildingId: string | null;
  }
  export function resolveSiteDisplay(p: SiteDisplaySource): ResolvedSiteDisplay;
  export function combinedPlanStatus(p: SiteDisplaySource): { offered: boolean; missingImage: boolean; unplaced: Unit[] };
  export function unitsPageHref(p: SiteDisplaySource, basePath: string): string;
  ```
- PATCH `/api/admin/project` acepta `siteDisplay` parcial: las claves que llegan reemplazan a las guardadas y las que no llegan se conservan; `combinedPlan: null` la borra.

Reglas que fija esta tarea:
- `offered` = `!hasFloorStep && buildings.length > 1`.
- `combinedPlan` resuelto ≠ null solo si `offered`, `unitsPlan === 'combined'`, `imageUrl` no vacío y todas las `units` tienen entrada por `dbId`. Las claves sobrantes (unidades borradas) no importan.
- `plansBuildingId`: si `!hasUnitStep` → null; si hay `combinedPlan` → `buildings[0].id`; si no, el primer edificio con algún `floor.planImage` (la misma regla que hoy está en `app/proyecto/[slug]/layout.tsx:85`, que pasa a usar esta).
- `unitsList` = `(siteDisplay?.unitsList ?? true) || plansBuildingId === null`.
- `unitsPageHref`: `unitsList` → `${basePath}/unidades`; si no, `${basePath}/edificio/${plansBuildingId}`.

- [ ] **Step 1: Escribir los tests que fallan** en `lib/site-display.test.ts`, con un helper `project(over)` como el de `lib/project-content.test.ts`:
  - `projectTour por defecto: false en duplex, true en edificio; el valor guardado gana`
  - `combinedPlan: null con unitsPlan per-building, sin imagen, con una unidad sin ubicar o con un solo edificio; el plan cuando todas tienen entrada (aunque sobre una clave de una unidad borrada)`
  - `combinedPlanStatus: unplaced lista las unidades sin entrada; offered false en edificio (hasFloorStep)`
  - `unitsList: false solo si está apagado y hay plano; sin ningún planImage sigue true`
  - `plansBuildingId: buildings[0] con plano conjunto; primer edificio con planImage si no; null en casa`
  - `unitsPageHref: /unidades o /edificio/<plansBuildingId>`
- [ ] **Step 2:** `pnpm vitest run lib/site-display.test.ts` → FAIL (módulo inexistente).
- [ ] **Step 3:** Agregar los tipos, el mapeo en `mapProject`, la columna en `schema.sql` e implementar `lib/site-display.ts` con las reglas de arriba (`getProjectTypeConfig` para `hasFloorStep`/`hasUnitStep`, `canonicalProjectType` para el default).
- [ ] **Step 4:** `pnpm vitest run lib/site-display.test.ts` → PASS.
- [ ] **Step 5: Test del PATCH** en `app/api/admin/project/route.test.ts`, siguiendo el patrón del archivo para `projectTourSettings`: `siteDisplay parcial se mezcla con lo guardado` (guardado `{ unitsList: false }`, llega `{ projectTour: true }` → update con `{ unitsList: false, projectTour: true }`) y `rechaza unitsPlan desconocido` (400).
- [ ] **Step 6:** Implementar en la ruta: zod `siteDisplay: z.object({ projectTour: z.boolean().optional(), unitsPlan: z.enum(['per-building','combined']).optional(), unitsList: z.boolean().optional(), combinedPlan: z.object({ imageUrl: safeUrl, units: z.record(z.string().max(100), z.object({ polygon: z.array(point).max(200).optional(), x: z.number().min(0).max(100), y: z.number().min(0).max(100) })).refine(r => Object.keys(r).length <= 500) }).nullable().optional() }).optional()`. Antes del update, leer `site_display` actual y guardar `{ ...actual, ...body.siteDisplay }`.
- [ ] **Step 7:** `pnpm vitest run app/api/admin/project/route.test.ts` → PASS.
- [ ] **Step 8:** Dejar listo para commit.

### Task 2: Recorrido del proyecto apagable y entrada directa al 360° de la unidad

**Files:**
- Modify: `lib/project-content.ts` (`ContentSource` suma `'siteDisplay'`; `tour` exige `resolveSiteDisplay(p).projectTour`)
- Modify: `lib/site-display.ts` (agregar `unitTourHref`)
- Modify: `app/proyecto/[slug]/page.tsx:122` (botón secundario)
- Modify: `app/proyecto/[slug]/recorrido/page.tsx` (redirect)
- Modify: `components/unit/UnitViewer.tsx:196` (orden de pestañas) y `app/proyecto/[slug]/edificio/[buildingId]/unidad/[unitId]/page.tsx` (prop)
- Modify: `lib/i18n/messages/{es,en}/sitio.ts` (clave `portada.recorrer360`: es "Recorrer en 360°", en "360° walkthrough")
- Test: `lib/project-content.test.ts`, `lib/site-display.test.ts`, `app/proyecto/[slug]/recorrido/page.test.tsx` (nuevo)

**Interfaces:**
- Consumes: `resolveSiteDisplay`, `unitsPageHref` (Task 1); `buildProjectTour`, `typologyKey` (lib/project-tour.ts).
- Produces:
  ```ts
  /** Ficha de la unidad representativa en ?tab=tour360 si hay una sola tipología con 360 (por nombre de modelo, juntando dúplex);
   *  unitsPageHref si hay varias; null si ninguna unidad tiene 360. Ignora capítulos ocultos y el interruptor. */
  export function unitTourHref(p: SiteDisplaySource & ProjectTourSource, basePath: string): string | null;
  // UnitViewer: prop nueva `tourFirst?: boolean`: la pestaña tour360 pasa adelante en visibleTabs.
  ```
- Como hero, Explorar 3D (`MasterplanCtaSection`), menú (`exploreCardsFor` vía `hasTour`) y sitemap ya dependen de `content.tour`, con el cambio en `projectHasContent` alcanza para esos cuatro.

- [ ] **Step 1: Tests que fallan:**
  - `project-content.test.ts`: `tour: false en duplex sin site_display aunque haya capítulos; true si siteDisplay.projectTour es true`.
  - `site-display.test.ts`: `unitTourHref: con las 4 unidades "Modelo único" en 2 edificios devuelve /edificio/<b>/unidad/<seg>?tab=tour360 de la representativa; con dos modelos devuelve unitsPageHref; sin tourData devuelve null`.
  - `recorrido/page.test.tsx` (mockear `getSiteProjectBySlug`, `getProjectBasePath` y `next/navigation` como en `app/proyecto/[slug]/layout.test.tsx`): `con el recorrido apagado redirige a unitTourHref`, `con ?embed=true y apagado sigue sirviendo el capítulo` y `con el recorrido apagado y sin 360 redirige a unitsPageHref`.
- [ ] **Step 2:** Correr los tres archivos → FAIL.
- [ ] **Step 3:** Implementar. En `/recorrido`: si `!resolveSiteDisplay(project).projectTour && query.embed !== 'true'`, hacer `redirect(unitTourHref(...) ?? unitsPageHref(...))`. Hero: `secondary = content.tour ? <Tour 360°> : (href = unitTourHref(project, basePath)) ? { href, label: t('sitio.portada.recorrer360') } : undefined`. Ficha: `tourFirst={!resolveSiteDisplay(project).projectTour}`.
- [ ] **Step 4:** Correr los tres archivos → PASS; `pnpm vitest run components/tour lib/project-tour.test.ts` sigue verde.
- [ ] **Step 5:** Dejar listo para commit.

### Task 3: Listado de unidades apagable

**Files:**
- Modify: `lib/project-nav.ts` (`ProjectNavInfo.unitsList: boolean`; `projectNavHrefs(basePath, singleUnit?, plansBuildingId?, unitsList = true)`)
- Modify: `app/proyecto/[slug]/layout.tsx` (usa `resolveSiteDisplay` para `plans`, `unitsList` y la tarjeta "Plano de unidades")
- Modify: `components/ui/ProjectChrome.tsx` (pasa `unitsList` a la info)
- Modify: `components/ui/ProjectMenu.tsx:93` (`exploreCardsFor`: sin tarjeta de plano si `!info.unitsList`, porque "Unidades" ya lleva ahí)
- Modify: `app/proyecto/[slug]/page.tsx:124`, `components/project-landing/MasterplanCtaSection.tsx:46`, `components/project-landing/TypologiesSection.tsx:89,164,216` → `unitsPageHref(project, basePath)`
- Modify: `lib/project-tour.ts:212` (`typologyUnitsHref` y `ChapterViewContext` suman `unitsListHref?: string`; si viene, se usa en lugar de `/unidades?modelo=`) y `app/proyecto/[slug]/recorrido/page.tsx` (lo pasa cuando el listado está apagado)
- Modify: `components/aerial/AerialView.tsx:525` (prop `unitsHref`) y su página `app/proyecto/[slug]/masterplan/page.tsx`
- Modify: `components/floorplan/FloorPlanViewer.tsx:1583` ("Ver lista" solo si la prop nueva `showUnitsList` es true) y `FloorPlanWrapper` / `app/proyecto/[slug]/edificio/[buildingId]/page.tsx`
- Modify: `components/unit/UnitMobileView.tsx:321` ("Ver N más" solo con `showUnitsList`), a través de `UnitViewer` y la página de la unidad; `backHref` solo si `volver && unitsList`
- Modify: `app/proyecto/[slug]/unidades/page.tsx` (redirect) y `app/sitemap.ts:62`
- Test: `lib/project-nav.test.ts` (crear si no existe), `components/ui/Navbar.test.tsx`, `app/sitemap.test.ts`, `app/proyecto/[slug]/unidades/page.test.tsx` (nuevo), `lib/project-tour.test.ts`

**Interfaces:**
- Consumes: `resolveSiteDisplay`, `unitsPageHref` (Task 1).
- Produces: `projectNavHrefs(...).units` = `/edificio/<plansBuildingId>` cuando `unitsList === false` y hay `plansBuildingId`; `ProjectNavInfo.unitsList`.

- [ ] **Step 1: Tests que fallan:**
  - `project-nav.test.ts`: `units va a /edificio/<id> con unitsList false; a /unidades por defecto; singleUnit gana siempre`.
  - `Navbar.test.tsx`: `con unitsList false el link "Unidades" sigue y apunta al plano; Explorar 3D no ofrece "Plano de unidades"`.
  - `sitemap.test.ts`: `sin /unidades con el listado apagado; sin /recorrido en un dúplex por defecto`.
  - `unidades/page.test.tsx`: `con el listado apagado redirige a /edificio/<id> (la query de filtros se descarta); sin plano cargado renderiza el listado`.
  - `project-tour.test.ts`: `typologyUnitsHref usa unitsListHref cuando viene`.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar los cambios de la lista de archivos. Grep de control: `grep -rn "/unidades" app components lib | grep -v test` solo debe dejar `unitsPageHref`, `projectNavHrefs`, la página `/unidades`, `UnitsListView` y los textos del bot.
- [ ] **Step 4:** Correr → PASS; `pnpm vitest run` completo.
- [ ] **Step 5:** Dejar listo para commit.

### Task 4: El plano identifica unidades por `dbId`

Es requisito del plano conjunto: en un piso real los códigos son únicos, pero en el piso virtual se repiten ("Modelo A" en los dos dúplex).

**Files:**
- Modify: `lib/floor-explorer.ts` (helper nuevo)
- Modify: `components/floorplan/FloorPlanViewer.tsx` (líneas 220, 393, 400, 414, 453, 726, 1239–1244, 1362–1372, 1412–1425, 1443, 1464, 1492, 1618, 1709, 1757, 1767), `FloorPlanPanels.tsx`, `MobileUnitPanels.tsx`, `UnitSheet.tsx` (las mismas comparaciones)
- Test: `lib/floor-explorer.test.ts`

**Interfaces:**
- Produces (lib/floor-explorer.ts):
  ```ts
  /** La pastilla de la unidad: primero por dbId (plano conjunto), después por código (piso real, único por piso). */
  export function unitDotFor(dots: UnitDot[], unit: Pick<Unit, 'id' | 'dbId'>): UnitDot | undefined;
  /** La unidad de una pastilla, con la misma regla. */
  export function unitForDot(units: Unit[], dot: Pick<UnitDot, 'unitId'>): Unit | undefined;
  ```
- Regla: `hoveredUnit` guarda `dbId`; toda comparación de identidad entre unidades usa `dbId`; las de pastilla ↔ unidad usan los dos helpers.

- [ ] **Step 1: Tests que fallan** en `floor-explorer.test.ts`: `unitDotFor encuentra por dbId aunque otra unidad tenga el mismo código`, `unitDotFor cae al código en un piso real` y `unitForDot con dos "Modelo A" devuelve la del dbId de la pastilla`.
- [ ] **Step 2:** `pnpm vitest run lib/floor-explorer.test.ts` → FAIL.
- [ ] **Step 3:** Implementar los helpers y reemplazar las comparaciones listadas. `grep -n "\.id ===\|=== .*\.id\b\|d.unitId ===" components/floorplan/*.tsx` no debe dejar comparaciones de identidad de unidades por código.
- [ ] **Step 4:** Correr el test → PASS. Revisar en el navegador, sin tocar el admin, `/proyecto/torre-i/edificio/torre-i` y el plano de `duplex-rincones-de-manantiales-2`: elegir, pasar por encima e "Ingresar a la unidad" funcionan igual que antes.
- [ ] **Step 5:** Dejar listo para commit.

### Task 5: Plano conjunto en el sitio

**Files:**
- Create: `lib/combined-plan.ts`
- Modify: `app/proyecto/[slug]/edificio/[buildingId]/page.tsx`
- Modify: `components/floorplan/FloorPlanWrapper.tsx`, `components/floorplan/FloorPlanViewer.tsx`
- Test: `lib/combined-plan.test.ts`

**Interfaces:**
- Consumes: `resolveSiteDisplay` (Task 1), `unitDotFor`/`unitForDot` (Task 4).
- Produces (lib/combined-plan.ts):
  ```ts
  export const COMBINED_FLOOR_ID = 'conjunto';
  /** Piso virtual (id COMBINED_FLOOR_ID, number 1, label '', planImage = plan.imageUrl, unitDots { unitId: dbId, x, y })
   *  y las unidades con `polygon` reemplazado por el del plan. buildingId y el resto de la unidad no cambian. */
  export function buildCombinedPlanView(units: Unit[], plan: CombinedPlan): { floor: Floor; units: Unit[] };
  ```
- FloorPlanViewer, prop nueva `combined?: { floor: Floor; buildingNames: Record<string, string> }`. Con esa prop:
  - `floor` es `combined.floor`;
  - `unitsOnFloor` y `buildingUnits` son todas las unidades;
  - no hay selector de edificio ni de piso;
  - la unidad elegida al entrar es la primera del `building.id` de la URL;
  - las rutas a la ficha y a compartir (líneas 316, 541, 549) usan `selectedUnit.buildingId`;
  - el nombre del encabezado (línea 706) es `combined.buildingNames[selectedUnit.buildingId]`;
  - las relaciones de aspecto se precargan también para `combined.floor.planImage`.

- [ ] **Step 1: Tests que fallan** en `combined-plan.test.ts`: `buildCombinedPlanView: pastillas con unitId = dbId y polígono del plan`, `dos unidades "Modelo A" de distintos edificios quedan las dos, con su buildingId` y `no muta las unidades de entrada`.
- [ ] **Step 2:** `pnpm vitest run lib/combined-plan.test.ts` → FAIL.
- [ ] **Step 3:** Implementar `lib/combined-plan.ts`. En `BuildingPage`: `const { combinedPlan } = resolveSiteDisplay(project)`; si hay plan, pasar `units` = las de `buildCombinedPlanView`, `combined = { floor, buildingNames }` y `buildings = []`. Implementar la prop en el visor con las reglas de arriba.
- [ ] **Step 4:** Correr el test → PASS; `pnpm vitest run` completo.
- [ ] **Step 5:** Revisión en el navegador con un `site_display` de prueba armado en memoria, sin escribir en la base: forzarlo en `mapProject` solo en local y revertirlo antes de cerrar la tarea. Las 4 unidades se ven en una imagen, cada ficha dice su dúplex, "Ingresar a la unidad" abre la correcta y en el celular se puede hacer zoom y mover la imagen.
- [ ] **Step 6:** Dejar listo para commit.

### Task 6: Tarjeta "Cómo se muestra el sitio" en Configuración

**Files:**
- Create: `app/api/admin/project/site-display/route.ts`
- Create: `components/admin/SiteDisplaySection.tsx`
- Modify: `app/admin/(authenticated)/(project)/settings/page.tsx` (después de `BotonConsulta`, línea ~214)
- Test: `app/api/admin/project/site-display/route.test.ts`, `components/admin/SiteDisplaySection.test.tsx`

**Interfaces:**
- Consumes: `resolveSiteDisplay`, `combinedPlanStatus` (Task 1); PATCH `siteDisplay` (Task 1).
- Produces: `GET /api/admin/project/site-display` (acceso con `resolveRequestedProjectId` + `requireProjectAccess` + `loadProjectForTranslation`, como `app/api/admin/project/tour/route.ts`) →
  ```ts
  {
    siteDisplay: SiteDisplay | null;
    resolved: ResolvedSiteDisplay;
    status: { offered: boolean; missingImage: boolean; unplaced: { dbId: string; code: string; buildingName: string }[] };
    buildingLabel: string;
    hasPlan: boolean;
  }
  ```
  `hasPlan` = `resolved.plansBuildingId !== null`.
- Textos fijos de la tarjeta:
  - Título: «Cómo se muestra el sitio».
  - «Recorrido del proyecto» (interruptor): «Los capítulos 360° de espacios comunes y una unidad por tipología. Apagado, el sitio lleva directo al 360° de cada unidad.»
  - «Plano de unidades» (dos opciones, solo si `status.offered`): «Una imagen por {buildingLabel en minúscula}» / «Todas en una imagen».
    - Con `combined` elegido e incompleto: «Falta la imagen compartida.» o «Faltan ubicar: {códigos con su dúplex}.», más «Mientras tanto el sitio muestra una imagen por {buildingLabel en minúscula}.»
    - Link «Cargar imagen y ubicar unidades» → `/admin/edificios/plano-conjunto`.
  - «Listado de unidades» (interruptor): «La página con filtros. Apagado, «Unidades» lleva al plano.»
    - Sin `hasPlan`, deshabilitado con «Hace falta un plano cargado para poder apagarlo.»
- Guardado: cada cambio manda solo su clave (`{ siteDisplay: { unitsList: false } }`), en fila y con vuelta atrás si falla, como `send` en `components/admin/inmersivo/ProjectTourSettingsSection.tsx:55`.

- [ ] **Step 1: Tests que fallan:**
  - Ruta: `devuelve resolved con projectTour false en un dúplex sin site_display` y `status.unplaced con código y dúplex`.
  - Componente (mockear fetch como en `ProjectTourSettingsSection.test.tsx`): `en un edificio no muestra «Plano de unidades»`, `apagar el listado manda solo { siteDisplay: { unitsList: false } }`, `sin plano el interruptor del listado está deshabilitado con su aviso` y `combined incompleto muestra los códigos que faltan`.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar la ruta, el componente (estilo de las tarjetas de `settings/page.tsx`: `rounded-2xl border border-gray-200 bg-white`, encabezado `text-[15px] font-semibold`) y montarlo.
- [ ] **Step 4:** Correr → PASS.
- [ ] **Step 5:** Dejar listo para commit.

### Task 7: Editor del plano conjunto

**Files:**
- Create: `app/admin/(authenticated)/(project)/edificios/plano-conjunto/page.tsx`
- Create: `components/admin/CombinedPlanEditor.tsx`
- Modify: `lib/combined-plan.ts` (agregar `seedCombinedPlan`)
- Modify: `app/api/admin/project/site-display/route.ts` (sumar a la respuesta lo que necesita el editor)
- Test: `lib/combined-plan.test.ts`, `components/admin/CombinedPlanEditor.test.tsx`

**Interfaces:**
- Consumes: `PolygonCanvas` (components/admin/PolygonCanvas.tsx: `imageUrl`, `shapes`, `activeId`, `mode`, `onPointsChange`, `pinPoint`, `onPinPlace`, `onShapeSelect`, `apiRef`), `ImageUploader`, PATCH `siteDisplay.combinedPlan` (Task 1), GET de la Task 6.
- Produces:
  ```ts
  /** Suma al plan las unidades que todavía no tiene, con su forma y su pastilla de origen. Nunca pisa una ya ubicada.
   *  Sin pastilla de origen: x/y = centroide del polígono. Sin polígono ni pastilla: se saltea. */
  export function seedCombinedPlan(
    plan: CombinedPlan,
    from: { dbId: string; polygon?: { x: number; y: number }[]; dot?: { x: number; y: number } }[],
  ): CombinedPlan;
  ```
- La respuesta del GET suma:
  - `units: { dbId, code, buildingId, buildingName, polygon?, dot? }[]` (`dot` sale de `unitDotFor` sobre el piso de la unidad);
  - `sourceImages: { url, label, buildingId? }[]`, que junta los `planImage` de cada dúplex (con `buildingId`) y las vistas aéreas.

Comportamiento del editor:
- **Imagen:** se sube una, o se elige de `sourceImages`. Si la elegida tiene `buildingId`, se corre `seedCombinedPlan` con las unidades de ese dúplex.
- **Lista de unidades:** agrupada por dúplex, con estado «Ubicada» o «Sin ubicar».
- **Dibujo:** se dibuja la forma de la unidad activa, con modo rectángulo por defecto como `FloorUnitsDelimiter`, y la pastilla es opcional (sin pastilla, x/y = centroide).
- **Guardado:** cada unidad se guarda al completar su forma, mandando `{ siteDisplay: { combinedPlan } }` completo, en fila, a partir de lo último guardado.
- **Volver:** un link lleva a Configuración.

- [ ] **Step 1: Tests que fallan:**
  - `seedCombinedPlan`: `suma solo las que faltan`, `no pisa una ya ubicada`, `sin pastilla usa el centroide` y `saltea las que no tienen forma ni pastilla`.
  - Editor: `elegir el plano de Dúplex 1 ubica sus dos unidades y deja «Sin ubicar» las de Dúplex 2` y `guardar manda combinedPlan con la unidad nueva y las anteriores`.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr → PASS; `pnpm vitest run` completo y `pnpm lint`.
- [ ] **Step 5:** Dejar listo para commit.

### Task 8: Puesta en marcha

- [ ] **Step 1:** Pasarle al usuario el SQL de Global Constraints para que lo corra en Supabase. Hasta que lo corra, el sitio funciona con los valores por defecto (la columna falta → `siteDisplay` undefined) y guardar desde la tarjeta falla.
- [ ] **Step 2:** Verificar contra la base, solo leyendo, que la columna existe: `select site_display from projects limit 1`.
- [ ] **Step 3:** Apagar el listado en Manantiales dos: pasarle al usuario `update projects set site_display = coalesce(site_display, '{}'::jsonb) || '{"unitsList": false}'::jsonb where slug = 'duplex-rincones-de-manantiales-2';`. La otra opción es que lo apague él desde Configuración.
- [ ] **Step 4:** En el sitio de Manantiales dos, mirar sin tocar el admin:
  - la portada no tiene «Tour 360°» y tiene «Recorrer en 360°», que abre la ficha en 360°;
  - la barra queda Proyecto · Unidades · Ubicación, y «Unidades» lleva al plano;
  - `/recorrido` y `/unidades` redirigen.
  
  Tener en cuenta la caché de 1 h por proyecto: reiniciar dev o guardar algo antes de mirar.
- [ ] **Step 5:** Actualizar la memoria `duplex-sitio-simplificado.md` con el estado y avisarle al usuario que queda para commitear cuando lo pida.
