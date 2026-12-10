# Panel de empresa y panel de plataforma — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Completar el panel del dueño de empresa (Consultas, Visitas, pedir cupo, menú de empresa) y el panel de plataforma (gasto de IA, notas internas, pasar proyectos, última actividad).

**Architecture:** Pantallas cliente nuevas bajo `app/admin/(authenticated)/`, cada una con su ruta GET que lee con service role acotado a la empresa de trabajo (`getWorkingCompany()`); las ediciones reusan las rutas por id que ya existen. Lo puro (agrupar, sumar) va en `lib/` con tests. Dos tablas nuevas, solo service role.

**Tech Stack:** Next.js 16 app router, Supabase (Postgres + RLS + PostgREST), vitest con `mockSupabase`, Tailwind, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md`

## Global Constraints

- Trabajar directo en `main` de `my-app`. **No commitear** (el usuario commitea cuando lo pide). No tocar ni revertir cambios ajenos que haya en el árbol (p. ej. `components/aerial/`, `components/amenities/`, `components/location/`, `components/unit/`, `components/units/`, `docs/ux/`).
- `supabase/schema.sql` es la única fuente de verdad; bloques idempotentes (`create … if not exists`, `drop policy if exists`). No se corre SQL contra la base: dev y prod comparten Supabase.
- Rutas del lado empresa: empresa de trabajo con `getWorkingCompany()` (`lib/company/server.ts`); en modo soporte vale la empresa de la sesión.
- Lecturas de varios proyectos: service role (`createAdminClient()`) **siempre** filtrado por los ids de proyecto de la empresa de trabajo. Listas grandes con `fetchAll` (`lib/supabase/fetch-all.ts`).
- Rutas de plataforma: `requirePlatformAdmin()`; sin admin global → 404 sin tocar la base.
- Errores de la base → `serverError()` (`lib/api-errors.ts`). Cuerpos JSON con `readJsonObject` + `validateJson` (`lib/api-validate.ts`) y zod. Textos libres con `sanitizeText` (`lib/sanitize.ts`); HTML de mails con `escapeHtml`.
- Mails con `sendEmail({ to, subject, html })` (`lib/email.ts`) dentro de `after()` de `next/server`, con `.catch` que loguea; link al sitio con `siteUrl()` (`lib/site-url.ts`).
- Etapas de consulta: `LEAD_STAGES` y `LEAD_STAGE_LABELS` de `lib/company-dashboard.ts`.
- Textos de interfaz en castellano rioplatense, voseo. Estilo visual como `app/admin/(authenticated)/tablero/page.tsx` y `app/admin/(authenticated)/plataforma/page.tsx` (fondo `#F5F3EE`, tarjetas `rounded-[14px] border border-gray-200 bg-white`, botones de 44 px de alto mínimo).
- Tests: `pnpm vitest run <archivo>`; antes de dar una tarea por hecha, `npx tsc --noEmit -p .` y `npx eslint <archivos tocados>` sin errores.

## Review Focus

1. **Datos de otra empresa** en Consultas, Visitas o el badge: cada GET filtra por los proyectos de la empresa de trabajo, y un `?project=` de otra empresa da 404. Lo cubren los tests de las tareas 2 y 3.
2. **Gente de una empresa leyendo notas internas o pedidos de cupo** por PostgREST: tablas sin políticas y con `revoke`. Lo cubre la verificación SQL de la tarea 1.
3. **Doble click en Aprobar un pedido de cupo** manda dos mails o baja el cupo: update condicional y `max(cupo, N)`. Lo cubre el test de la tarea 5.
4. **Búsqueda con caracteres especiales** (`%`, `_`, `,`, paréntesis) rompe el filtro `.or()` de PostgREST. Lo cubre el test de `escapeForOrIlike` en la tarea 2.
5. **Visitas a la medianoche**: agrupar por día en hora de Argentina, no en la del servidor (UTC). Lo cubre el test de `groupVisitsByDay` en la tarea 3.

