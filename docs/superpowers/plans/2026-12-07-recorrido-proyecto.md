# Recorrido 360° del proyecto completo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the public `/recorrido` into one tour of the whole project. It has chapters: common areas, amenities per tower, and one unit per typology. It loads fast: light previews are pinned first, the full image comes when a scene is shown, and nearby scenes are prefetched.

**Architecture:**
- A pure `lib/project-tour.ts` builds the chapter list from the mapped `Project`. It is used by:
  - the public page;
  - the nav content flags;
  - the admin.
- It also resolves URLs (`capitulo`, `escena`, `focus`, `embed`) into what to show.
- The public page builds client-ready chapter views on the server, with i18n titles, the minimap model and the sun orientation. A new client `ProjectTour` renders:
  - a chapter bar;
  - one `VirtualTour` per chapter (remounted with `key` and a short fade);
  - a footer with "Ver unidades", "Siguiente" and the contact CTA.
- `VirtualTour` gets two-level sources, pins only previews, prefetches neighbor scenes and reports `onNodeChange`.
- Previews are made in the browser at upload time. A small in-memory registry hands them to the code that creates nodes.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind v4, Marzipano, Supabase, vitest + @testing-library/react (`// @vitest-environment jsdom`), pnpm, sharp (backfill script only).

**Spec:** `docs/superpowers/specs/2026-12-07-recorrido-proyecto-design.md`

## Global Constraints

- **Prod writes:**
  - Never run SQL or storage writes against prod. The only SQL is `alter table public.projects add column if not exists project_tour_settings jsonb;`. Hand it to the user, and also save it in `docs/sql/2026-12-07-project-tour-settings.sql`.
  - The user runs the backfill script.
- **Commits:** commit only when the user asks. Don't commit per task; the last task ends ready to commit. Work on `main` of my-app (`git fetch` first). No worktrees or branches.
- **Old links keep working:**
  - `?focus=`;
  - `?embed=true`;
  - `/proyecto/[slug]/edificio/[id]/recorrido`;
  - the AmenitiesTab iframes.
- **Copy:**
  - Public copy goes through `lib/i18n/messages/{es,en}/sitio.ts`, in rioplatense Spanish with voseo.
  - Admin copy is plain Spanish strings, not i18n.
- **Cache:** settings changes must revalidate the project cache tag (`project:<slug>`). Reuse `revalidateProjectBySlug` through the existing `PATCH /api/admin/project`.
- **Non-destructive:** the backfill only fills missing `previewUrl`. Before writing, it re-reads the row and never overwrites a value someone loaded by hand.
- **Browser checks:** read-only. Admin inputs autosave to the shared Supabase; verify with tests.
- **Cache-control header** for new panorama uploads (full image and preview): `public, max-age=31536000, immutable`.
- **Preview:**
  - JPEG, 1024 × 512, quality 0.6.
  - Marzipano levels: `[{ width: 1024 }, { width: 4096 }]` with a preview, `[{ width: 4096 }]` without one.
- **Commands:**
  - tests: `pnpm vitest run <path>`;
  - typecheck: `npx tsc --noEmit -p .`;
  - lint: `npx eslint <files>`.

## Review Focus

1. **Repeated unit codes across towers.** "101" can exist in Torre A and Torre B. Settings key representatives by `Unit.dbId`, and chapter ids stay unique. Pinned in Task 1.
2. **Typology names that slugify alike.** "Dúplex A" and "Duplex-A" in one tower, or a typology slugged `espacios-comunes`, must get distinct chapter ids (suffix `-2`, `-3`). Pinned in Task 1.
3. **Deep link to a scene that no longer exists.** `?capitulo=x&escena=gone` opens chapter x at its own start node, with no error. Pinned in Task 1 (`resolveTourEntry`) and Task 6.
4. **Every chapter hidden in the admin.** In that case:
   - bare `/recorrido` → 404;
   - `content.tour` is false, so there is no menu item;
   - `?capitulo=<hidden id>` still opens that chapter alone.

   Pinned in Task 1 and Task 8.
5. **Broken tours.** An `initialNodeId` pointing to a missing node starts at `nodes[0]`. A tour with zero nodes produces no chapter. Pinned in Task 1.

---

### Task 1: Chapter builder and URL resolution (pure)

**Files:**
- Create: `lib/project-tour.ts`
- Test: `lib/project-tour.test.ts`
- Modify: `types/index.ts`. Add `ProjectTourSettings`, `Project.projectTourSettings?: ProjectTourSettings | null` and `TourNode.previewUrl?: string`. The doc comment on `previewUrl` says it is the light ~1024 px version, generated at upload.

