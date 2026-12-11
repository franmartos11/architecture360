# Panel admin: velocidad y menú a la izquierda — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que las pantallas del panel de empresa y de Plataforma muestren sus datos en ~1 s (hoy ~3 s) y que sus secciones pasen de la barra de arriba a un menú a la izquierda como el del panel de proyecto.

**Architecture:**
- Las funciones de empresa del servidor se memorizan por request con `React.cache`, y lo independiente va en paralelo.
- Cada pantalla pasa a ser un `page.tsx` de servidor que llama a la misma función de datos que su ruta GET y le pasa `initialData` a una vista cliente. Las APIs quedan para filtros, recargas y mutaciones.
- El número de sin contactar llega como promesa y se muestra con `use()` dentro de `<Suspense>`.
- Un componente nuevo de menú lateral lo montan los layouts `(empresa)` y `plataforma`.

**Tech Stack:** Next.js 16 app router (React 19.2), Supabase (supabase-js 2.112), Tailwind v4 (tema `.atrium-ui`), vitest + @testing-library, pnpm.

**Spec:** docs/superpowers/specs/2026-12-10-panel-velocidad-y-menu-design.md

## Global Constraints

- Colors: use ONLY the app's existing theme classes (`.atrium-ui`: gray-*, brand-*, amber-*, red-*) and the existing tokens. Never use new raw hex values. The top bar stays dark (`bg-trevo-dark`).
- The menu looks like `app/admin/(authenticated)/(project)/ProjectAdminShell.tsx`:
  - `bg-gray-50` panel, `md:w-64`, `border-r border-gray-200`;
  - sticky at `top-[var(--app-bar-h)]` with height `calc(100dvh-var(--app-bar-h))`;
  - `NavIcon` stroke icons and `SlidingIndicator`;
  - items `min-h-[40px]` with the same `itemClass` look;
  - small uppercase section headings;
  - below `md`, a ☰ button of at least 44×44 px that opens the list.
- The project panel (route group `(project)`) does not change, and two side menus never show at once.
- The menu items come from `lib/admin-nav.ts` with the same rules:
  - an editor sees Proyectos and Equipo;
  - in support mode there is no Equipo;
  - the Plataforma variant uses `PLATFORM_NAV`.
- Access semantics do not change.
  - Server pages resolve the company with the same helpers as the API routes (`requireSalesCompany` / `getWorkingCompany`). In support mode that is the supported company.
  - Without access, the page shows the same message it shows today and never the data.
- No caching across requests (`unstable_cache`, `revalidate`, `fetch` cache) for business data. `React.cache` (per request) is the only cache.
- No SQL, no commits, no branches. Copy in rioplatense Spanish. Touch targets ≥44 px on mobile.
- The public APIs keep their contract and their tests.

## Review Focus