---

### Task 1: Tablas de pedidos de cupo y notas internas

**Files:**
- Modify: `supabase/schema.sql` (bloque nuevo inmediatamente después del bloque "Modo soporte del admin global (2026-12-10)" y la función `project_role_rank` que le sigue; buscar `grant execute on function project_role_rank(uuid) to authenticated;` — la última aparición — y agregar después)
- Modify: `supabase/tests/empresas-verificacion.sql` (parte 1, antes de `-- ─── Resultado`)

**Interfaces:**
- Produces: tablas `company_quota_requests(id uuid pk, company_id uuid not null → companies on delete cascade, requested_by uuid → auth.users on delete set null, requested_max int not null check (requested_max >= 1), note text check (note is null or char_length(note) <= 1000), status text not null default 'pending' check (status in ('pending','approved','dismissed')), created_at timestamptz not null default now(), resolved_at timestamptz)` con índice único parcial `idx_company_quota_requests_one_pending on (company_id) where status = 'pending'`; y `company_admin_notes(company_id uuid pk → companies on delete cascade, contact_name text ≤120, contact_email text ≤200, contact_phone text ≤50, notes text ≤4000, updated_at timestamptz not null default now())`. Ambas: `enable row level security`, sin políticas, `revoke all on <tabla> from anon, authenticated;`.

- [ ] **Step 1:** Agregar el bloque SQL con un encabezado de comentario como los vecinos (`-- ─── Pedidos de cupo y notas internas (2026-12-10) ───`), citando el spec. Largos de texto como `check (x is null or char_length(x) <= N)`.
- [ ] **Step 2:** En la verificación, sección `(n) Pedidos de cupo y notas internas`: como postgres insertar un pedido pendiente y una nota para `t.company_a`; como `t.admin_a` (rol authenticated, mismo patrón que la sección `(s)`): `select count(*)` de cada tabla y un `insert` en cada una, cada uno dentro de `begin … exception when insufficient_privilege then …`; esperar 0 filas vistas y los dos inserts rechazados. Como postgres, un segundo pedido pendiente para la misma empresa debe dar `unique_violation`. Avisos `ok    (n) …` / `FALLA (n) …` y sumar a `t.fallas` como los demás.
- [ ] **Step 3:** Releer el bloque: idempotente al correrlo dos veces (`if not exists`, `drop index if exists` si hiciera falta).
- [ ] **Step 4:** No commitear.

### Task 2: Consultas de la empresa

**Files:**
- Modify: `lib/company/server.ts`, `lib/company/server.test.ts`
- Create: `lib/postgrest-search.ts`, `lib/postgrest-search.test.ts`
- Create: `lib/open-project.ts`
- Create: `app/api/admin/empresa/consultas/route.ts`, `app/api/admin/empresa/consultas/route.test.ts`
- Create: `app/admin/(authenticated)/consultas/page.tsx`
- Modify: `app/api/admin/empresa/tablero/route.ts` (usar `requireSalesCompany`), `app/admin/(authenticated)/tablero/page.tsx` (usar `openProject` de `lib/open-project.ts`)

