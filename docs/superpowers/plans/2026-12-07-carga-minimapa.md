# Carga del minimapa en un solo lugar — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the unit's "Ambientes" page the single place to load everything the 360° minimap needs (plan, room shapes, room 360° views and their placement), with visible status, a tray to rescue loose panoramas, and "Recorrido 360°" reduced to advanced extras.

**Architecture:**
- Room↔view mutations and readiness become pure functions in `lib/` with unit tests: attach, detach, delete, loose nodes and readiness.
- `UnitRoomsEditor` is split into small presentational components under `components/admin/rooms/` and orchestrates them: chips, room panel, tray, status, and the plan layer plus aim panel taken out of `TourNodePlacer`.
- `TourEditor` gets an opt-in `unitExtrasOnly` mode. Unit screens use it; project and building tours don't.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind v4, vitest + @testing-library/react (jsdom via `// @vitest-environment jsdom` comment), pnpm.

**Spec:** `docs/superpowers/specs/2026-12-07-carga-minimapa-design.md`

## Global Constraints

- No SQL, no change to persisted types: everything stays in `rooms`, `levels`, `tour_data` (jsonb) via `PATCH /api/admin/units/[id]` exactly as `persistLevel` / `persistTour` do today.
- Never overwrite or drop loaded content as a side effect. An assignment to a room that has a principal becomes an extra view. Removing a view detaches it to the tray. Only "Borrar" in the tray deletes, after confirmation.
- Admin UI copy is Spanish (rioplatense, "vos"), matching the existing editor. Admin is not i18n'd: plain strings.
- Browser checks must not edit anything: admin inputs autosave to the shared Supabase. Verify with tests; look in the browser read-only.
- `TourEditor` default behavior (project/building common-area tours) must not change.
- Commits: the user commits only when they ask. Do not commit per task; the last task ends ready to commit.
- Run tests with `pnpm vitest run <path>`; typecheck with `npx tsc --noEmit -p .`; lint with `npx eslint <files>`.

## Review Focus

1. **Duplex (two levels).** Assigning a tray node while "Planta alta" is active stores `roomLevel` = that level's key. A level-2 room's primary is found by `tourNodeId` across all levels. Pinned in Task 2 and Task 7.
2. **Id collisions.** Uploading a new view for room `cocina` when a detached node `cocina` still sits in the tray creates a new unique id and never reuses or overwrites the old one. Pinned in Task 2.
3. **The start scene.** Detaching the node that is `initialNodeId` keeps `initialNodeId` (the node still exists). Deleting it from the tray moves `initialNodeId` to the first remaining node, or returns `null` when none remain. Pinned in Task 2.
4. **Stale links.** A `room.tourNodeId` pointing to a node that no longer exists counts as "sin 360°". Attaching then creates a new primary. Pinned in Task 1 and Task 2.
5. **Pending rotation.** Switching the selected view while a ±15° rotation is pending flushes that save to the previously selected node. This keeps today's `TourNodePlacer` behavior. Pinned in Task 4.

---

### Task 1: Readiness and loose nodes (pure)

**Files:**
- Modify: `lib/tour-minimap.ts` (append)
- Test: `lib/tour-minimap.test.ts` (append a `describe('minimapReadiness')` and `describe('looseTourNodes')`)

**Interfaces:**
- Produces:
  - `export interface RoomReadiness { roomId: string; name: string; hasShape: boolean; hasView: boolean; viewsTotal: number; viewsPlaced: number }`
  - `export interface LevelReadiness { key: string; label: string; hasPlan: boolean; rooms: RoomReadiness[] }`
  - `export interface MinimapReadiness { levels: LevelReadiness[]; looseCount: number; ready: boolean; complete: boolean; missing: { plan: number; shape: number; view: number } }`
  - `export function looseTourNodes(tour: TourData | null | undefined, levels: { key: string; rooms: Room[] }[]): TourNode[]`
  - `export function minimapReadiness(unit: MiniMapUnitLike, tour: TourData | null | undefined): MinimapReadiness`

