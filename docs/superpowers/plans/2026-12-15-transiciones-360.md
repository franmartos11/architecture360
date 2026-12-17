# Transiciones 360°, panorámicas livianas y precarga — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que pasar de una vista 360° a otra se sienta como moverse por el lugar, sin el cartel de carga: panorámicas livianas, precarga de todo el recorrido, movimiento de cámara entre vistas y caminata por las intermedias en los saltos lejanos.

**Architecture:**
- **Partes puras con tests unitarios:** matemática de cámara y rumbo, camino por flechas, orden de precarga, reglas de compresión y migración.
- **Partes con Marzipano:** un «runner» de transiciones con dependencias inyectadas, testeable con fakes, que reemplaza a `showScene` dentro de `VirtualTour`, y una cola de precarga única por página.
- **Compresión:** en el navegador al subir (`preparePanorama`) y con un script de migración de una sola vez para lo ya subido.

**Tech Stack:** Next.js + React (client), Marzipano, vitest + jsdom + Testing Library, sharp y supabase-js en el script, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-15-transiciones-360-design.md`

## Global Constraints

- Trabajar directo en `main` de my-app, con `git fetch` antes. Nada de worktrees ni ramas (preferencia del usuario).
- **No commitear ni pushear:** el usuario lo pide cuando quiere. Ningún paso de este plan commitea.
- Sin SQL ni cambios de esquema.
- JPEG de panorámicas: calidad **0,90**, misma resolución (tope existente `MAX_PANORAMA_WIDTH = 8192`).
- Re-encodear una JPEG solo si el resultado pesa **≤ 70 %** de la original.
- Caché de lo subido o migrado: `max-age=31536000`.
- Duraciones (constantes con nombre, juntas):

  | Constante | Valor |
  |---|---|
  | `PUSH_MS` | 600 |
  | `PUSH_FOV` | 55° |
  | `ARRIVE_FADE_MS` | 700 |
  | `PREVIEW_SWAP_MS` | 300 |
  | `LOADING_HINT_MS` | 2500 |
  | `HOP_PUSH_MS` | 300 |
  | `HOP_FADE_MS` | 300 |
  | `MAX_HOPS` | 3 (flechas) |
  | `REDUCED_FADE_MS` | 1000 (el fundido actual) |
  | `PREVIEW_BLUR_PX` | 6 |
  | `NEIGHBOR_MAX` | 3 |

- `prefers-reduced-motion: reduce`: solo fundido de `REDUCED_FADE_MS`, sin liviana, sin caminata.
- Dev y prod comparten Supabase: en el navegador, nada que escriba. El script de migración lo corre el usuario.
- Textos visibles nuevos: ninguno. «Cargando 360°» ya existe (`TourLoadingPill`).

## Review Focus

1. **Toques rápidos seguidos o un toque en medio de una caminata.** Gana el último. No queda ninguna escena fijada (pin), ni una escena liviana huérfana, ni el desenfoque puesto. → test en Task 7.
2. **Una panorámica que nunca llega** (404 o los 20 s de `SCENE_READY_TIMEOUT_MS`). La transición termina igual, sin quedar desenfocada para siempre. El cartel aparece a los 2,5 s y se va. → test en Task 7.
3. **Una flecha detrás de la cámara o cruzando ±π.** El giro va por el camino corto (nunca 350°) y no dura más que `PUSH_MS`. → test en Task 4.
4. **El visor se desmonta en medio de una transición** (se cambia de página o el comparador saca una unidad). No queda ningún `requestAnimationFrame` vivo, nada toca una vista destruida, y la cola descarta los pedidos de ese visor. → tests en Task 7 y Task 8.
5. **Se vuelve a correr la migración después de un corte.** Es idempotente: las URLs ya migradas no se tocan, un archivo ya subido se reutiliza, y una URL repetida en varias filas termina igual en todas. → tests en Task 2.

---

### Task 1: Comprimir panorámicas al subirlas

**Files:**
- Modify: `lib/panorama.ts` (`preparePanorama`, constantes nuevas)
- Test: `lib/panorama.test.ts` (crear si no existe; si existe, agregar)

**Interfaces:**
- Produces:
  - `PANORAMA_JPEG_QUALITY = 0.9`
  - `REENCODE_MAX_RATIO = 0.7`
  - `panoramaEncodeChoice(original: { type: string; bytes: number }, encodedBytes: number, mustEncode: boolean): 'encoded' | 'original'`

- [ ] **Step 1: Write the failing tests** en `lib/panorama.test.ts`:

```ts
describe('panoramaEncodeChoice', () => {
  it('a PNG always goes as JPEG, even if it would not shrink', () => {
    expect(panoramaEncodeChoice({ type: 'image/png', bytes: 1_000 }, 2_000, false)).toBe('encoded');
  });
  it('a JPEG is re-encoded only when the result weighs ≤ 70 %', () => {
    expect(panoramaEncodeChoice({ type: 'image/jpeg', bytes: 1_000 }, 700, false)).toBe('encoded');
    expect(panoramaEncodeChoice({ type: 'image/jpeg', bytes: 1_000 }, 701, false)).toBe('original');
  });
  it('too wide or too heavy (mustEncode) always goes encoded, as today', () => {
    expect(panoramaEncodeChoice({ type: 'image/jpeg', bytes: 1_000 }, 990, true)).toBe('encoded');
  });
});
```

- [ ] **Step 2: Run** `pnpm vitest run lib/panorama.test.ts`. Expected: FAIL (`panoramaEncodeChoice` is not exported).
- [ ] **Step 3: Implement.**
  - Add `panoramaEncodeChoice` to `lib/panorama.ts`. Non-JPEG → `'encoded'`; `mustEncode` → `'encoded'`; JPEG → `'encoded'` iff `encodedBytes <= bytes * REENCODE_MAX_RATIO`.
  - In `preparePanorama`, step 2 always encodes with `canvas.toBlob(…, 'image/jpeg', PANORAMA_JPEG_QUALITY)` (today it is 0.85, and only when `target || size > MAX`). Then use `panoramaEncodeChoice` to decide between the blob and `current`. `mustEncode = !!target || current.size > MAX_UPLOAD_BYTES`.
  - If the canvas or `toBlob` fails, `current` is uploaded as today. Renaming to `.jpg` only happens when the encoded one is used.
- [ ] **Step 4: Run** `pnpm vitest run lib/panorama.test.ts lib/panorama-backfill.test.ts`. Expected: PASS.

### Task 2: Partes puras de la migración

**Files:**
- Create: `lib/panorama-compress.ts`
- Test: `lib/panorama-compress.test.ts`

**Interfaces:**
- Consumes: `REENCODE_MAX_RATIO` (Task 1); `fillPreviews` and `storagePathFromPublicUrl` (`lib/panorama-backfill.ts`, already exist).
- Produces:
  - `type MigrationAction = 'reencode' | 'copy' | 'skip'`
  - `migrationAction(info: { contentType: string; bytes: number; cacheControl: string | null }, encodedBytes: number | null): MigrationAction`. `encodedBytes` is `null` in the dry run: there "reencode" means "would try".
  - `migratedPathFor(path: string): string` → `<base>-opt.jpg`
  - `isMigratedPath(path: string): boolean`
  - `rewriteTour(tour: TourData, urlMap: Record<string, string>, previews: Record<string, string>): TourData`. Replaces `imageUrl` per `urlMap` and fills a missing `previewUrl` (via `fillPreviews`, keyed by the new URL).
  - `rewriteUrl(value: string | null, urlMap: Record<string, string>): string | null`
  - `isReferenced(url: string, rowsJson: string[]): boolean`

- [ ] **Step 1: Write the failing tests:**

```ts
describe('migrationAction', () => {
  const yearly = 'max-age=31536000';
  it('PNG → reencode', () => expect(migrationAction({ contentType: 'image/png', bytes: 12e6, cacheControl: yearly }, 0.66e6)).toBe('reencode'));
  it('JPEG that shrinks ≤ 70 % → reencode', () => expect(migrationAction({ contentType: 'image/jpeg', bytes: 1e6, cacheControl: 'no-cache' }, 0.7e6)).toBe('reencode'));
  it('JPEG that does not shrink but has no yearly cache → copy', () => expect(migrationAction({ contentType: 'image/jpeg', bytes: 1e6, cacheControl: 'no-cache' }, 0.9e6)).toBe('copy'));
  it('JPEG that does not shrink, already cached → skip', () => expect(migrationAction({ contentType: 'image/jpeg', bytes: 1e6, cacheControl: yearly }, 0.9e6)).toBe('skip'));
  it('dry run (null): a JPEG "would try" reencode', () => expect(migrationAction({ contentType: 'image/jpeg', bytes: 1e6, cacheControl: yearly }, null)).toBe('reencode'));
});
describe('migratedPathFor / isMigratedPath', () => {
  it('tours/a.png → tours/a-opt.jpg, and that one counts as migrated', () => {
    expect(migratedPathFor('tours/a.png')).toBe('tours/a-opt.jpg');
    expect(isMigratedPath('tours/a-opt.jpg')).toBe(true);
    expect(isMigratedPath('tours/a.png')).toBe(false);
  });
});
describe('rewriteTour', () => {
  it('replaces imageUrl in every node that uses it (same URL in two nodes)', () => { /* two nodes with the same imageUrl → both get the new one */ });
  it('fills a missing previewUrl and never overwrites an existing one', () => { /* … */ });
  it('without changes it returns an equal tour (idempotent)', () => { /* rewriteTour(rewriteTour(t, m, p), m, p) deep-equals rewriteTour(t, m, p) */ });
});
describe('isReferenced', () => {
  it('finds the URL inside any JSON of a row (gallery, view_panorama, tour)', () => {
    expect(isReferenced('https://x/tours/a.png', ['{"gallery_images":["https://x/tours/a.png"]}'])).toBe(true);
    expect(isReferenced('https://x/tours/a.png', ['{"tour_data":{"nodes":[]}}'])).toBe(false);
  });
});
```

- [ ] **Step 2: Run** `pnpm vitest run lib/panorama-compress.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `lib/panorama-compress.ts`, with the rules from the tests. A `cacheControl` counts as yearly if it contains `max-age=31536000`. `isReferenced` searches for the URL inside each JSON with `includes`, both raw and as it would come escaped inside a JSON string.
- [ ] **Step 4: Run** `pnpm vitest run lib/panorama-compress.test.ts`. Expected: PASS.