**Interfaces:**
- Produces:
  - `export interface ProjectTourSettings { hidden?: string[]; representatives?: Record<string, string> }`. `representatives` maps a typology key to `Unit.dbId`.
  - `export type ProjectTourSource = Pick<Project, 'commonAreasTour' | 'buildings' | 'units' | 'projectType' | 'saleMode' | 'projectTourSettings'>`
  - `export interface ChapterLabels { common: string; amenities: string }`
  - `export const DEFAULT_CHAPTER_LABELS: ChapterLabels = { common: 'Espacios comunes', amenities: 'Amenities' }`
  - `export interface TypologyInfo { key: string; modelName: string; buildingId: string; unit: Unit; autoUnitDbId: string; candidates: Unit[]; available: number }`
    - `unit` is the representative in use.
    - `candidates` are the units of this typology that have a tour, sorted by code.
  - `export interface TourChapter { id: string; kind: 'common' | 'amenities' | 'typology'; title: string; tour: TourData; hidden: boolean; buildingId?: string; typology?: TypologyInfo }`
  - `export function buildProjectTour(project: ProjectTourSource, labels?: ChapterLabels): TourChapter[]`. Returns every chapter, hidden ones included, in tour order.
  - `export function visibleChapters(chapters: TourChapter[]): TourChapter[]`
  - `export function typologyKey(buildingId: string, modelName: string): string`. Returns `` `${buildingId}:${modelName.trim().toLowerCase()}` ``.
  - `export function chapterStartNode(tour: TourData): string`. Returns `initialNodeId` if that node exists, else `nodes[0].id`.
  - `export interface TourEntryParams { capitulo?: string; escena?: string; focus?: string; embed?: string }`
  - `export interface TourEntry { mode: 'full' | 'single'; chapters: TourChapter[]; chapterId: string; nodeId?: string }`
  - `export function resolveTourEntry(all: TourChapter[], params: TourEntryParams): TourEntry | null`
  - `export function typologyUnitsHref(basePath: string, t: TypologyInfo, multiTower: boolean): string`. Returns `` `${basePath}/unidades?modelo=${encodeURIComponent(t.modelName)}` `` plus `&edificio=${t.buildingId}` when `multiTower`.

**Rules (from the spec, exact):**
- **Typology config:** `getProjectTypeConfig(project.projectType, project.saleMode)` gives `showStatus` and `unitIsLand`. When `unitIsLand`, there are no typology chapters.
- **Order:**
  1. common (`id: 'espacios-comunes'`);
  2. amenities for each building with nodes, in `project.buildings` order (`id: 'amenities-<building.id>'`). The title is `labels.amenities`, or `` `${labels.amenities} · ${building.name}` `` when there is more than one building;
  3. typologies by the representative's `totalArea` ascending. Ties go by building order, then by title.
- **Grouping:** group all units by `typologyKey(unit.buildingId, unit.modelName)`. A unit without `modelName` (empty after trim) is its own group, titled with `unit.id`. Only groups with at least one unit with tour nodes make a chapter.
- **Chapter id and title:**
  - Id: `slugify(modelName or code)`, prefixed with `` `${buildingId}-` `` when there is more than one building.
  - Title: the original `modelName`, plus `` ` · ${building.name}` `` with more than one building.
- **Id dedupe:** an id already used (by any chapter, including `espacios-comunes` and amenities ids) gets `-2`, `-3`, … Use the existing slug helper if `lib/` has one (grep `slugify`); otherwise lowercase, strip diacritics (NFD), and replace non `[a-z0-9]` runs with `-`.
- **Representative (auto):**
  - Sort the group's units with a tour by:
    1. `minimapReadiness(unit, unit.tourData).ready` (true first);
    2. node count, descending;
    3. `floor` ascending;
    4. `id`.
  - The first one is `autoUnitDbId`.
  - `settings.representatives[key]` wins if it names a candidate's `dbId`; otherwise fall back to the auto one.
- **Availability:** `available` = units in the group with `status === 'available'`, with or without a tour. If `showStatus && available === 0`, the chapter is dropped.
- **Hidden:** `hidden = settings.hidden?.includes(id) ?? false`. Hidden chapters are still returned.
- **`resolveTourEntry`:**
  - **Target chapter:**
    - `capitulo` matches any chapter in `all`, hidden included;
    - else `focus ?? escena` is a node id in the `common` chapter → that chapter;
    - else none.
  - **`mode`** is `'single'` when `embed === 'true'` or the target is hidden.
  - **Full mode:**
    - `chapters = visibleChapters(all)`;
    - `chapterId` = target if visible, else the first visible chapter;
    - when there is no visible chapter and no target, return `null`.
  - **Single mode:**
    - `chapters = [target]`;
    - with embed and no target, use the first visible chapter, or `null` if there is none.
  - **`nodeId`** = `escena ?? focus`, only if that node exists in the chosen chapter's tour; else `undefined`.