Definitions:
- **hasShape:** polygon with ≥3 points.
- **hasView:** `roomViewNodes(tour, room, levelKey).length > 0`, where a primary only counts if its node exists.
- **viewsPlaced:** count of those views with a `planPoint`.
- **Levels:** base (`BASE_LEVEL`, label "Planta baja") plus `unit.levels` (key `l.id`, label `l.label`). Levels with zero rooms and no plan are omitted.
- **Loose node:** not the `tourNodeId` of any room on any level, and not having a `roomId` that matches an existing room on `nodeLevel(n)`.
- **ready:** `buildMiniMap(unit, tour, { base: 'Planta baja', baseShort: 'PB' })?.floors.some(f => f.markers.length > 0) ?? false`.
- **complete:** at least one room overall, and every listed level with rooms has a plan, and every room has a shape and a view.
- **missing:** counts levels-with-rooms without a plan, rooms without a shape, and rooms without a view.

- [ ] **Step 1: Write the failing tests.** Tests and assertions:
  - `'una unidad sin ambientes no está completa ni lista'`: `minimapReadiness({ roomPlanImage: 'p.png', rooms: [] }, null)` → `complete === false`, `ready === false`, `levels` empty.
  - `'cuenta lo que falta por ambiente'`: base plan `'p.png'` and rooms `[living (square polygon, tourNodeId 'n1'), cocina (polygon [], no tourNodeId)]`, with tour nodes `[n1]`. Expect:
    - `missing` equals `{ plan: 0, shape: 1, view: 1 }`;
    - `complete === false`, `ready === true`;
    - living has `{ hasShape: true, hasView: true, viewsTotal: 1, viewsPlaced: 0 }`.
  - `'un tourNodeId a un nodo que ya no existe cuenta como sin 360°'`: a room with `tourNodeId: 'gone'` and an empty tour → `hasView === false`.
  - `'planta alta con ambientes y sin plano cuenta como plano faltante'`: `levels: [{ id: 'pa', label: 'Planta alta', planImage: '', rooms: [room] }]` → `missing.plan === 1`. With `levels: [{ id: 'pa', label: 'Planta alta', planImage: '', rooms: [] }]`, the level is omitted.
  - `'completa cuando cada ambiente tiene forma y 360°'` → `complete === true`.
  - `looseTourNodes`:
    - Given nodes `[n1 (primary of living), x (roomId 'living', roomLevel 'base'), y (roomId 'borrado'), z (no link)]`, expect ids `['y', 'z']`.
    - A node with `roomId: 'hab', roomLevel: 'pa'` is loose when `hab` only exists on base, and not loose when `hab` exists on level `pa`.

- [ ] **Step 2: Run to verify failure:** `pnpm vitest run lib/tour-minimap.test.ts`. Expected: FAIL, functions not exported.
- [ ] **Step 3: Implement** both functions in `lib/tour-minimap.ts` with the definitions above, reusing `roomViewNodes`, `nodeLevel`, `isDrawn` and `buildMiniMap`.
- [ ] **Step 4: Verify:** `pnpm vitest run lib/tour-minimap.test.ts`. Expected: PASS.

---

### Task 2: Room↔view mutations (pure)

**Files:**
- Create: `lib/unit-room-views.ts`
- Test: `lib/unit-room-views.test.ts`

**Interfaces:**
- Consumes: `roomViewNodes`, `nodeLevel`, `BASE_LEVEL` from `lib/tour-minimap.ts`.
- Produces (all pure; they return new objects and never mutate their inputs):
  - `export type RoomViewsResult = { tour: TourData; rooms: Room[] }`
  - `export function attachViewToRoom(tour: TourData | null, rooms: Room[], roomId: string, levelKey: string, source: { url: string } | { nodeId: string }): RoomViewsResult`
  - `export function detachViewFromRoom(tour: TourData, rooms: Room[], roomId: string, levelKey: string, nodeId: string): RoomViewsResult`
  - `export function deleteTourNode(tour: TourData, nodeId: string): TourData | null`
  - `export function incomingLinkCount(tour: TourData, nodeId: string): number`
  - `export function replaceViewImage(tour: TourData, nodeId: string, url: string): TourData`
  - `export function addLooseNode(tour: TourData | null, url: string): TourData` — node id `suelta`, `suelta-2`… (unique), name `'Panorámica'`, no room link, default `initialView`; sets `initialNodeId` if empty.