### Task 3: Script de migración

**Files:**
- Create: `scripts/compress-panoramas.ts`
- Modify: `package.json` (script `"compress:panoramas": "node --env-file=.env.local scripts/compress-panoramas.ts"`), `.gitignore` (`.compress-panoramas-manifest.json`)

**Interfaces:**
- Consumes: Task 2 entera; `fetchAllPages` and `storagePathFromPublicUrl` (`lib/panorama-backfill.ts`).

Follow the pattern of `scripts/backfill-panorama-previews.ts`: same header comment with usage, same `BUCKET = 'project-media'`, paging, re-reading each row before writing, and the list of `failures`.

- [ ] **Step 1: Write the script**, with three modes:
  - **No flags (dry run):**
    - Scan the URLs of `projects.common_areas_tour`, `buildings.amenities_tour`, `units.tour_data` (node `imageUrl`), `units.tour_image_url` and `floors.view_panorama`.
    - For each unique URL inside the bucket, read `/storage/v1/object/info/public/<bucket>/<path>` (size, type and cache-control, **without downloading**).
    - Print the planned action (`migrationAction(…, null)`) and total MB.
    - Write nothing.
  - **`--apply`:**
    - Per unique URL not yet migrated (`isMigratedPath`): download it, encode with sharp `jpeg({ quality: 90, mozjpeg: true })` at the same resolution, and decide with `migrationAction`.
    - `reencode` uploads the JPEG; `copy` uploads the original bytes. Both go to `migratedPathFor(path)` with `cacheControl: '31536000'` and `upsert: false`. "Already exists" → reuse it (resumable run).
    - If the node has no preview, generate one with the same parameters as the backfill (1024×512, q60, `previewPathFor(newPath)`).
    - Then rewrite every row with `rewriteTour` / `rewriteUrl`, re-reading before writing, and only if something changed.
    - Write to `.compress-panoramas-manifest.json` the pairs `{ oldUrl, newUrl }`, appending to any previous runs.
    - At the end, print MB before → after.
  - **`--delete-old`:**
    - Read the manifest. Load all rows of `projects`, `buildings`, `floors`, `units`, `aerial_slides`, `amenities` and `points_of_interest` with `select('*')`, paged, and `JSON.stringify` each one.
    - For each pair: delete the old path only if `!isReferenced(oldUrl, rows)` **and** `isReferenced(newUrl, rows)`. Print what it deletes and what it skips, and why.