**Interfaces:**
- Produces:
  - `requireSalesCompany(): Promise<{ working: { user: User; company: MyCompany; support: SupportSession | null } } | { response: NextResponse }>` en `lib/company/server.ts`: 401 `{ error: 'No autorizado' }` sin sesión; 403 `{ error: 'Esto es para administradores y gestores de la empresa.' }` si no hay empresa, o no es administrador/gestor, o la empresa no está aprobada y no hay soporte. Mismo criterio que hoy tiene el Tablero.
  - `companyProjects(companyId: string): Promise<{ id: string; name: string; slug: string; published: boolean }[]>` en `lib/company/server.ts` (service role, ordenados por nombre; tira el error de la base).
  - `escapeForOrIlike(q: string): string` en `lib/postgrest-search.ts`: escapa `\`, `%`, `_` para ILIKE y saca `,` `(` `)` `"` (que rompen `.or()`); recorta a 100 caracteres y espacios de los bordes.
  - `openProject(projectId: string, href: string): Promise<void>` en `lib/open-project.ts` (cliente): `POST /api/admin/active-project` y `window.location.assign(href)`; si falla, tira `Error`.
  - `GET /api/admin/empresa/consultas?project=&status=&q=` → `{ leads: CompanyLead[]; counts: Record<'all' | LeadStage, number>; truncated: boolean; projects: { id; name }[] }` con `CompanyLead = { id, projectId, projectName, name, email, phone, unitName, source, status, createdAt }`.

- [ ] **Step 1: Tests de `escapeForOrIlike`**: `'50%_off'` → `'50\\%\\_off'`; `'a,b(c)"d'` → `'abcd'`; `'  juan  '` → `'juan'`; un texto de 150 caracteres → 100.
- [ ] **Step 2:** Correrlos (fallan), implementar, correrlos (pasan).
- [ ] **Step 3: Tests de `requireSalesCompany`** en `lib/company/server.test.ts` (mockeando como los tests de `getWorkingCompany` que ya están ahí): sin sesión → `response.status` 401; editor → 403; administrador de empresa `blocked` sin soporte → 403; gestor aprobado → `working`; soporte en empresa `blocked` → `working`.
- [ ] **Step 4:** Implementar `requireSalesCompany` y `companyProjects`; pasar el Tablero a `requireSalesCompany` (sus tests de 401/403 tienen que seguir pasando; ajustar el mock a `requireSalesCompany` si hace falta).
- [ ] **Step 5: Tests de la ruta** `route.test.ts` (mockear `@/lib/company/server` con `requireSalesCompany` y `companyProjects`, y `createAdminClient`):
  - `requireSalesCompany` devuelve `response` → esa respuesta, sin tocar la base;
  - `?project=` que no es de la empresa → 404;
  - empresa sin proyectos → `{ leads: [], counts` todo en 0`, truncated: false }` sin consultar `leads`;
  - feliz: filtra `leads` con `.in('project_id', [ids de la empresa])`, `.order('created_at', { ascending: false })`, `.limit(301)`; con 301 filas devuelve 300 y `truncated: true`; mapea `projectName`;
  - `?status=nuevo` agrega `.eq('status', 'nuevo')`; `?status=otra` → 400;
  - `?q=ana` arma `.or('name.ilike.%ana%,email.ilike.%ana%,phone.ilike.%ana%')`;
  - `counts`: un head count por etapa más el total (con los filtros de proyecto y búsqueda, sin el de etapa);
  - error de la base → 500.
- [ ] **Step 6:** Implementar la ruta. Pedir 301 filas para saber si se cortó.
- [ ] **Step 7: Página** `/admin/consultas` (cliente): pestañas por etapa con su número (`Todas` + `LEAD_STAGE_LABELS`), selector de proyecto, buscador (con espera de 300 ms antes de pedir), tabla en pantallas anchas y tarjetas en celular. Columnas: fecha (`es-AR`), nombre, contacto (`tel:` / `mailto:`), proyecto, unidad, origen, etapa como `<select>` que hace `PATCH /api/admin/leads/<id>` con `{ status }` y actualiza la fila (toast de error si falla, con `useToast` de `components/ui/ToastProvider`). Un `status` fuera de `LEAD_STAGES` se muestra como opción extra con su texto. Botón "Abrir" → `openProject(projectId, '/admin/leads?tab=tablero&lead=<id>')`. Aviso de "Mostrando las 300 más nuevas…" si `truncated`. 401 → `/admin/login`; 403 → mensaje "Esto es para administradores y gestores de la empresa."
- [ ] **Step 8:** `pnpm vitest run lib/postgrest-search.test.ts lib/company app/api/admin/empresa`, tsc y eslint. No commitear.