Rules:
- **attach, room has no valid primary** (no `tourNodeId`, or it points to a missing node): the node becomes the primary. `room.tourNodeId = node.id`, the node has no `roomId`/`roomLevel`, and `node.name = room.name`.
- **attach, room has a valid primary:** the node becomes an extra. `roomId = roomId`, `roomLevel = levelKey`, `viewLabel = 'Vista N'` (N = current view count + 1) and `name = '<room.name> · Vista N'`.
- **`{ url }`:** creates a node with `initialView { yaw: 0, pitch: 0, fov: Math.PI / 2 }`. The id is `room.id` for a primary, or `<primaryId>-v<N>` for an extra, suffixed `-2`, `-3`… until unique in `tour.nodes`.
- **`{ nodeId }`:** links the existing node and keeps its `imageUrl`, `planPoint` and hotspots.
- **`initialNodeId`:** set to the attached node if it was empty.
- **detach:** the node stays in `tour.nodes` without `roomId`/`roomLevel` (loose). If it was the room's primary, the first extra, in `roomViewNodes` order, becomes the primary: `tourNodeId` = its id, its `roomId`/`roomLevel` are removed, and its `name` becomes `room.name`. With no extras, the room's `tourNodeId` is cleared. `initialNodeId` is unchanged.
- **deleteTourNode:** removes the node and every `linkHotspots` entry targeting it from the other nodes. If it was `initialNodeId`, that moves to the first remaining node. Returns `null` when no nodes remain.

- [ ] **Step 1: Write the failing tests** (`lib/unit-room-views.test.ts`):
  - `'la primera 360° de un ambiente queda como principal'`: attach `{ url: 'a.jpg' }` to `cocina` with a null tour. Expect `rooms[cocina].tourNodeId === 'cocina'`, the node `name === 'Cocina'` with no `roomId`, and `tour.initialNodeId === 'cocina'`.
  - `'con principal, entra como extra y no la pisa'`: `cocina` has primary `cocina` (`imageUrl 'old.jpg'`). Attaching `{ url: 'b.jpg' }` adds node `cocina-v2` with `roomId 'cocina'`, `roomLevel 'base'`, `viewLabel 'Vista 2'`, `name 'Cocina · Vista 2'`, and the primary's `imageUrl` stays `'old.jpg'`.
  - `'id único aunque haya una suelta con el mismo id'`: tour has loose node `cocina`, and the room has no `tourNodeId`. Attaching `{ url }` creates `cocina-2`; the loose `cocina` is untouched.
  - `'asignar un nodo suelto en planta alta guarda roomLevel de esa planta'`: the room `hab` has a primary, and attaching `{ nodeId: 'z' }` with `levelKey 'pa'` gives `z.roomLevel === 'pa'`.
  - `'asignar un nodo suelto conserva su ubicación y flechas'`: a node with a `planPoint` and `linkHotspots` keeps both after attach.
  - `'quitar la principal promueve la primera extra'`: primary `p` with extras `[e1, e2]`. Detaching `p` gives `room.tourNodeId === 'e1'`, `e1` without `roomId`, `e1.name === room.name`, and `p` still in `tour.nodes` without `roomId`.
  - `'quitar la única vista deja el ambiente sin 360° y el nodo suelto'`.
  - `'quitar la escena inicial no cambia initialNodeId'`.
  - `deleteTourNode`:
    - removes the hotspots that point to it (`incomingLinkCount` before = 1, after = 0);
    - moves `initialNodeId`;
    - returns `null` when it was the last node.
  - `replaceViewImage` changes only that node's `imageUrl`.
  - `addLooseNode` twice on a null tour → ids `['suelta', 'suelta-2']`, `initialNodeId === 'suelta'`, and `looseTourNodes` (Task 1) returns both.