- [ ] **Step 2: Typecheck** `pnpm exec tsc --noEmit -p .`. Expected: no new errors in `scripts/compress-panoramas.ts`.
- [ ] **Step 3: Read-only dry run** `pnpm compress:panoramas`. Expected:
  - it lists the ~120 panoramas;
  - the 47 of `duplex-rincones-de-manantiales-2` show `reencode (png)`;
  - no `--apply` was run.

  It only reads. **Do not run `--apply`:** the user runs it.

### Task 4: Matemática de cámara y rumbo de llegada

**Files:**
- Create: `components/tour/transition-math.ts`
- Test: `components/tour/transition-math.test.ts`

**Interfaces:**
- Produces:
  - all duration constants from Global Constraints (exported);
  - `normalizeYaw(rad: number): number` → (−π, π];
  - `shortestYawTarget(from: number, to: number): number`. Returns the `to` equivalent closest to `from`, to interpolate without going the long way round;
  - `easeInOutCubic(t: number): number`;
  - `lerpView(a: ViewParams, b: ViewParams, t: number): ViewParams`;
  - `type ViewParams = { yaw: number; pitch: number; fov: number }`;
  - `planKeyFor(nodeId: string, miniMap: MiniMapModel | null | undefined): string | null`. Returns `` `${splitSceneKey(nodeId)?.chapterId ?? ''}|${miniMap.nodes[nodeId].floorKey}` `` or `null` if the minimap has no data for that node;
  - `arrivalView(args: { hotspot: TourLinkHotspot | null; from: TourNode; to: TourNode; samePlan: boolean }): { yaw: number; pitch: number } | null`.