### Task 3: Visitas de la empresa

**Files:**
- Create: `lib/visit-days.ts`, `lib/visit-days.test.ts`
- Create: `app/api/admin/empresa/visitas/route.ts`, `app/api/admin/empresa/visitas/route.test.ts`
- Create: `app/admin/(authenticated)/visitas/page.tsx`

**Interfaces:**
- Consumes: `requireSalesCompany`, `companyProjects`, `openProject` (Task 2).
- Produces:
  - `groupVisitsByDay<T extends { start: string }>(visits: T[], now: Date, timeZone?: string): { key: string; label: string; visits: T[] }[]` en `lib/visit-days.ts`. `timeZone` por defecto `'America/Argentina/Buenos_Aires'`. `key` = `YYYY-MM-DD` en esa zona; `label` = `Hoy`, `Mañana`, `Ayer` o la fecha larga en `es-AR` (`jueves 12 de diciembre`). Respeta el orden de entrada.
  - `GET /api/admin/empresa/visitas?when=proximas|pasadas&project=` → `{ visits: CompanyVisit[]; projects: { id; name }[] }` con `CompanyVisit = { id, projectId, projectName, name, phone, start, end, status, notes }`.

- [ ] **Step 1: Tests de `groupVisitsByDay`** (con `now` fijo `2026-12-10T15:00:00Z`):
  - una visita `2026-12-11T02:30:00Z` (23:30 del 10 en Argentina) cae en `Hoy`, no en `Mañana`;
  - `2026-12-11T13:00:00Z` → `Mañana`; `2026-12-09T13:00:00Z` → `Ayer`;
  - `2026-12-12T13:00:00Z` → `viernes 12 de diciembre`;
  - dos visitas del mismo día quedan en un grupo, en el orden recibido.
- [ ] **Step 2:** Implementar con `Intl.DateTimeFormat` y `timeZone`; correr los tests.
- [ ] **Step 3: Tests de la ruta**:
  - `response` de `requireSalesCompany` → se devuelve;
  - `?project=` ajeno → 404; `?when=otra` → 400;
  - `proximas`: `wa_visitas` con `.in('project_id', ids)`, `.gte('fin', ahora)`, `.neq('estado', 'cancelada')`, orden `inicio` ascendente, `.limit(200)`;
  - `pasadas`: `.lt('fin', ahora)`, `.gte('inicio', hace 60 días)`, orden descendente, `.limit(200)`;
  - empresa sin proyectos → `visits: []` sin consultar;
  - error → 500.
- [ ] **Step 4:** Implementar la ruta.
- [ ] **Step 5: Página** `/admin/visitas`: pestañas Próximas / Pasadas, selector de proyecto, grupos por día (`groupVisitsByDay(visits, new Date())`), cada visita con hora (`es-AR`, 24 h), nombre, teléfono (`tel:`), proyecto, notas si hay, y estado como `<select>` (`agendada`, `confirmada`, `cancelada`, `realizada`, `no_vino`, con etiquetas Agendada / Confirmada / Cancelada / Realizada / No vino) que hace `PATCH /api/admin/whatsapp-bot/visitas/<id>` `{ estado }`. "Abrir" → `openProject(projectId, '/admin/leads?tab=visitas')`. Vacío: "No hay visitas próximas." / "No hubo visitas en los últimos 60 días."
- [ ] **Step 6:** Tests, tsc, eslint. No commitear.

### Task 4: Menú de empresa

**Files:**
- Move (con `git mv`, sin cambiar URLs): `app/admin/(authenticated)/{tablero,consultas,visitas,proyectos,empresa}` → `app/admin/(authenticated)/(empresa)/…`
- Create: `app/admin/(authenticated)/(empresa)/layout.tsx`
- Create: `components/admin/CompanyNav.tsx`
- Modify: `lib/company/server.ts`, `lib/company/server.test.ts`
- Modify: `components/app/AppShell.tsx` ("Mi empresa" → "Equipo"), `app/admin/(authenticated)/(empresa)/empresa/page.tsx` (título "Equipo")