- [ ] **Step 2: Run:** `pnpm vitest run lib/unit-room-views.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `lib/unit-room-views.ts` following the rules.
- [ ] **Step 4: Verify:** `pnpm vitest run lib/unit-room-views.test.ts lib/tour-minimap.test.ts`. Expected: PASS.

---

### Task 3: Truthful "Ambientes" status in the unit menu

**Files:**
- Modify: `components/admin/unit-groups/registry.ts` (the `ambientes` item, ~line 46)
- Test: `components/admin/unit-groups/registry.test.ts`

**Interfaces:**
- Consumes: `minimapReadiness` (Task 1), called with `{ roomPlanImage: u.room_plan_image, rooms: u.rooms, levels: u.levels }` and `u.tour_data`.

Status: `'empty'` when there are no rooms on any level; `'complete'` when `readiness.complete`; otherwise `'partial'`.

- [ ] **Step 1: Failing tests** in `describe('UNIT_GROUP_NAV.status ambientes')`, using `makeRow`:
  - no rooms → `'empty'`;
  - one room with no polygon → `'partial'` (today this returns `'complete'`);
  - plan plus a room with a shape and a linked node in `tour_data` → `'complete'`;
  - a room only in `levels[0].rooms` → not `'empty'`.
- [ ] **Step 2: Run** `pnpm vitest run components/admin/unit-groups/registry.test.ts`. Expected: FAIL on `'partial'`.
- [ ] **Step 3: Implement** the new `status`.
- [ ] **Step 4: Verify.** Expected: PASS.

---

### Task 4: Split `TourNodePlacer` into hook + plan layer + aim panel

**Files:**
- Create: `components/admin/rooms/useViewAim.ts`, `components/admin/rooms/PlanViewsLayer.tsx`, `components/admin/rooms/ViewAimPanel.tsx`
- Move/rename test: `components/admin/TourNodePlacer.test.tsx` → `components/admin/rooms/ViewAim.test.tsx` (same cases, rendered through a small harness composing the three)
- Delete: `components/admin/TourNodePlacer.tsx` (after Task 7 stops importing it; in this task leave it, and delete in Task 7)

**Interfaces:**
- Produces:
  - `PlacerView` (move the type here from `TourNodePlacer`, same fields: `nodeId, title, imageUrl, planPoint?, initialView?`).
  - `export function useViewAim(view: PlacerView | null, onSave: (nodeId: string, planPoint: TourPlanPoint | undefined) => Promise<boolean>): { heading: number; hasHeading: boolean; saving: boolean; coneRef: React.RefObject<SVGSVGElement | null>; handleYaw: (yaw: number) => void; place: (x: number, y: number) => void; remove: () => void; rotate: (deltaDeg: number) => void; setDraft: (deg: number) => void; commit: (deg: number) => void }`. It moves today's logic as is: the draft reset when the view changes, cone rotation with the preview camera, the 600 ms rotate debounce, the cancel-pending on place or remove, and the flush on unmount.
  - `export default function PlanViewsLayer(props: { planImage: string; rooms: Room[]; views: PlacerView[]; selectedId: string | null; aim: ReturnType<typeof useViewAim>; onSelect: (nodeId: string) => void; highlightRoomId?: string | null })`. It renders the plan image, the dashed room polygons, the markers and cones (today's JSX), with `highlightRoomId`'s polygon emphasized. Clicking the plan with a selected view calls `aim.place(x, y)`, with the % coordinates rounded to 0.1 as today.
  - `export default function ViewAimPanel(props: { view: PlacerView; aim: ReturnType<typeof useViewAim> })`. It renders the `VirtualTour` preview (`hideNodeNav`, `onYawChange={aim.handleYaw}`) and either "Tocá el plano donde se sacó esta panorámica." (no planPoint) or the slider, ±15°, degrees and "Quitar del plano".
- [ ] **Step 1: Move the test** to `components/admin/rooms/ViewAim.test.tsx`. Keep every existing case, including the debounce with fake timers and the "Quitar cancels pending rotate" case, rendering a harness `function Harness({ views, onSave })` that holds `selectedId`. Add the Review Focus case `'cambiar de vista con un giro pendiente lo guarda en la vista anterior'`: rotate +15 on view A, select view B before 600 ms, and expect `onSave` called with A's nodeId and the new heading.
- [ ] **Step 2: Run** `pnpm vitest run components/admin/rooms/ViewAim.test.tsx`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the three files by moving code out of `TourNodePlacer.tsx`.
- [ ] **Step 4: Verify:** the new test passes, and so does `components/admin/TourNodePlacer.test.tsx`, which is still present.

---

### Task 5: Chips, status summary and loose-panorama tray

**Files:**
- Create: `components/admin/rooms/RoomChips.tsx`, `components/admin/rooms/MinimapStatus.tsx`, `components/admin/rooms/LoosePanoramasTray.tsx`
- Test: `components/admin/rooms/RoomChips.test.tsx`, `components/admin/rooms/LoosePanoramasTray.test.tsx` (MinimapStatus cases go in RoomChips.test.tsx)

**Interfaces:**
- Consumes: `RoomReadiness`, `MinimapReadiness` (Task 1).
- Produces:
  - `RoomChips(props: { rooms: { room: Room; color: string; readiness: RoomReadiness }[]; activeId: string | null; onSelect: (roomId: string) => void; onDropNode?: (roomId: string, nodeId: string) => void })`. Each chip is a button with `aria-pressed` and shows the room name plus a status label:
    - `'✓'` when it has a shape, a view and all views placed;
    - else `'sin forma'`;
    - else `'sin 360°'`;
    - else `'vista sin ubicar'` (first missing wins, in that order).
    - A chip accepts drops of `dataTransfer` type `application/x-tour-node`.
  - `MinimapStatus(props: { readiness: MinimapReadiness })`.
    - When `complete`: "Minimapa listo".
    - Otherwise: "Falta para el minimapa: " plus the non-zero parts joined by " · ": `'N plano(s) de planta'`, `'N ambiente(s) sin forma'`, `'N ambiente(s) sin 360°'`. Use the singular for 1.
    - When `!ready`, add "— todavía no se ve en el sitio".
  - `LoosePanoramasTray(props: { nodes: TourNode[]; rooms: Room[]; onAssign: (nodeId: string, roomId: string) => void; onDelete: (nodeId: string) => void; onUpload: (url: string) => void })`.
    - Title: "Panorámicas sin ambiente (N)".
    - Each node shows a thumbnail (`imageUrl`), its name, a select labelled `Asignar ${name} a ambiente` with the `rooms`, and a "Borrar" button.
    - Thumbnails are `draggable` and set `application/x-tour-node` = nodeId.
    - At the end, "+ Subir 360° sin ambiente" uses `ImageUploader` (`folder="tours"`) and calls `onUpload`.
    - With zero nodes, only the upload row shows, under the heading "¿Una 360° sin ambiente?".
- [ ] **Step 1: Failing tests.**
  - `RoomChips`:
    - the status label for each of the four cases;
    - a click calls `onSelect('cocina')`;
    - a `fireEvent.drop` with a `dataTransfer` `getData` stub returning `'z'` calls `onDropNode('cocina', 'z')`.
  - `MinimapStatus`:
    - the exact text `'Falta para el minimapa: 1 ambiente sin forma · 2 ambientes sin 360°'`;
    - `'Minimapa listo'` when complete.
  - `LoosePanoramasTray`:
    - choosing a room in the select calls `onAssign('z', 'cocina')`;
    - "Borrar" calls `onDelete('z')`;
    - the empty tray still offers the upload.
- [ ] **Step 2: Run** `pnpm vitest run components/admin/rooms`. Expected: FAIL.
- [ ] **Step 3: Implement** the three components. Style: the editor's existing admin palette (gray borders, `rounded-lg`, 11–13 px text, amber for warnings, `bg-brand-100 text-brand-800` for done).
- [ ] **Step 4: Verify.** Expected: PASS.

---

### Task 6: Room panel

**Files:**
- Create: `components/admin/rooms/RoomPanel.tsx`
- Test: `components/admin/rooms/RoomPanel.test.tsx`

**Interfaces:**
- Consumes: `RoomReadiness` (Task 1).
- Produces: `RoomPanel(props)`.
  - Data props:
    - `room: Room; color: string; readiness: RoomReadiness`
    - `hasPlan: boolean; pointCount: number; savingShape: boolean`
    - `views: TourNode[]`: the room's views, principal first, from `roomViewNodes`
    - `primaryId?: string; selectedViewId: string | null`
    - `aimSlot?: React.ReactNode`: Task 7 passes a `ViewAimPanel` for the selected view
  - Callbacks:
    - `onRename(name: string)`, `onDelete()`
    - `onClearShape()`, `onSaveShape()`
    - `onPhotos(updates: Partial<Pick<Room, 'imageUrl' | 'images'>>)`
    - `onSelectView(nodeId: string | null)`
    - `onUploadView(url: string)`, `onRenameView(node: TourNode, label: string)`
    - `onReplaceViewImage(node: TourNode, url: string)`, `onDetachView(node: TourNode)`
  - Sections, in order:
    1. **Name:** input, saved on blur.
    2. **Forma:** "✓ delimitada" or "Sin forma — dibujala en el plano", with Vaciar and "Guardar forma" (disabled when `pointCount < 3`). When `!hasPlan`: "Subí el plano de la planta para delimitarlo".
    3. **Fotos:** today's `ImageUploader` and `MultiImageUploader`.
    4. **Vistas 360°:**
       - one row per view: "Vista i" and an editable short name (the placeholder "Principal (ej. Mesa)" for the primary);
       - status "Ubicada" / "Sin dirección" / "Sin ubicar";
       - "Ubicar" selects the view;
       - "Cambiar imagen" uses an `ImageUploader` → `onReplaceViewImage`;
       - "Quitar" on every view, the primary included;
       - below the rows, `aimSlot` when a view is selected;
       - last, "+ Subir 360°" (`ImageUploader` `folder="tours"`) → `onUploadView`.
    5. "Borrar ambiente" at the end.
- [ ] **Step 1: Failing tests:**
  - with no views, "+ Subir 360°" is present and no "Quitar";
  - with a primary and an extra, both rows have "Quitar", and clicking the primary's calls `onDetachView` with the primary node;
  - "Ubicar" calls `onSelectView(nodeId)`;
  - "Guardar forma" is disabled with `pointCount={2}`;
  - `hasPlan={false}` shows the upload-plan hint.
- [ ] **Step 2: Run** `pnpm vitest run components/admin/rooms/RoomPanel.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify.** Expected: PASS.