- [ ] **Step 1: Write the failing tests:**

```ts
it('shortestYawTarget crosses ±π the short way', () => {
  expect(shortestYawTarget(3.0, -3.0)).toBeCloseTo(-3.0 + 2 * Math.PI);
});
it('normalizeYaw leaves it in (−π, π]', () => {
  expect(normalizeYaw(3 * Math.PI)).toBeCloseTo(Math.PI);
});
describe('arrivalView', () => {
  const deg = (d: number) => (d * Math.PI) / 180;
  const node = (heading?: number): TourNode => ({ id: 'n', name: 'n', imageUrl: 'u', planPoint: heading == null ? undefined : { x: 0, y: 0, heading } });
  it('targetYaw/targetPitch from the admin win', () => {
    expect(arrivalView({ hotspot: { yaw: 0, pitch: 0, targetNodeId: 't', targetYaw: 1, targetPitch: 0.2 }, from: node(0), to: node(0), samePlan: true })).toEqual({ yaw: 1, pitch: 0.2 });
  });
  it('same plan and both calibrated: travel bearing minus the destination heading', () => {
    // S points north (0°), the arrow is 90° to the right → travel bearing 90°; T has heading 45° → arrives looking at 45°.
    const v = arrivalView({ hotspot: { yaw: deg(90), pitch: 0, targetNodeId: 't' }, from: node(0), to: node(45), samePlan: true });
    expect(v!.yaw).toBeCloseTo(deg(45));
  });
  it('different plan → null (initialView is used)', () => {
    expect(arrivalView({ hotspot: { yaw: 0, pitch: 0, targetNodeId: 't' }, from: node(0), to: node(0), samePlan: false })).toBeNull();
  });
  it('without heading on either one → null', () => {
    expect(arrivalView({ hotspot: { yaw: 0, pitch: 0, targetNodeId: 't' }, from: node(), to: node(0), samePlan: true })).toBeNull();
  });
});
```

  Also: `planKeyFor` with a prefixed minimap returns `'cap|base'`, and without data returns `null`.