**Interfaces:**
- Consumes: `getWorkingCompany`, `companyProjects` (Task 2).
- Produces:
  - `countUncontactedLeads(companyId: string): Promise<number>` en `lib/company/server.ts`: service role; ids con `companyProjects`; head count de `leads` con `.in('project_id', ids).eq('status', 'nuevo')`; sin proyectos → 0 sin consultar leads; cualquier error → `console.error` y 0.
  - `CompanyNav({ role, uncontacted }: { role: CompanyRole; uncontacted: number })` (cliente, usa `usePathname`): ítems Tablero `/admin/tablero`, Consultas `/admin/consultas` (badge con `uncontacted` si > 0), Visitas `/admin/visitas`, Proyectos `/admin/proyectos`, Equipo `/admin/empresa`. Editor: solo Proyectos y Equipo. Ítem activo marcado (`aria-current="page"`). Scroll horizontal en celular.

- [ ] **Step 1:** Antes de mover: `grep -rn "admin/(authenticated)/\(tablero\|consultas\|visitas\|proyectos\|empresa\)" --include=*.ts --include=*.tsx .` (sin `node_modules`, sin `.next`) para encontrar imports por ruta de archivo que haya que ajustar. Mover con `git mv`.
- [ ] **Step 2: Tests de `countUncontactedLeads`**: sin proyectos → 0 y una sola consulta; con proyectos → el `count` del head count, con `.eq('status', 'nuevo')`; error → 0.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Layout `(empresa)/layout.tsx` (servidor): `getWorkingCompany()`; si no hay empresa, o no está aprobada y no hay soporte, renderiza solo `children` (las páginas ya manejan esos casos). Si no, `CompanyNav` con el rol y, para administrador o gestor, `countUncontactedLeads(company.id)` (editor: 0 sin consultar).
- [ ] **Step 5:** `CompanyNav`, con el estilo de pestañas de Plataforma (botones 44 px, activo `bg-brand-700 text-white`). No va dentro de un proyecto: el grupo `(project)` no está bajo `(empresa)`.
- [ ] **Step 6:** "Mi empresa" → "Equipo" en el menú de cuenta de `AppShell` y en el título de la página de empresa.
- [ ] **Step 7:** `pnpm vitest run` completo (los tests movidos tienen que seguir pasando), tsc, eslint. No commitear.

### Task 5: Pedir más cupo

**Files:**
- Create: `app/api/admin/empresa/cupo/route.ts`, `app/api/admin/empresa/cupo/route.test.ts`
- Create: `app/api/admin/plataforma/pedidos-cupo/[id]/route.ts`, `app/api/admin/plataforma/pedidos-cupo/[id]/route.test.ts`
- Create: `components/admin/QuotaRequestForm.tsx`
- Modify: `app/admin/(authenticated)/(empresa)/proyectos/page.tsx` (aside de cupo agotado), `app/admin/(authenticated)/(empresa)/empresa/page.tsx`
- Modify: `app/api/admin/plataforma/empresas/route.ts` y su test, `app/admin/(authenticated)/plataforma/page.tsx`

**Interfaces:**
- Consumes: tabla `company_quota_requests` (Task 1); `getWorkingCompany`.
- Produces:
  - `GET /api/admin/empresa/cupo` → `{ request: { id, requestedMax, note, createdAt } | null }` (administrador de su empresa; en soporte → `{ request: null }` sin consultar).
  - `POST /api/admin/empresa/cupo` `{ requestedMax: number; note?: string }` → 201 `{ id }`.
  - `PATCH /api/admin/plataforma/pedidos-cupo/[id]` `{ action: 'approve' | 'dismiss' }` → 200 `{ status, maxProjects? }`.
  - En `GET /api/admin/plataforma/empresas`: cada empresa trae `quotaRequest: { id, requestedMax, note, createdAt } | null`; `summary.quotaRequests: { companyId, companyName, requestedMax }[]`.