- [ ] **Step 1: Write the failing tests** in `lib/project-tour.test.ts`.
  - **Fixture:** build Projects inline with a `unit(overrides)` helper that sets `id`, `dbId`, `buildingId`, `modelName`, `totalArea`, `floor`, `status` and a `tourData` with N nodes.
  - **Tests:**
    - `orders common, amenities by building, then typologies by area`. Expect ids `['espacios-comunes', 'amenities-torre-a', 'studio', 'dos-amb']`, given studio at 35 m² and dos-amb at 52 m², with one building.
    - `one building: typology title has no tower; two buildings: "Studio · Torre B" and ids prefixed`. Expect `'torre-a-studio'` and `'torre-b-studio'`.
    - `groups by trimmed lowercase modelName and shows the original`. Units `' Studio'` and `'studio '` make one chapter.
    - `unit without modelName is its own chapter titled with its code`.
    - `drops typologies with no available unit when showStatus; keeps them when not`. Use a projectType/saleMode pair whose config has `showStatus` false; see `lib/project-types.test.ts:10`.
    - `available counts units without tour too`.
    - `no typology chapters for land projects (unitIsLand)`.
    - `auto representative prefers ready minimap, then more nodes, then lower floor, then code`.
    - `settings representative wins only if it is a candidate dbId`.
    - `same unit code in two towers keeps distinct chapters and representatives` (Review Focus 1).
    - `colliding slugs get -2 suffix, including a typology named "Espacios comunes"` (Review Focus 2).
    - `tour with zero nodes yields no chapter; chapterStartNode falls back to nodes[0]` (Review Focus 5).
    - `hidden chapters are returned with hidden: true and excluded by visibleChapters`.
    - `resolveTourEntry`:
      - full default → first visible, `nodeId` undefined;
      - `capitulo` hidden → single;
      - `embed=true&focus=<common node>` → single common with `nodeId`;
      - unknown `capitulo` → first visible;
      - `escena` missing in the chapter → `nodeId` undefined (Review Focus 3);
      - all hidden and no params → `null` (Review Focus 4);
      - all hidden with `capitulo` → single.
    - `typologyUnitsHref encodes modelName and adds edificio only with multiTower`.
- [ ] **Step 2: Run** `pnpm vitest run lib/project-tour.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the types and functions above in `lib/project-tour.ts` and `types/index.ts`.
- [ ] **Step 4: Run** `pnpm vitest run lib/project-tour.test.ts && npx tsc --noEmit -p .`. Expected: PASS, no type errors.

---

### Task 2: Persisted settings (column, mapping, admin API)

**Files:**
- Create: `docs/sql/2026-12-07-project-tour-settings.sql`, containing the one `alter table` line from Global Constraints.
- Modify:
  - `types/database.ts`: `project_tour_settings: Json | null` in projects Row, Insert and Update.
  - `data/project-repository.ts`: in `mapProject`, next to line 251, `projectTourSettings: (project.project_tour_settings as ProjectTourSettings | null) ?? null`. If the site loaders select explicit columns, add the column there too; grep `common_areas_tour` in `data/`.
  - `app/api/admin/project/route.ts`:
    - zod `projectTourSettings: z.object({ hidden: z.array(z.string().max(200)).max(200).optional(), representatives: z.record(z.string().max(300), z.string().max(100)).optional() }).nullable().optional()`;
    - `if (body.projectTourSettings !== undefined) updates.project_tour_settings = body.projectTourSettings;`.
  - `lib/preview-sample-project.ts`: add `projectTourSettings: null` if the `Project` literal requires it.
- Create:
  - `app/api/admin/project/tour/route.ts`: `GET`, authenticated the same way as `app/api/admin/project/route.ts` GET, with the same active-project resolution.
    - Loads the mapped project with `loadProjectForTranslation(supabase, projectId)` from `data/project-repository.ts`. It is not cached and includes unpublished projects.
    - Returns `{ settings, chapters: AdminTourChapter[] }`.
  - Test: `app/api/admin/project/tour/route.test.ts`. Also add one case to `app/api/admin/project/route.test.ts`.

**Interfaces:**
- Consumes: `buildProjectTour`, `TourChapter`, `chapterStartNode` (Task 1).
- Produces:
  - `export interface AdminTourChapter { id: string; kind: TourChapter['kind']; title: string; hidden: boolean; nodeCount: number; thumbUrl: string; typology?: { key: string; unitDbId: string; autoUnitDbId: string; autoCode: string; candidates: { dbId: string; code: string }[] } }`. Export it from the route file's sibling `lib/project-tour.ts` so the admin UI imports the type, not the route.
  - `thumbUrl` = start node's `previewUrl ?? imageUrl`.

- [ ] **Step 1: Write the failing tests.**
  - In `app/api/admin/project/route.test.ts`:
    - `PATCH saves projectTourSettings and revalidates`. Assert the update payload has `project_tour_settings: { hidden: ['studio'] }` and that the revalidate mock was called, following that file's existing mocks.
    - `PATCH rejects 201 hidden ids`. Expect 400.
  - In `tour/route.test.ts`:
    - `GET returns chapters with hidden flag and typology candidates`. Mock the loader to return a small Project and assert `chapters[2].typology.candidates` and `hidden`.
    - `GET without session is 401`.
- [ ] **Step 2: Run** `pnpm vitest run app/api/admin/project`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement** the changes above.
- [ ] **Step 4: Run** `pnpm vitest run app/api/admin/project && npx tsc --noEmit -p .`. Expected: PASS.

---

### Task 3: `modelo` filter in the units list

**Files:**
- Modify:
  - `lib/unit-filters-url.ts`: `UnitFilters.modelo: string`, default `''`. Param name `modelo`; omitted from the query when empty.
  - `components/units/UnitsListView.tsx`:
    - state from `initialFilters.modelo`;
    - filter `normalize(u.modelName) === normalize(modelo)` (trim + lowercase, the same as `typologyKey`), applied together with the other filters;
    - written back with the other filters.
  - The listing shows a removable chip labelled with the `modelo` value and `✕`. Its `aria-label` comes from i18n `plano.lista.quitarModelo` = "Quitar filtro {modelo}" / "Remove filter {modelo}". Removing it clears `modelo`.
- Test: `lib/unit-filters-url.test.ts`, `components/units/UnitsListView.test.tsx`.

**Interfaces:**
- Produces: the URL param `modelo`, consumed by `typologyUnitsHref` (Task 1).

- [ ] **Step 1: Write the failing tests.**
  - `parses and serializes modelo, omitting it when empty`.
  - In UnitsListView:
    - `modelo=Studio shows only Studio units and a removable chip`;
    - `modelo + edificio combine`. Follow the existing test's render helper.
- [ ] **Step 2: Run** `pnpm vitest run lib/unit-filters-url.test.ts components/units/UnitsListView.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS. Existing cases are unchanged.