---

### Task 7: Rewire `UnitRoomsEditor`

**Files:**
- Modify: `components/admin/UnitRoomsEditor.tsx` (body from the stats/placer memo ~l.590 to the end; handlers l.284–470)
- Delete: `components/admin/TourNodePlacer.tsx`, `components/admin/TourNodePlacer.test.tsx`
- Test: `components/admin/UnitRoomsEditor.test.tsx` (new; mock `global.fetch` per URL, and mock `next/dynamic`/`VirtualTour` like `TourNodePlacer.test.tsx` does today)

**Interfaces:**
- Consumes: Tasks 1, 2, 4, 5 and 6.
- New local state: `selectedViewId: string | null`, which is reset when the active room or the level changes.
- Plan area:
  - When `selectedViewId` is set, render `PlanViewsLayer`, with the active room highlighted, over the views of the active level.
  - Otherwise render `PolygonCanvas` as today, with the Rectángulo/Forma libre toggle.
  - Above the plan, a one-line mode label: "Dibujando la forma de <ambiente>" or "Ubicando <vista>: tocá el plano", plus "Volver a la forma" when ubicando.
- Layout:
  - **Header:** the title, `MinimapStatus`, and the link to Recorrido 360° (keep `onOpenTourEditor`; rename its label to "Recorrido 360° (avanzado) →").
  - **Above the body:** the level tabs, "Copiar diseño de otra unidad" (unchanged) and the plan uploader.
  - **Body:** `lg:grid-cols-[1fr_360px]`. The left column holds the plan, then `RoomChips` with "+ Agregar" / "Sugerir ambientes desde ficha", the two "Soltar … por nombre" zones and the unmatched-files list (unchanged), and `LoosePanoramasTray`. The right column holds `RoomPanel` for the active room, or a short hint ("Elegí un ambiente para cargar su forma, fotos y vistas 360°") when there is none.