- [ ] **Step 2: Run** `pnpm vitest run components/tour/transition-math.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The pitch in case 2 is 0.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 5: Camino por flechas (caminata)

**Files:**
- Create: `components/tour/tour-path.ts`
- Test: `components/tour/tour-path.test.ts`

**Interfaces:**
- Consumes: `planKeyFor`, `MAX_HOPS` (Task 4); `splitSceneKey` (`lib/project-tour.ts`).
- Produces:
  - `type TransitionLeg = { toNodeId: string; via: { yaw: number; pitch: number } | null; hotspot: TourLinkHotspot | null }`
  - `hopPath(tour: TourData, fromId: string, toId: string, sameWalkArea: (a: string, b: string) => boolean): TourLinkHotspot[] | null`. Shortest BFS over `linkHotspots` that only passes through nodes with `sameWalkArea(fromId, n)`. Returns the arrows in order, or `null` if there is no path or it is longer than `MAX_HOPS`.
  - `sameWalkArea(miniMap): (a: string, b: string) => boolean`. Same chapter (`splitSceneKey`, or both without prefix), and both `planKeyFor` equal, or both `null`.
  - `planLegs(tour: TourData, fromId: string, toId: string, opts: { sameWalkArea: (a: string, b: string) => boolean; isReady: (nodeId: string) => boolean; reducedMotion: boolean }): TransitionLeg[]`:
    - 1 arrow → `[{ toNodeId, via: arrow, hotspot }]`;
    - 2–3 arrows with every intermediate `isReady` → one leg per arrow;
    - anything else, or `reducedMotion` → `[{ toNodeId, via: null, hotspot: null }]` (direct).

- [ ] **Step 1: Write the failing tests.** Build a graph A→B→C→D→E, all on the same plan:
  - `planLegs(A, B)` → 1 leg with `via` = the arrow A→B;
  - `planLegs(A, D)` with all ready → 3 legs B, C, D;
  - `planLegs(A, D)` with C not ready → 1 direct leg;
  - `planLegs(A, E)` (4 arrows) → direct;
  - A and D on different floors (`sameWalkArea` false for D) → direct;
  - `reducedMotion` → direct even for a neighbor;
  - a node with an arrow to itself or a cycle A↔B does not hang the BFS.
- [ ] **Step 2: Run** `pnpm vitest run components/tour/tour-path.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 6: Cola de precarga

**Files:**
- Create: `components/tour/preload-queue.ts`
- Modify: `components/tour/panorama-levels.ts` (`neighborImageUrls` stays; it is called from here)
- Test: `components/tour/preload-queue.test.ts`

**Interfaces:**
- Consumes: `neighborImageUrls(tour, nodeId, order, max)` (exists), `NEIGHBOR_MAX` (Task 4).
- Produces:
  - `type PreloadItem = { url: string; kind: 'full' | 'preview' }`
  - `proximityOrder(tour: TourData, currentId: string, stepOrder: string[]): string[]`. All node ids except the current one, sorted by:
    1. the current one's chapter before the rest;
    2. within its chapter, BFS distance by arrows (unreachable ones after);
    3. distance in `stepOrder`.

    Other chapters go by position in `stepOrder` counting forward from the current one.
  - `preloadPlan(tour: TourData, currentId: string, stepOrder: string[], opts: { saveData: boolean }): PreloadItem[]`. Tier 1: `neighborImageUrls(…, NEIGHBOR_MAX)` as `full`. Tier 2: every `previewUrl` in `proximityOrder`. Tier 3: every `imageUrl` in `proximityOrder` (left out when `saveData`). No repeats (the first appearance wins).
  - `createPreloadQueue(load: (url: string) => Promise<void>): PreloadQueue`, with:
    - `setPlan(owner: string, items: PreloadItem[]): void` — this owner becomes the active one, and its plan replaces the previous one;
    - `remove(owner: string): void`;
    - `pause(): void`;
    - `resume(): void`;
    - `isLoaded(url: string): boolean`.

    One download at a time. Only the active owner's plan is processed. Failed URLs are not retried in the same session.
  - `preloadQueue` (module singleton). It uses `loadImage(url)`: `new Image()`, `crossOrigin = 'anonymous'`, `decoding = 'async'`, and resolves on `onload` or `onerror`.

- [ ] **Step 1: Write the failing tests.**
  - `preloadPlan`: neighbors first, then the previews, then the full ones by proximity; with `saveData`, no tier 3; no repeated URLs.
  - `proximityOrder`: another chapter goes after the current one.
  - Queue, with `load` = deferred promises:
    - only 1 download in flight;
    - `pause` stops the next one and `resume` continues;
    - `setPlan` from another owner replaces the order;
    - `remove(activeOwner)` stops it;
    - `isLoaded` is true after it resolves;
    - an already loaded URL is not downloaded again when it comes back in another plan.