---

### Task 4: Previews at upload, plus the cache header

**Files:**
- Create: `lib/panorama-preview.ts`. Test: `lib/panorama-preview.test.ts`.
- Modify:
  - `lib/signed-upload.ts`: `SignedUploadOptions.cacheControl?: string`. When set, both PUT paths (XHR and fetch) send the `cache-control` header.
  - `components/admin/ImageUploader.tsx`, `components/admin/BulkImageUploader.tsx` and `components/admin/UnitRoomsEditor.tsx` (batch worker, ~line 540): for `folder === 'tours'`, replace `preparePanorama` + `uploadViaSignedUrl` with `uploadPanorama`. Keep the warnings and progress as they are.
  - `components/admin/TourEditor.tsx`, at the node creations around lines 189 and 206 and the replace at line 251:
    - new nodes get `...previewFields(url)`;
    - replace sets `previewUrl: previewFor(url)`, which is `undefined` for a typed URL, so a stale preview is dropped.
  - `lib/unit-room-views.ts`: the same for the new node in `attachViewToRoom` (line 59), for replace (line 121) and for `addLooseNode` (line 133).
- Tests:
  - `lib/panorama-preview.test.ts`;
  - add a case to `lib/unit-room-views.test.ts`;
  - add a case to `components/admin/TourEditor.test.tsx` for replace only if it can be driven through the existing mocks; otherwise the lib test covers it.

**Interfaces:**
- Produces:
  - `export async function makePanoramaPreview(file: File): Promise<File | null>`
    - 1024 × 512 JPEG at quality 0.6, named `` `${base}-preview.jpg` ``.
    - Returns `null` when decoding or canvas is unavailable, never throws.
    - Reuse the decode and canvas approach in `lib/panorama.ts`.
  - `export function rememberPreview(fullUrl: string, previewUrl: string): void`
  - `export function previewFor(fullUrl: string): string | undefined`
  - `export function previewFields(fullUrl: string): { previewUrl?: string }`
  - `export const PANORAMA_CACHE_CONTROL = 'public, max-age=31536000, immutable'`
  - `export async function uploadPanorama(file: File, options?: { onProgress?: (pct: number) => void }): Promise<{ ok: true; url: string; previewUrl?: string; warning: string | null } | { ok: false; error: string }>`
    - Prepares the panorama (`preparePanorama`) and uploads the full image with `{ folder: 'tours' }` and `cacheControl`.
    - Then makes and uploads the preview with the same options. Preview failure is silent: no `previewUrl`.
    - On success, calls `rememberPreview`.
- Consumes: `TourNode.previewUrl` (Task 1).

- [ ] **Step 1: Write the failing tests.**
  - `uploadPanorama uploads full then preview with cache-control and remembers it`:
    - mock `./signed-upload` and `./panorama`, and `makePanoramaPreview` via `vi.spyOn` on the module export or by dependency mocking;
    - assert two calls with `{ cacheControl: 'public, max-age=31536000, immutable' }`;
    - assert `previewFor(url) === previewUrl`.
  - `uploadPanorama still succeeds without previewUrl when the preview upload fails`.
  - `makePanoramaPreview returns null in jsdom instead of throwing`.
  - `uploadViaSignedUrl sends cache-control only when asked`: mock `fetch` and assert the PUT headers.
  - `attachViewToRoom and addLooseNode set previewUrl from previewFor; replace drops a stale previewUrl when the new url has no preview` (in `unit-room-views.test.ts`).