- Handlers go through Task 2:
  - **`applyRoomAssignments('tours', hits)`:** fold `attachViewToRoom(…, { url })` over the hits and persist rooms and tour in one `persistLevel` call. This replaces today's overwrite of the primary's `imageUrl`.
  - **Tray "Asignar" and chip drop:** `attachViewToRoom(…, { nodeId })`.
  - **Panel "Quitar":** `detachViewFromRoom`.
  - **Tray "Borrar":** confirm via `useConfirm`. When `incomingLinkCount > 0`, the message is `¿Borrar "<name>"? N escena(s) tienen flechas hacia esta; se van a quitar.`. Then `deleteTourNode` and `persistTour`.
  - **Tray upload:** `addLooseNode` (Task 2), then `persistTour`.
  - **"Cambiar imagen":** `replaceViewImage`.
  - **Panel upload:** `attachViewToRoom(…, { url })`, then select the new node so it enters "ubicar" mode, and toast "Vista agregada. Tocá el plano donde se sacó."
- Remove: the `<select>` "— o vincular a un nodo ya cargado —", `RoomViewsBlock`, `handleRoomPanoramaUpload`'s delete branch, the old right-column list, and the bottom `TourNodePlacer` block.
- [ ] **Step 1: Failing tests** (`UnitRoomsEditor.test.tsx`; fetch mock returns a unit with `room_plan_image`, rooms `living` (shape + primary `n1`) and `cocina` (no shape), and a `tour_data` with `n1` and a loose `z`; the `/api/admin/units` list returns `[]`):
  - `'muestra qué falta para el minimapa'`: text `'Falta para el minimapa: 1 ambiente sin forma · 1 ambiente sin 360°'`.
  - `'asignar una suelta desde la bandeja la vincula sin pisar'`: choose `cocina` in "Asignar z a ambiente". Expect one PATCH whose body has `rooms` with `cocina.tourNodeId === 'z'`, and `tourData.nodes` still containing `n1` and `z`.
  - `'quitar la principal la manda a la bandeja'`: select `living`, click "Quitar" on its view, and expect the PATCH body `rooms[living].tourNodeId` to be undefined with `n1` still in `tourData.nodes`. After the response the tray lists `n1`.
  - `'en planta alta asigna con roomLevel de esa planta'`: a unit with `floors_count: 2` and `levels: [{ id: 'pa', label: 'Planta alta', planImage: 'pa.png', rooms: [hab with primary 'h1'] }]`. Switch to "Planta alta" and assign `z` to `hab`. The PATCH `tourData` has `z.roomLevel === 'pa'`.