- [ ] **Step 1: Tests de `/api/admin/empresa/cupo`**:
  - POST sin sesión → 401; gestor → 403; en soporte → 403 con "modo soporte" en el error; empresa no aprobada → 403;
  - `requestedMax` no entero, menor que 1 o `≤ maxProjects` actual → 400; nota de más de 1000 → se corta con `sanitizeText(note, 1000)`;
  - pendiente existente (insert con `code: '23505'`) → 409 "Ya pediste más proyectos; te avisamos cuando lo veamos.";
  - feliz → inserta `{ company_id, requested_by, requested_max, note }`, 201, y agenda el mail (mockear `next/server` `after` para correr el callback y `sendEmail`; el mail va a cada `PLATFORM_ADMIN_EMAILS` con el nombre de la empresa, el pedido y el link `/admin/plataforma`);
  - GET → el pendiente de su empresa (`.eq('company_id').eq('status', 'pending')`).
- [ ] **Step 2:** Implementar.
- [ ] **Step 3: Tests de `PATCH /api/admin/plataforma/pedidos-cupo/[id]`**:
  - sin admin global → 404; `action` inválida → 400;
  - `dismiss` → `update({ status: 'dismissed', resolved_at })` con `.eq('id').eq('status', 'pending')` y `.select('id')`; 0 filas → 409 "Ese pedido ya se resolvió.";
  - `approve` → mismo update condicional con `approved`; luego lee la empresa y pone `max_projects = Math.max(actual, requested_max)`; 200 con `maxProjects`; mail a quien pidió (con `emailsOfUsers`) "Ya podés crear hasta N proyectos";
  - doble aprobación (el update condicional no cambia filas) → 409 y no toca `companies` ni manda mail.
- [ ] **Step 4:** Implementar.
- [ ] **Step 5:** En `GET /api/admin/plataforma/empresas`, una consulta más a `company_quota_requests` (pendientes) y los campos nuevos. Actualizar el test (la cantidad de `.from()` y los campos).
- [ ] **Step 6: UI empresa:** `QuotaRequestForm({ maxProjects }: { maxProjects: number })` (cliente): carga `GET /api/admin/empresa/cupo`; con pendiente muestra "Pediste N proyectos el <fecha>. Te avisamos cuando lo veamos."; si no, botón "Pedir más proyectos" que abre número (mínimo y sugerido `maxProjects + 1`) y nota, y manda el POST. Va en el aside de cupo agotado de Proyectos (debajo del mensaje de límite) y en la página Equipo para administradores (con el cupo actual "3 de 5 proyectos"). No se muestra en modo soporte (el aside de soporte ya reemplaza al de cupo).
- [ ] **Step 7: UI plataforma:** en el resumen, bloque "Pedidos de cupo" (como "En el límite", con link a la tarjeta); en la tarjeta, "Pide N proyectos · «nota» · <fecha>" con **Aprobar** y **Descartar** (con el helper `send` de la página).
- [ ] **Step 8:** Tests, tsc, eslint. No commitear.

### Task 6: Gasto de IA por empresa

**Files:**
- Create: `lib/platform-ai-usage.ts`, `lib/platform-ai-usage.test.ts`
- Create: `app/api/admin/plataforma/uso-ia/route.ts`, `app/api/admin/plataforma/uso-ia/route.test.ts`
- Modify: `app/admin/(authenticated)/plataforma/page.tsx`