- [ ] **Step 2: Run** `pnpm vitest run lib/panorama-preview.test.ts lib/signed-upload.test.ts lib/unit-room-views.test.ts`. Expected: FAIL. Create `lib/signed-upload.test.ts` if it doesn't exist.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, then `pnpm vitest run components/admin`. Expected: PASS, and the existing admin tests stay green.

---

### Task 5: VirtualTour, two levels, prefetch and `onNodeChange`

**Files:**
- Create: `components/tour/panorama-levels.ts`. Test: `components/tour/panorama-levels.test.ts`.
- Modify:
  - `components/tour/VirtualTour.tsx`, both the multi-node branch (~line 96–120) and the single-image branch (~line 211–226);
  - `components/tour/VirtualTour.test.tsx`: extend the marzipano mock with `ImageUrlSource` as a class that records its function, `EquirectGeometry` recording its levels, and `createScene` recording its options.

**Interfaces:**
- Produces:
  - `export function panoramaLevels(node: { imageUrl: string; previewUrl?: string }): { levels: { width: number }[]; urlFor: (z: number) => string; pin: boolean }`
    - with a preview: `levels [{width:1024},{width:4096}]`, `urlFor(0) = previewUrl`, `urlFor(1) = imageUrl`, `pin: true`;
    - without one: `[{width:4096}]`, always `imageUrl`, `pin: false`.
  - `export function neighborImageUrls(tour: TourData, nodeId: string, order?: string[], max = 3): string[]`
    - Gives full `imageUrl`s: the current node's `linkHotspots` targets in order, then the next id in `order`.
    - Excludes the current node, dedupes, skips missing nodes, and caps at `max`.
  - VirtualTour prop `onNodeChange?: (nodeId: string) => void`, called with the initial scene's id and on every scene switch.
- Behavior:
  - Each scene uses `new EquirectGeometry(levels)`, `new ImageUrlSource(tile => ({ url: urlFor(tile.z) }))` and `pinFirstLevel: pin`. The limiter stays 4096.
  - On every node change, prefetch `neighborImageUrls(tourData, id, stepsOrder)` with `new Image().src = url`, skipping URLs already prefetched in this mount. `stepsOrder` is `buildTourSteps(miniMap, nodes).order` when there is a miniMap, else `nodes.map(n => n.id)`.

- [ ] **Step 1: Write the failing tests.**
  - `panoramaLevels with and without preview` (exact values above).
  - `neighborImageUrls`:
    - hotspot targets first, then next in order, deduped, max 3;
    - missing targets skipped.
  - In VirtualTour.test:
    - `pins only scenes that have a preview`. Render with two nodes, one with `previewUrl`, and assert the recorded `pinFirstLevel` values `[true, false]`, plus the geometry levels.
    - `calls onNodeChange with the initial node`.