- [ ] **Step 2: Run** `pnpm vitest run components/admin/UnitRoomsEditor.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the rewiring, and delete `TourNodePlacer.tsx` and its old test.
- [ ] **Step 4: Verify:** `pnpm vitest run components/admin lib`. Expected: PASS. Then `npx tsc --noEmit -p .`: no errors.

---

### Task 8: `TourEditor` advanced-only mode on unit screens

**Files:**
- Modify: `components/admin/TourEditor.tsx` (props l.15; upload UI ~l.389–440 and ~l.722–760; replace image ~l.638; "Borrar escena" ~l.667)
- Modify: `app/admin/(authenticated)/(project)/edificios/[id]/pisos/[floorId]/unidades/[unitId]/ambientes/page.tsx` (tab `tour`, label "Recorrido 360° (avanzado)")
- Modify: `app/admin/(authenticated)/(project)/edificios/[id]/pisos/[floorId]/unidades/[unitId]/tour/page.tsx`
- Test: `components/admin/TourEditor.test.tsx` (new)

**Interfaces:**
- Produces: `TourEditorProps` gains `unitExtrasOnly?: boolean` (default `false`) and `uploadsHint?: React.ReactNode`.
  - When `unitExtrasOnly` is on, hide: adding a scene (single and bulk), the scene image uploader, and "Borrar escena".
  - Keep: link hotspots, info hotspots, set start scene, save initial view.
  - Render `uploadsHint` above the editor.
  - With zero nodes, show only `uploadsHint` and "Todavía no hay vistas 360°."
- The tour page passes `uploadsHint` as a link: "Las panorámicas se suben en Ambientes, cada una en su ambiente." → `…/unidades/[unitId]/ambientes`. It also replaces the old paragraph about "Tour node id".
- The ambientes page tab passes `uploadsHint` as a button that switches to the `ambientes` tab.
- [ ] **Step 1: Failing tests** (mock `next/dynamic` and `VirtualTour` as in other admin tests):
  - with `unitExtrasOnly` and two nodes, there is no "Borrar escena", no "Nuevo ambiente" and no file input for new scenes, but the hint text is present;
  - without `unitExtrasOnly`, "Nuevo ambiente" is present.
- [ ] **Step 2: Run** `pnpm vitest run components/admin/TourEditor.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the prop and both page changes.
- [ ] **Step 4: Verify.** Expected: PASS.