**Interfaces:**
- Consumes: `costoEstimadoUsd` de `lib/whatsapp-bot/ia/uso.ts`.
- Produces:
  - `monthRange(month: string): { start: string; end: string } | null` (ISO, hora Argentina UTC−3: `YYYY-MM-01T00:00:00-03:00` al primero del mes siguiente; `null` si `month` no es `YYYY-MM` válido) y `currentMonth(now: Date): string` (en hora Argentina).
  - `summarizeAiUsage(input: { rows: AiUsageRow[]; projects: { id; name; companyId }[]; companies: { id; name }[] }): { totalUsd: number; responses: number; unpriced: number; companies: { id; name; usd: number; responses: number; byOrigin: Record<string, number>; projects: { id; name; usd: number; responses: number }[] }[] }` con `AiUsageRow = { project_id: string; origen: string; modelo: string | null; input_tokens: number; output_tokens: number; cache_read_tokens: number; cache_write_tokens: number }`. Empresas ordenadas por `usd` descendente; solo las que tienen respuestas. Filas de proyectos sin empresa se ignoran. `unpriced` = filas cuyo modelo no tiene precio (cuentan como respuesta, costo 0).
  - `GET /api/admin/plataforma/uso-ia?month=YYYY-MM` → `{ month, ...summarizeAiUsage }`.

- [ ] **Step 1: Tests de lo puro**: `monthRange('2026-12')` → `{ start: '2026-12-01T03:00:00.000Z', end: '2027-01-01T03:00:00.000Z' }`; `monthRange('2026-13')` y `monthRange('x')` → null; `currentMonth(new Date('2026-12-01T02:00:00Z'))` → `'2026-11'`; `summarizeAiUsage` con dos empresas, un modelo con precio (`claude-haiku-5-5`) y uno sin precio: costos con `costoEstimadoUsd`, `unpriced` 1, orden por costo, desglose por origen y por proyecto, fila de proyecto desconocido ignorada.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3: Tests de la ruta**: sin admin global → 404; `month` inválido → 400; feliz: `wa_uso_ia` con `.gte('created_at', start).lt('created_at', end)` vía `fetchAll`, más `projects` (id, name, company_id) y `companies` (id, name); error → 500.
- [ ] **Step 4:** Implementar.
- [ ] **Step 5: UI:** pestaña "Uso de IA" en Plataforma con selector de los últimos 6 meses (`currentMonth` hacia atrás), total del mes (`USD` con 2 decimales, `es-AR`), cantidad de respuestas, aviso si `unpriced > 0` ("N respuestas con un modelo sin precio cargado: no suman costo"), tabla por empresa (costo, respuestas) que se despliega por proyecto y por origen (Respuesta, Seguimiento, Web, Simulador). En el resumen de arriba, una tarjeta más "IA este mes" con el total, que carga `GET /api/admin/plataforma/uso-ia` del mes actual (si falla, la tarjeta no aparece).
- [ ] **Step 6:** Tests, tsc, eslint. No commitear.

### Task 7: Notas internas por empresa

**Files:**
- Create: `app/api/admin/plataforma/empresas/[id]/notas/route.ts`, `app/api/admin/plataforma/empresas/[id]/notas/route.test.ts`
- Modify: `app/api/admin/plataforma/empresas/route.ts` y su test, `app/admin/(authenticated)/plataforma/page.tsx`

**Interfaces:**
- Consumes: tabla `company_admin_notes` (Task 1).
- Produces:
  - `PUT /api/admin/plataforma/empresas/[id]/notas` `{ contactName, contactEmail, contactPhone, notes }` (strings, pueden ser vacíos) → 200 `{ adminNotes }`.
  - En `GET /api/admin/plataforma/empresas`: cada empresa trae `adminNotes: { contactName, contactEmail, contactPhone, notes, updatedAt } | null`.