- [ ] **Step 2: Run** `pnpm vitest run components/tour/panorama-levels.test.ts components/tour/VirtualTour.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, then `pnpm vitest run components/tour components/unit`. Expected: PASS. Existing sun and yaw tests stay green.

---

### Task 6: `ProjectTour` client component

**Files:**
- Create:
  - `components/tour/ProjectTour.tsx`;
  - `components/tour/TourChapterBar.tsx`;
  - `components/tour/TourChapterFooter.tsx`;
  - `components/tour/ProjectTourWrapper.tsx`, a `next/dynamic` `ssr:false` wrapper modelled on `CommonAreasTourWrapper.tsx`.
- Test: `components/tour/ProjectTour.test.tsx`. Mock `./VirtualTour` with a stub that renders `data-testid="vt"` with `data-chapter` and exposes `onNodeChange` through a button per node.

**Interfaces:**
- Consumes: `TourEntry['mode']`, `typologyUnitsHref`, `chapterStartNode` (Task 1); `VirtualTour` `onNodeChange` and `neighborImageUrls` (Task 5).
- Produces:
  - `export interface ChapterView { id: string; kind: TourChapter['kind']; title: string; tour: TourData; miniMap?: MiniMapModel | null; orientationDegrees?: number; typology?: { modelName: string; available: number; unitsHref: string } }`. Defined in `lib/project-tour.ts`.
  - `ProjectTour` props: `{ projectName: string; projectSlug: string; mode: 'full' | 'single'; chapters: ChapterView[]; initialChapterId: string; initialNodeId?: string; sunAzimuths?: SunAzimuths | null; showLeads: boolean; showStatus: boolean; backHref: string }`
- Behavior:
  - **Layout.** A column with three parts:
    - the chapter bar on top, only in full mode;
    - the viewer area (`flex-1`, relative) rendering `<VirtualTour key={chapter.id} tourData={chapter.tour} focusNodeId={startNode} miniMap={chapter.miniMap} orientationDegrees={chapter.orientationDegrees} sunAzimuths={sunAzimuths} onNodeChange={…} fullscreen />`, wrapped in a 200 ms opacity fade on chapter change;
    - the footer at the bottom.

    Bar and footer are strips outside the viewer, so they never overlap the stepper.
  - **Chapter bar:**
    - From `md`, a horizontally scrollable row of pills, with the current one `aria-current="true"` and the accent `#C0562F`.
    - Below `md`, a button "Capítulo {n} de {total} · {título}" (`sitio.recorrido.capituloDe`) that opens a list.
    - Use the `glass` style the viewer already uses.
  - **Footer:**
    - For typologies:
      - "{modelo} · {n} disponibles" (`sitio.recorrido.disponibles`), only when `showStatus`;
      - a "Ver unidades" link (`sitio.recorrido.verUnidades`) to `typology.unitsHref`.
    - In full mode, when the current node is the last id of the chapter's step order:
      - if there is a next chapter, a "Siguiente: {título} →" button (`sitio.recorrido.siguiente`); it also prefetches the next chapter's start-node full image when shown;
      - on the last chapter, if `showLeads`, a "Consultar" button (`sitio.recorrido.consultar`) that opens `LeadCaptureModal` with `unit={null}` and `projectSlug`, the same as `UnitsListView`.
  - **Single mode:** no bar, no "Siguiente", no CTA.
  - **URL:** on every chapter or node change, update the URL with `history.replaceState` to `?capitulo=<id>&escena=<nodeId>`. Keep `embed` if present. Don't use the router, which would re-render the server page.
  - **Preview preload:** in full mode, 1500 ms after mount, preload every `previewUrl` of every chapter once with `new Image()`.
  - **Analytics:** `track('tour')` once on mount, as `CommonAreasTour` does (`useProjectNav` / tracking hook). Per-chapter events are out of scope (spec allows deferring).
  - **Back control:** Escape goes back to `backHref`, the same as `CommonAreasTour`.
  - **i18n keys (es / en)**, added in this task in `lib/i18n/messages/{es,en}/sitio.ts`:
    - `sitio.recorrido.capituloDe`: "Capítulo {n} de {total}" / "Chapter {n} of {total}"
    - `sitio.recorrido.capitulos`: "Capítulos" / "Chapters"
    - `sitio.recorrido.disponibles`: "{n} disponibles" / "{n} available"
    - `sitio.recorrido.verUnidades`: "Ver unidades" / "See units"
    - `sitio.recorrido.siguiente`: "Siguiente: {titulo}" / "Next: {titulo}"
    - `sitio.recorrido.consultar`: "Consultar" / "Get in touch"
    - `sitio.recorrido.espaciosComunes`: "Espacios comunes" / "Common areas"
    - `sitio.recorrido.amenities`: "Amenities" / "Amenities"
    - `sitio.recorrido.nCapitulos`: "{n} capítulos" / "{n} chapters"

- [ ] **Step 1: Write the failing tests.**
  - `full mode shows a pill per chapter with the current marked`.
  - `clicking a pill remounts the viewer on that chapter and replaces the URL with capitulo`. Spy on `history.replaceState`.
  - `Siguiente appears only at the last step and moves to the next chapter`.
  - `last chapter shows Consultar only with showLeads`.
  - `typology footer shows available count only with showStatus and links to unitsHref`.
  - `single mode has no bar, no Siguiente, no CTA`.
  - `node change writes escena to the URL`.
  - `preloads previews of all chapters after 1500 ms`. Use fake timers and spy on the `Image` constructor.