- [ ] **Step 2: Run** `pnpm vitest run components/tour/preload-queue.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm vitest run components/tour/preload-queue.test.ts components/tour/panorama-levels.test.ts`. Expected: PASS.

### Task 7: Runner de transiciones

**Files:**
- Create: `components/tour/camera-tween.ts`, `components/tour/scene-transition.ts`
- Modify: `types/marzipano.d.ts`. Add:
  - `Scene.switchTo(opts?: { transitionDuration?: number; transitionUpdate?: (t: number, newScene: Scene, oldScene: Scene | null) => void }, done?: () => void)`;
  - `Layer.setEffects(e: { opacity?: number })`;
  - `Scene.listLayers(): Layer[]`;
  - `Viewer.destroyScene(scene: Scene)`.
- Modify: `components/tour/scene-ready.ts`. Export `isSceneReady(scene: Scene): boolean` (the `loaded()` that already exists inside).
- Test: `components/tour/scene-transition.test.ts`

**Interfaces:**
- Consumes: Task 4 (constants, `shortestYawTarget`, `lerpView`, `easeInOutCubic`), `TransitionLeg` (Task 5), `whenSceneReady` / `isSceneReady`.
- Produces:
  - `animateView(view: RectilinearView, to: ViewParams, ms: number): { done: Promise<boolean>; cancel(): void }`. Uses `requestAnimationFrame`. Interpolates with `easeInOutCubic`; the yaw goes through `shortestYawTarget`. Resolves `true` if it finished and `false` if it was cancelled.
  - `createTransitionRunner(deps: TransitionDeps): { go(legs: TransitionLeg[], arrival: { yaw: number; pitch: number } | null): void; dispose(): void }`, with:

```ts
interface TransitionDeps {
  sceneFor(nodeId: string): Scene | undefined;
  /** Temporary scene with the preview (created on request); null if the node has none or it is not loaded. */
  previewSceneFor(nodeId: string): Scene | null;
  dropPreviewScene(nodeId: string): void;
  currentScene(): Scene | null;
  setBlur(on: boolean): void;
  setLoadingHint(on: boolean): void;
  setHotspotsVisible(scene: Scene, visible: boolean): void;
  pauseAutorotate(paused: boolean): void;
  pauseQueue(paused: boolean): void;
  reducedMotion(): boolean;
  onArrive(nodeId: string): void;
}
```

**Behavior (spec §3–§5):**
- **Direct leg or last leg:**
  1. Push: `animateView(current, { yaw: via?.yaw ?? current yaw, pitch: via?.pitch ?? current pitch, fov: PUSH_FOV }, PUSH_MS)`. Starts immediately, in parallel with `whenSceneReady(target)`.
  2. If the target is ready, put its view at `arrival ?? initialView` with fov `PUSH_FOV`. Then `switchTo({ transitionDuration: ARRIVE_FADE_MS, transitionUpdate })`, where the update applies `layer.setEffects({ opacity: t })` and opens the fov from `PUSH_FOV` to the normal one with ease.
  3. Release the pin `ARRIVE_FADE_MS + 500` ms after the switch.
- **Not ready at the end of the push:**
  - With `previewSceneFor`: enter the preview with the same update, plus `setBlur(true)`. When the full one arrives: copy the view parameters, `switchTo` the full one with `PREVIEW_SWAP_MS`, then `setBlur(false)` and `dropPreviewScene`.
  - Without a preview: wait, then enter as in 2.
- **The notice:** `setLoadingHint(true)` at `LOADING_HINT_MS` from `go()` if the sharp one has not arrived. `false` on arrival or cancel.
- **Intermediate legs:**
  - push `HOP_PUSH_MS` + fade `HOP_FADE_MS`, without opening the fov and with the scene's arrows hidden;
  - uses the full one if `isSceneReady`, otherwise its preview scene (with blur);
  - `onArrive` only on the last one.