- [ ] **Step 1: Tests**: sin admin global → 404; empresa inexistente → 404; mail mal formado (no vacío) → 400; textos con `sanitizeText` y largos 120/200/50/4000; feliz → `upsert({ company_id, contact_name, contact_email, contact_phone, notes, updated_at }, { onConflict: 'company_id' })`, vacíos guardados como `null`; error → 500.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** En el GET de empresas, una consulta más a `company_admin_notes` y el campo `adminNotes`; actualizar su test.
- [ ] **Step 4: UI:** en cada tarjeta, sección "Notas internas" (abierta si tiene algo, plegada con "Agregar notas" si está vacía): nombre, mail y teléfono de contacto, y notas (textarea); botón Guardar (deshabilitado si no cambió nada). Aclaración chica: "Solo las ves vos."
- [ ] **Step 5:** Tests, tsc, eslint. No commitear.

### Task 8: Pasar un proyecto a otra empresa

**Files:**
- Create: `app/api/admin/plataforma/proyectos/[id]/mover/route.ts`, `app/api/admin/plataforma/proyectos/[id]/mover/route.test.ts`
- Modify: `app/admin/(authenticated)/plataforma/page.tsx`

**Interfaces:**
- Produces: `POST /api/admin/plataforma/proyectos/[id]/mover` `{ companyId: uuid }` → 200 `{ companyId, companyName, projectCount, maxProjects }` (los números de la empresa de destino después de pasar).

- [ ] **Step 1: Tests**: sin admin global → 404; `companyId` no uuid → 400; proyecto inexistente → 404; empresa inexistente → 404; empresa bloqueada → 409 "No se puede pasar un proyecto a una empresa bloqueada."; ya es de esa empresa → 409; feliz → `update({ company_id })` con `.eq('id', projectId)`, cuenta los proyectos de la empresa de destino, agenda `revalidateProjectById(projectId)` en `after()` (mockearlo), devuelve los números; error del update → 500.
- [ ] **Step 2:** Implementar con service role (el guardia de `company_id` deja cambiarlo cuando `auth.uid()` es nulo).
- [ ] **Step 3: UI:** en la lista de proyectos de cada tarjeta, botón "Pasar a otra empresa" que despliega un selector (empresas no bloqueadas, menos la actual, ordenadas por nombre) y un botón Pasar. Antes de mandar, `confirm()` con: "¿Pasar <proyecto> a <empresa>? Se van con el proyecto el sitio, el dominio, las consultas, las visitas y el bot. La gente de <empresa actual> deja de verlo." más, si la de destino queda por encima del cupo, "<empresa> va a quedar con N proyectos y su cupo es M." y, siempre, "Si el tema usa una fuente subida por la empresa, la vista previa vuelve a la fuente estándar." Al terminar, toast y recarga.
- [ ] **Step 4:** Tests, tsc, eslint. No commitear.

### Task 9: Última actividad de cada empresa

**Files:**
- Modify: `lib/platform-overview.ts`, `lib/platform-overview.test.ts`
- Modify: `app/admin/(authenticated)/plataforma/page.tsx`

**Interfaces:**
- Produces:
  - `lastSignInByCompany(people: { company: { id: string } | null; lastSignInAt: string | null }[]): Record<string, string | null>` (el más reciente por empresa; `null` si nadie entró nunca).
  - `daysSince(iso: string | null, now: Date): number | null` (días enteros, hacia abajo).

- [ ] **Step 1: Tests**: dos personas de una empresa → la fecha más nueva; una empresa con alguien que nunca entró y otro que sí → la del que entró; personas sin empresa → ignoradas; `daysSince(null)` → null; `daysSince` de hace 36 horas → 1.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3: UI:** en cada tarjeta, junto a proyectos y personas: "Último ingreso: hoy / ayer / hace N días / nunca". En el resumen, bloque "Sin ingresos en 30 días" (empresas aprobadas con `daysSince ≥ 30` o nunca), con link a la tarjeta, junto a "En el límite" y "Sin consultas".
- [ ] **Step 4:** `pnpm vitest run` completo, tsc, eslint. No commitear.