- [ ] **Step 2: Run** `pnpm vitest run components/tour/ProjectTour.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command plus `npx eslint components/tour`. Expected: PASS, no lint errors.

---

### Task 7: Public routes

**Files:**
- Modify:
  - `app/proyecto/[slug]/recorrido/page.tsx`, rewritten. Search params `{ capitulo?, escena?, focus?, embed? }`.
    1. `const all = buildProjectTour(project, { common: t('sitio.recorrido.espaciosComunes'), amenities: t('sitio.recorrido.amenities') })`.
    2. `const entry = resolveTourEntry(all, params)`; `notFound()` if it is `null`.
    3. Map `entry.chapters` to `ChapterView`s with `toChapterView`.
    4. Render `ProjectTourWrapper` with the same `backHref` and `projectNav` context the current page uses.
    - Metadata title stays `sitio.paginas.recorridoTitulo`. Change es to "Recorrido 360°" and en to "360° tour". Change the description to "Recorré en 360° {nombre}: espacios comunes, amenities y unidades." / en equivalent.
  - `app/proyecto/[slug]/edificio/[buildingId]/recorrido/page.tsx`:
    - if the building has no amenities nodes → `notFound()`, as today;
    - else `redirect(\`${basePath}/recorrido?capitulo=amenities-${buildingId}\` + (focus ? \`&escena=${encodeURIComponent(focus)}\` : '') + (embed === 'true' ? '&embed=true' : ''))`. Use the base-path helper the page already uses for `backHref`.
  - `components/unit/tabs/AmenitiesTab.tsx:159-163`: point the iframes straight at `/recorrido?capitulo=amenities-<id>&escena=…&embed=true` (building) or `/recorrido?escena=…&embed=true` (common), to skip the redirect hop.
- Add `export function toChapterView(c: TourChapter, ctx: { project: Project; basePath: string; miniMapLabels: { base: string; baseShort: string } }): ChapterView` to `lib/project-tour.ts`:
  - **orientationDegrees:**
    - common: the exact expression the current recorrido page passes from `project.tourOrientationDegrees`;
    - amenities: the exact expression the current edificio page passes from `building.tourOrientationDegrees`;
    - typology: `unit.orientationDegrees != null ? (360 - unit.orientationDegrees) % 360 : undefined` (as in `Tour360Tab`).
  - **miniMap** (typology only): `buildMiniMap(unit, unit.tourData, ctx.miniMapLabels)`. The page passes `t('resto.tour.minimapa.plantaBaja')` and `t('resto.tour.minimapa.pb')`.
  - **typology.unitsHref** = `typologyUnitsHref(basePath, typology, project.buildings.length > 1)`.
- Test: add `toChapterView` cases to `lib/project-tour.test.ts`.

- [ ] **Step 1: Write the failing tests.**
  - `toChapterView converts unit orientation like Tour360Tab and builds unitsHref`.
  - `toChapterView gives common the project orientation`.
- [ ] **Step 2: Run** `pnpm vitest run lib/project-tour.test.ts`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement** `toChapterView` and the two pages, and update AmenitiesTab.
- [ ] **Step 4: Run** `pnpm vitest run lib/project-tour.test.ts components/unit && npx tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5: Smoke test** read-only in the browser: `pnpm dev`, then open these local URLs for a local project with a tour:
  - `/proyecto/<slug>/recorrido`;
  - `?capitulo=<typology>`;
  - `?focus=<common node>&embed=true`;
  - `/edificio/<id>/recorrido`.

  Expected: chapters render; the redirect lands on the amenities chapter; embed shows no bar. In DevTools Network, initial requests are the `-preview.jpg` files plus one full image. Old panoramas without previews show one full image per visible scene only.

---

### Task 8: Menu, landing and sitemap flags

**Files:**
- Modify:
  - `lib/project-content.ts`: `ContentSource` adds `'buildings' | 'projectType' | 'saleMode' | 'projectTourSettings'`, and `tour: visibleChapters(buildProjectTour(project)).length > 0`.
  - `app/proyecto/[slug]/layout.tsx:134-136`:
    - `tourImage` = first visible chapter's start node `previewUrl ?? imageUrl`;
    - `tourDetail` = `t('sitio.recorrido.nCapitulos', { n })` when there is more than one chapter, else the current `tourSpacesLabel` over that chapter's node names.
  - `components/project-landing/AboutSection.tsx` (lines 49, 52, 103, 106, 152, 156) and `components/project-landing/MasterplanCtaSection.tsx:32`: replace `project.commonAreasTour` with `projectHasContent(project).tour`. If those components only get a narrower prop, pass a `hasTour` boolean from their parent instead.
- Test: `lib/project-content.test.ts`.

- [ ] **Step 1: Write the failing tests.**
  - `tour is true with only a unit tour (no common areas)`.
  - `tour is false when every chapter is hidden` (Review Focus 4).
  - `tour is false for land projects with only unit tours`.
- [ ] **Step 2: Run** `pnpm vitest run lib/project-content.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, and update existing fixtures in that test and in `app/sitemap` tests if `ContentSource` widening breaks them.
- [ ] **Step 4: Run** `pnpm vitest run lib/project-content.test.ts components/project-landing app && npx tsc --noEmit -p .`. Expected: PASS.

---

### Task 9: Admin section "Recorrido del proyecto"

**Files:**
- Create: `components/admin/inmersivo/ProjectTourSettingsSection.tsx`. Test: `components/admin/inmersivo/ProjectTourSettingsSection.test.tsx`.
- Modify: `app/admin/(authenticated)/(project)/proyecto/recorrido/page.tsx`. Render the section below the orientation section, passing `activeProjectId` and the public link `/proyecto/<slug>/recorrido`. The slug comes from the same `GET /api/admin/project` response the page already loads (`data.project.slug`).

**Interfaces:**
- Consumes:
  - `GET /api/admin/project/tour` → `{ settings, chapters: AdminTourChapter[] }` (Task 2);
  - `PATCH /api/admin/project` with `{ projectTourSettings }` (Task 2).
- Behavior:
  - **Header:** heading "Recorrido del proyecto", subtitle "Así lo ve quien toca «Recorrido 360°» en el sitio. Se arma solo con lo que ya cargaste." and a link "Ver recorrido ↗" (new tab).
  - **One row per chapter, in order:**
    - a thumbnail (`thumbUrl`, `alt` "Miniatura de {título}");
    - the title;
    - "{n} vistas" (or "1 vista");
    - a switch with `role="switch"`, `aria-checked` = not hidden, and `aria-label` "Mostrar {título}".
  - **Typology rows** add a `<select aria-label="Unidad que se muestra en {título}">`:
    - the first option is "Automática ({autoCode})" with value `''`;
    - then one option per candidate code.
  - **Saving:** each change PATCHes the full next settings immediately (autosave, like the rest of the admin). Optimistic, with rollback and the existing toast on failure.
    - Choosing "Automática" deletes that key.
    - Empty `hidden` and `representatives` are omitted. When both are empty, send `null`.
  - **States:** loading skeleton; with no chapters, the text "Todavía no hay recorridos 360° cargados.".

- [ ] **Step 1: Write the failing tests.** Mock `fetch`.
  - `lists chapters with thumbnails, counts and switches`.
  - `turning a chapter off PATCHes hidden with its id`.
  - `choosing a unit PATCHes representatives[key] = dbId; choosing Automática removes it (null when nothing left)`.
  - `rolls back the switch when the PATCH fails`.
- [ ] **Step 2: Run** `pnpm vitest run components/admin/inmersivo`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command plus `npx eslint components/admin/inmersivo "app/admin/(authenticated)/(project)/proyecto/recorrido/page.tsx"`. Expected: PASS.

---

### Task 10: Backfill script (the user runs it)

**Files:**
- Create: `scripts/backfill-panorama-previews.ts`, and `lib/panorama-backfill.ts` for the pure parts. Test: `lib/panorama-backfill.test.ts`.
- Modify: `package.json`. Add the script `"backfill:previews": "tsx scripts/backfill-panorama-previews.ts"`, or whatever runner `seed-supabase.ts` already uses; check its `package.json` script.

**Interfaces:**
- Produces:
  - `export function nodesMissingPreview(tour: TourData | null | undefined): TourNode[]`
  - `export function fillPreviews(tour: TourData, previews: Record<string, string>): TourData`. `previews` maps `imageUrl` to `previewUrl`. It only sets `previewUrl` on nodes that lack one and whose `imageUrl` is in the map; it never changes other fields.
- **Script behavior:**
  - **Environment:** reads `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from `.env.local`.
  - **Dry run by default.** It prints, per table and row, how many nodes lack a preview. `--apply` is required to write.
  - **Tables:**
    - `projects.common_areas_tour`;
    - `buildings.amenities_tour`;
    - `units.tour_data`.
  - **Per distinct `imageUrl`:**
    1. download it;
    2. `sharp(buf).resize(1024, 512, { fit: 'fill' }).jpeg({ quality: 60 })`;
    3. upload it beside the original as `<path-without-ext>-preview.jpg`, with `cacheControl: '31536000'` (supabase-js `upload` option) and `upsert: false`;
    4. build the public URL.
  - **Writing:** before writing each row, re-read it, apply `fillPreviews` to the fresh value, and update only that column.
  - **`--recache` flag (separate, off by default):** re-uploads each original to the same path with `upsert: true` and the cache option. The script prints a warning that this rewrites files and needs the user's OK.
  - **Summary at the end:** rows touched, previews created, failures.

- [ ] **Step 1: Write the failing tests.**
  - `nodesMissingPreview skips nodes with previewUrl and null tours`.
  - `fillPreviews fills only missing ones and never overwrites an existing previewUrl`.
- [ ] **Step 2: Run** `pnpm vitest run lib/panorama-backfill.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the lib and the script. Do not run the script with `--apply`.
- [ ] **Step 4: Run** `pnpm vitest run lib/panorama-backfill.test.ts && npx tsc --noEmit -p .`. Expected: PASS.

---

### Task 11: Final verification

- [ ] **Step 1:** Run `pnpm vitest run > .superpowers/sdd/2026-12-07-recorrido-proyecto/suite.log 2>&1; tail -20` on that log. Expected: all tests pass. The last known total was 3594, and the new ones are added.
- [ ] **Step 2:** Run `npx tsc --noEmit -p .` and `npx eslint` on every touched file. Expected: no errors and no new warnings.
- [ ] **Step 3:** Run `pnpm build`. Expected: the build succeeds and `/proyecto/[slug]/recorrido` compiles.
- [ ] **Step 4:** Prepare the hand-off for the user:
  - the SQL from `docs/sql/2026-12-07-project-tour-settings.sql`, to run before deploying;
  - the backfill commands: first `pnpm backfill:previews` (dry run), then `--apply`, then optionally `--recache`.
  - Do not commit until asked.