- **Reduced motion:** no push, no preview; `switchTo({ transitionDuration: REDUCED_FADE_MS })` when it is ready.
- **New `go()` or `dispose()`:** cancel the tweens, release pins, drop preview scenes, `setBlur(false)`, `setLoadingHint(false)`, and resume the queue and autorotate. `pauseQueue(true)` and `pauseAutorotate(true)` stay on while the transition lasts.

- [ ] **Step 1: Write the failing tests** with fake scenes/views (pattern from `VirtualTour.test.tsx`) and `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })`:
  - `go` with the target NOT loaded: the current view already received `setParameters` before any load (the movement starts immediately).
  - Target ready at the end of the push: `switchTo` with `transitionDuration: 700`; `onArrive('T')`; the target view ends at the `arrival` yaw.
  - Not ready, with a preview: it enters the preview with `setBlur(true)`. On load: `switchTo` of the full one with 300 ms, `setBlur(false)`, `dropPreviewScene('T')`.
  - Not ready, without a preview: `setLoadingHint` is not called before 2500 ms. It is called at 2500, and on arrival it goes `false`.
  - **Review Focus 2:** a target that never loads. At `SCENE_READY_TIMEOUT_MS` the transition shows it anyway, and blur and loading hint end up `false`.
  - **Review Focus 1:** `go(B)` and `go(C)` before B arrives. B's pin is released, B's preview is dropped, only `onArrive('C')` fires, and blur ends up `false`.
  - **Review Focus 3:** current yaw 3.0 and arrow at −3.0. The interpolated yaws never cross 0 (short way round) and the push takes exactly `PUSH_MS`.
  - **Review Focus 4:** `dispose()` mid-push. No more `setParameters` on later frames, and no pin is left.
  - Three-leg caminata: `switchTo` is called in order B, C, D; arrows hidden on B and C; `onArrive` only with D.
  - `reducedMotion() === true`: no `setParameters` (no push), a single `switchTo` with 1000, and `previewSceneFor` is never called.
  - `pauseQueue(true)` at the start and `pauseQueue(false)` at the end or on cancel.
- [ ] **Step 2: Run** `pnpm vitest run components/tour/scene-transition.test.ts components/tour/scene-ready.test.ts`. Expected: FAIL in scene-transition.
- [ ] **Step 3: Implement** `camera-tween.ts`, `scene-transition.ts`, `isSceneReady`, and the types.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 8: Integrar en `VirtualTour`

**Files:**
- Modify: `components/tour/VirtualTour.tsx`, `app/globals.css` (blur on the canvas)
- Test: `components/tour/VirtualTour.test.tsx`

**Interfaces:**
- Consumes: `createTransitionRunner` (Task 7), `planLegs` and `sameWalkArea` (Task 5), `arrivalView` and `planKeyFor` (Task 4), `preloadQueue` and `preloadPlan` (Task 6), `isSceneReady`.
- Produces: new prop `stepOrder?: string[]` (order of steps across the whole viewer; default: the order the viewer already computes today, `buildTourSteps(...).order` or `tourData.nodes` order).

- [ ] **Step 1: Adapt the Marzipano mock** in `VirtualTour.test.tsx`:
  - `view()` with `fov()` and `setParameters` that save;
  - `switchTo(opts, done)` that calls `transitionUpdate?.(1, …)` and `done?.()`;
  - `listLayers`, `setEffects`, `destroyScene`;
  - fake `requestAnimationFrame`.

  Then write the failing tests:
  - tapping an arrow moves the current camera before the destination arrives;
  - the loading pill does NOT appear at 300 ms and DOES appear at 2500 ms. This replaces the expectation of the current test "if it takes a while, it says it is loading";
  - `controlRef.goTo` to a node 2 arrows away, with the intermediate loaded, goes through it;
  - **Review Focus 4:** unmounting the viewer calls `preloadQueue.remove(owner)` (spy) and leaves no viewer behind (`pano.live === 0`);
  - when it mounts and when it changes scene, `preloadQueue.setPlan` receives the plan from `preloadPlan` (spy).