---

### Task 9: `FloorUnitsEditor` summary instead of an embedded tour editor

**Files:**
- Modify: `components/admin/FloorUnitsEditor.tsx` (~l.981–1005, section `depto-tour-section`; remove the `TourEditor` dynamic import if unused afterwards)

**Interfaces:**
- Consumes: `minimapReadiness` (Task 1), fed with the edited unit's `room_plan_image`, `rooms`, `levels` (from the loaded unit row the form was built from) and `editUnitTourData`.
- Section "360° y minimapa — <code>":
  - one line `'N vista(s) 360° · '` plus the `MinimapStatus` text;
  - two links: "Cargar en Ambientes →" (`/admin/edificios/${buildingId}/pisos/${floorId}/unidades/${editingId}/ambientes`) and "Recorrido 360° (avanzado)" (`…/tour`).
- [ ] **Step 1: Implement**: there is no isolated test harness for this 1500-line form, and `minimapReadiness` and `MinimapStatus` are already covered.
- [ ] **Step 2: Verify:** `npx tsc --noEmit -p .`, `npx eslint components/admin/FloorUnitsEditor.tsx`, `pnpm vitest run components/admin`. Expected: no errors, PASS.

---

### Task 10: Whole-change verification

- [ ] **Step 1:** `npx tsc --noEmit -p .`. Expected: no output.
- [ ] **Step 2:** `npx eslint components/admin lib app/admin`. Expected: no new errors or warnings compared to `main`.
- [ ] **Step 3:** `pnpm vitest run`. Expected: all pass.
- [ ] **Step 4:** Read-only browser look at `/admin/edificios/<id>/pisos/<floorId>/unidades/<unitId>/ambientes` for a duplex unit and an apartment, at 1440 px and 1024 px. Click rooms and views only; never type, upload, assign or rotate.
  - Confirm the status line, the chips, the panel and the mode switch between forma and ubicar.
  - Confirm the tray shows only loose nodes.
- [ ] **Step 5:** Report to the user with the diff summary, ready to commit when they ask.