1. **Support mode.** A server page renders the supported company's data, not the admin's own. The menu hides Equipo. Test this with the page's data function under support.
2. **Mutation followed by `router.refresh()`.** `initialData` only seeds state (`useState(initialData)`) and never resets it when the prop changes, so in-progress edits survive (LeadFollowUp's dirty guard). The bar number still updates after the refresh. Test it: rerender the view with a different `initialData` and the local state stays.
3. **URLs with parameters** (`?project=`, `?consulta=`, `?vista=`, `?semana=`, `?range=`). The server page reads the same parameters and passes the same data the client would fetch, so there is no flash or double fetch on the first render. Test: the view with `initialData` does not call `fetch` on mount.
4. **Data error on the server.** The page does not become a Next 500. The view shows its usual error state with the same text as today. Test: the data function rejects → the page renders the view with `initialError`.
5. **Mobile menu.** It closes when you navigate, its button is ≥44 px, and the active section is marked with `aria-current`. Test this in the menu component.

---

### Task 1: One read per request, and the number off the critical path

**Files:**
- Modify: `lib/company/server.ts` (wrap `getMyCompany`, `getSupportSession`, `getWorkingCompany`, `companyProjects` with `cache` from `react`)
- Modify: `app/admin/(authenticated)/layout.tsx`
- Modify: `components/app/AppShell.tsx` (prop `uncontacted`)
- Create: `components/app/UncontactedBadge.tsx`
- Test: `lib/company/server.test.ts` (or the existing sibling test), `components/app/UncontactedBadge.test.tsx`, existing AppShell tests

**Interfaces:**
- Produces:
  - `getMyCompany`, `getWorkingCompany`, `getSupportSession`, `companyProjects` keep the same signatures, now memoized per request. `getSupportSession`'s cache key is the user id: wrap an inner `(userId, email)` function.
  - `UncontactedBadge({ count }: { count: Promise<number> | number })` is a client component. It renders the red badge (`aria-label="N sin contactar"`) or nothing when 0. Wrap it in `<Suspense fallback={null}>` when it gets a promise.
  - Layout: `uncontacted` becomes `Promise<number>`, created without `await`, from `countUncontactedLeads` (which never rejects; it returns 0 on error).

- [ ] **Step 1: Write the failing tests**
  - `getWorkingCompany` called twice in the same render does a single `company_members` query. Use `cache` with the existing mocks. If vitest has no React cache context, test that the export is the `cache(...)` wrapper by mocking `react`'s `cache` and checking it wraps the 4 functions.
  - `UncontactedBadge`:
    - with `Promise.resolve(3)` inside Suspense it ends up showing "3";
    - with 0 it shows nothing;
    - with a promise that resolves to 0 it shows nothing.
- [ ] **Step 2: Run and see them fail** — `pnpm vitest run lib/company components/app` → FAIL
- [ ] **Step 3: Implement**
  - Layout:
    - The profile and `getWorkingCompany()` go in `Promise.all`, after `getRequestUser()`.
    - `ownCompanyName` uses the cached `getMyCompany()`, so it costs no extra trip.
    - `countUncontactedLeads` is not awaited.
  - AppShell: renders the badge through `UncontactedBadge` inside Suspense. Task 2 moves it to the menu.
  - In the Tablero route (`app/api/admin/empresa/tablero/route.ts`), replace the direct `projects` query with `companyProjects(company.id)` so it shares the cache.
- [ ] **Step 4: Run** — `pnpm vitest run` (full) → PASS; `pnpm tsc --noEmit`
- [ ] **Step 5:** No commit (project rule). Write the report.

---

### Task 2: Menu on the left

**Files:**
- Create: `components/app/SideNav.tsx` (client)
- Modify: `app/admin/(authenticated)/(empresa)/layout.tsx`, `app/admin/(authenticated)/plataforma/layout.tsx` (and `plataforma/empresas/layout.tsx` if it wraps its own `main`)
- Modify: `components/app/AppShell.tsx` (remove the desktop `<nav>` with sections and the mobile row `data-app-nav-row`, plus their `items`/`itemActive`/`SectionLink` logic if nothing else uses it)
- Modify: `app/admin/(authenticated)/layout.tsx` (stop passing nav props AppShell no longer uses)
- Modify: `lib/admin-nav.ts`: add `icon` (an SVG path `d` string, like ProjectAdminShell's `NavIcon`) to `NavItem`, and `isNavItemActive(item, pathname, variant)`, moving the active rule that lives in AppShell today, including Proyectos at `/admin`
- Test: `components/app/SideNav.test.tsx`, `lib/admin-nav.test.ts`, AppShell tests (update the ones that looked for the links in the bar)

**Interfaces:**
- Consumes: `UncontactedBadge` (Task 1), `companyNavItems`, `PLATFORM_NAV`, `SlidingIndicator`/`useSlidingIndicator` (`components/admin/SlidingIndicator`).
- Produces:
  - `SideNav({ variant, items, uncontacted, title, subtitle }: { variant: 'company' | 'platform'; items: NavItem[]; uncontacted?: Promise<number>; title: string; subtitle?: string | null })`:
    - `title` is the company name, or "Plataforma" in the platform variant;
    - `subtitle` is "Soporte" when in support mode.
  - `(empresa)/layout.tsx` becomes an `async` server component. It resolves the role with `getWorkingCompany()` (cached), builds `items = companyNavItems({ role, inSupport })` and `uncontacted` (a promise, only for administrador or gestor), and renders the `atrium-ui` container with `md:flex-row`, `<SideNav>` and `<main>`.
    - Without an approved company and outside support, it renders the menu with no items (or no menu) and the page shows its message as today.
  - `plataforma/layout.tsx` renders `<SideNav variant="platform" items={PLATFORM_NAV} title="Plataforma">`.

- [ ] **Step 1: Write the failing tests**
  - `SideNav`:
    - lists the items it receives;
    - marks the active one with `aria-current="page"` based on `usePathname` (mock);
    - shows the Consultas number;
    - on mobile, the ☰ button (`aria-label` "Abrir menú"/"Cerrar menú", `aria-expanded`) toggles the list;
    - the list closes when the pathname changes;
    - the platform variant lists the 5 Plataforma sections.
  - `isNavItemActive` covers:
    - `/admin/consultas?x` → consultas;
    - `/admin/proyectos` and `/admin` → proyectos;
    - `/admin/plataforma` exact → resumen;
    - `/admin/plataforma/empresas/123` → empresas.
  - AppShell no longer renders section links (no `/admin/consultas` link in the bar), but it keeps the logo, Plataforma / "← empresa" and the account menu.
- [ ] **Step 2: Run, see them fail**
- [ ] **Step 3: Implement**
  - Look: copy the `aside` block from ProjectAdminShell, structure and classes, without its project content.
  - Section heading: "Empresa" or "Plataforma".
  - `main` keeps the width and padding of each screen today: `max-w-[1240px] mx-auto px-4 py-6 sm:px-8 sm:py-8`, or whatever each page already uses. A page must not end up with double padding: check Tablero, Consultas, Visitas, Mi empresa, Proyectos and Plataforma.
  - Check the screens that use their own full-height layout (Consultas' inbox and Visitas' grid use `calc(100dvh-var(--app-bar-h))`). They now sit to the right of the menu and must not overflow horizontally at 1024 px or 360 px.
- [ ] **Step 4: Run** full `pnpm vitest run`, `pnpm tsc --noEmit`, `pnpm build` (layouts changed)
- [ ] **Step 5:** Report.

---

### Task 3: Tablero with data from the server

**Files:**
- Create: `lib/company/tablero-data.ts` (`server-only`)
- Modify: `app/api/admin/empresa/tablero/route.ts` (it becomes: access → `loadTablero` → JSON)
- Modify: `app/admin/(authenticated)/(empresa)/tablero/page.tsx` → server; move the current UI to `tablero/TableroView.tsx` (client)
- Create: `app/admin/(authenticated)/(empresa)/tablero/loading.tsx`
- Test: `lib/company/tablero-data.test.ts`; the route tests stay green unchanged; `TableroView.test.tsx`

**Interfaces:**
- Produces:
  - `loadTablero(company: MyCompany, opts: { range: '7' | '30' | 'all'; project: string | null; now?: Date }): Promise<TableroData>`.
    - `TableroData` is exactly the JSON the route returns today.
    - It throws `NotFoundError` (or returns `null`) for a `project` that belongs to another company, and the route keeps its 404.
  - `TableroView({ initialData, initialError }: { initialData: TableroData | null; initialError?: string | null })`.

- [ ] **Step 1: Write the failing tests**
  - `loadTablero` returns the same shape as today (reuse the route test's fixtures).
  - Floors and units no longer come one after the other: units are fetched with an inner join to the project (`floors!inner(buildings!inner(project_id))` or whatever the schema allows; see `supabase/schema.sql`), or per project in parallel. The test asserts there is no second wave that waits on the first.
  - `TableroView` with `initialData` does not call `fetch` on mount. It does fetch when the range or project changes.
  - Rerendering it with a different `initialData` does not reset the selected filter.
- [ ] **Step 2: Run, see them fail**
- [ ] **Step 3: Implement**
  - `page.tsx` (server):
    - reads `searchParams` (`range`, `project`) and calls `requireSalesCompany()`;
    - without access, renders the same message the page shows today on a 403;
    - with access, `loadTablero` inside try/catch: on error, `initialError` gets the same text the page shows today on a 500.
  - `loading.tsx`: the blocks of the screen (title, KPI row, two cards) as `bg-gray-100 animate-pulse rounded-xl`, with no text.
- [ ] **Step 4: Run** full vitest, tsc, build
- [ ] **Step 5:** Report.

---

### Task 4: Consultas and Visitas with data from the server

**Files:**
- Create: `lib/company/consultas-data.ts`, `lib/company/visitas-data.ts` (`server-only`), and move the equipo logic to `lib/company/equipo-data.ts`
- Modify:
  - `app/api/admin/empresa/consultas/route.ts`, `app/api/admin/empresa/visitas/route.ts` (GET), `app/api/admin/empresa/visitas/sin-visita/route.ts`, `app/api/admin/empresa/equipo/route.ts`;
  - `consultas/page.tsx` and `visitas/page.tsx` → server + `ConsultasView.tsx` / `VisitasView.tsx` (client).
- Create: `consultas/loading.tsx`, `visitas/loading.tsx`
- Test: `*-data.test.ts` for each one; the route tests stay green; the view tests

**Interfaces:**
- Produces:
  - `loadConsultas(company, params: URLSearchParams | Record<string,string|undefined>)` → the same JSON as today's GET, including `?id=`, `?status=`, `?responsable=`, `?orden=`, the project filter and search. Validation errors throw an error carrying the same message and status 400 the route returns today.
  - `loadVisitas(company, { desde, hasta, project })` → the same JSON as the GET.
  - `loadSinVisita(company)` → the same as today.
  - `loadEquipo(company)` → `{ members }`, the same as today.
  - Views: `ConsultasView({ initialData, initialTeam, initialLead, initialError })` and `VisitasView({ initialData, initialError })`.
    - `initialLead` is the `?consulta=` lead when it is not in the list (discarded or filtered out).
- Server pages:
  - Consultas: `Promise.all([loadConsultas, loadEquipo, initialLead if applicable])`.
  - Visitas: computes the week (`?semana=`) or the list (`?vista=`) the same way the client does, and calls `loadVisitas`.
  - "Consultas sin visita" keeps loading only when you open Agendar (as today), unless the view shows it on first render. If it does, add it to the `Promise.all`.

- [ ] **Step 1: Write the failing tests** (same pattern as Task 3)
  - No `fetch` on mount with `initialData`.
  - A filter change does fetch.
  - A rerender with new `initialData` keeps local state: the selected lead, the dirty guard.
  - Support mode: `loadConsultas` / `loadEquipo` with the supported company return its data.
- [ ] **Step 2: Run, see them fail**
- [ ] **Step 3: Implement**
  - Everything Task 11 of the redesign left in place stays: `router.refresh()` after mutations, the dirty guard, `?consulta=` in the URL.
  - The skeletons follow each screen's structure: on Consultas, the list plus the detail; on Visitas, the week grid.
- [ ] **Step 4: Run** full vitest, tsc, build
- [ ] **Step 5:** Report.

---

### Task 5: Mi empresa, Proyectos and Plataforma with data from the server

**Files:**
- Create data functions next to the existing ones: the logic of `app/api/admin/empresa/route.ts` GET, `app/api/admin/projects/route.ts` GET (the part the Proyectos list uses), and the GETs that Plataforma Resumen and Empresas use (find them from `plataforma/_components/Resumen.tsx`, `EmpresasShell.tsx`, `EmpresasContext.tsx`, `use-platform-actions.ts`).
- Modify: `empresa/page.tsx`, `proyectos/page.tsx`, the `plataforma/page.tsx` and `plataforma/empresas/(layout|page).tsx` pages → server + view
- Create: `loading.tsx` for empresa, proyectos, plataforma and plataforma/empresas
- Test: the data functions, and the views (no `fetch` on mount)

**Interfaces:**
- Same pattern as Task 3. Each data function returns exactly the JSON of its GET today. The server page enforces the same access as the route (`requirePlatformAdmin` for Plataforma, the session's company for Mi empresa and Proyectos) and shows today's message when access is missing.
- Mi empresa:
  - keep `members[].lastSignInAt`;
  - parallelize the `getUserById` calls if they are not already (`Promise.allSettled`).
- Proyectos: it uses `/api/admin/projects`, and that route is also used by the project panel. Extract a function, leave the route as is, and only the Proyectos page uses the function from the server.

- [ ] **Step 1: Write the failing tests** (same pattern)
- [ ] **Step 2: Run, see them fail**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** full vitest, tsc, build
- [ ] **Step 5:** Report.

---

### Closing (controller)

- Measure before and after with `pnpm build && pnpm start -p 3100` and a logged-in session. Time until the data shows on Tablero, Consultas, Visitas, Mi empresa, Proyectos and Plataforma. Report it in a table.
- Look at it in the browser at 360 px and in desktop.