- [ ] **Step 2: Run** `pnpm vitest run components/tour/VirtualTour.test.tsx`. Expected: FAIL in the new ones.
- [ ] **Step 3: Implement.**
  - Replace `showScene`/`cancelPendingScene`/`navRef` with the runner, created inside `initMarzipano` with:
    - `previewSceneFor`: creates `viewer.createScene` with `ImageUrlSource` of `previewUrl` and `EquirectGeometry([{ width: 1024 }])`, only if `preloadQueue.isLoaded(previewUrl)`;
    - `dropPreviewScene`: `viewer.destroyScene`;
    - `setBlur`: class `vt-blur` on the container;
    - `pauseAutorotate`: `viewer.stopMovement()` / `setIdleMovement` again.
  - Hotspot `activate` and `goToNode` call a `navigate(toId, hotspot?)` that:
    - plans with `planLegs` (`isReady` = `isSceneReady(scene) || preloadQueue.isLoaded(previewUrl)`; `reducedMotion` from `matchMedia('(prefers-reduced-motion: reduce)')`);
    - computes `arrival` with `arrivalView` on the last leg (`samePlan` = equal `planKeyFor` and not `null`);
    - calls `runner.go`.
  - `goToNode` to the current one cancels, as today.
  - Replace the prefetch effect: on each `currentNodeId`, `preloadQueue.setPlan(ownerId, preloadPlan(tourData, currentNodeId, stepOrder, { saveData: navigator.connection?.saveData === true }))`. `ownerId` comes from `useId()`. On unmount, `remove(ownerId)`. Delete `prefetchedRef`.
  - In `globals.css`: `.vt-blur canvas { filter: blur(6px); }` plus a `transition: filter 300ms`. The hotspots are not inside the canvas, so they do not blur.
  - `SCENE_LOADING_HINT_MS` goes out; `LOADING_HINT_MS` (Task 4) is used.
- [ ] **Step 4: Run** `pnpm vitest run components/tour`. Expected: PASS (including the existing tests: sun, onYawChange, pills, ‹ › arrows).

### Task 9: `ProjectTour` usa la cola y pasa el orden completo

**Files:**
- Modify: `components/tour/ProjectTour.tsx`
- Test: `components/tour/ProjectTour.test.tsx`

**Interfaces:**
- Consumes: prop `stepOrder` (Task 8), `stops` / `sceneKey` (exist).

- [ ] **Step 1: Write the failing test.** `VirtualTour` receives `stepOrder` with the ids of all chapters in the order of `tourStops` (`sceneKey(chapterId, nodeId)`). Mock `VirtualTour` and read its props, as the existing tests do.
- [ ] **Step 2: Run** `pnpm vitest run components/tour/ProjectTour.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Pass `stepOrder={useMemo(() => stops.map(s => sceneKey(s.chapterId, s.nodeId)), [stops])}`.
  - Delete `preload()` and the effect "En la última vista del capítulo…": tier 1 of the queue already covers it, because the next one in `stepOrder` is the first of the next chapter.
  - Remove `chapterStartNode` from the imports if it is left unused.
- [ ] **Step 4: Run** `pnpm vitest run components/tour`. Expected: PASS.

### Task 10: Verificación completa y prueba en el navegador

- [ ] **Step 1:** `pnpm vitest run`. Expected: everything PASS.
- [ ] **Step 2:** `pnpm lint` and `pnpm exec tsc --noEmit -p .`. Expected: no new errors.
- [ ] **Step 3:** `pnpm dev` and open `/proyecto/torre-i/edificio/torre-i/unidad/103`, plus the project tour of `duplex-rincones-de-manantiales-2`. Use Chrome DevTools MCP, or puppeteer if the MCP is taken (memory «recorrido del proyecto»). Check and record with a screencast:
  - tapping an arrow, the camera turns toward it and moves forward without waiting;
  - it arrives facing the direction it was going (if there are calibrated directions), or the `initialView`;
  - a jump from the minimap 2–3 views away goes through the intermediate ones;
  - with throttling **Slow 4G** and the cache disabled, the movement and the preview appear before the sharp one, and «Cargando 360°» only after 2.5 s;
  - in the Network tab: one download at a time, neighbors first, and then the rest;
  - with DevTools «Emulate CSS prefers-reduced-motion: reduce»: only the fade.

  **Do not touch the admin** (it autosaves to the shared database).
- [ ] **Step 4:** Report to the user what was seen, the pending steps (`pnpm compress:panoramas` → `--apply` → later `--delete-old`; calibrating directions), and that nothing was committed.
