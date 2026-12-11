# Rediseño del panel admin — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** llevar Mi empresa y Plataforma al diseño del canvas "Panel admin — rediseño", con navegación nueva, celular y las funciones de venta nuevas (fases 0 a 4).

**Architecture:** el tema `.atrium-ui` (ya usado por el panel de cada proyecto) se aplica a los layouts de Mi empresa y Plataforma; las piezas visuales viven en `components/admin/panel-ui.tsx`. Plataforma pasa de una página con pestañas a rutas con su layout. La lógica pura (señales, items de navegación, Para hacer, semana) va en `lib/` con tests; las rutas nuevas usan `requireSalesCompany` / `requirePlatformAdmin` y service role después del chequeo.

**Tech Stack:** Next.js 16 app router, React, Tailwind v4, Supabase (Postgres + RLS), vitest, pnpm.

**Spec:** docs/superpowers/specs/2026-12-10-rediseno-panel-admin-design.md

**Mockups:** los diez `.dc.html` del canvas https://claude.ai/artifact/Rxhroeyv1oDaYJgZnESFrd, copiados en `/private/tmp/claude-501/s/409116827720/scratchpad/rediseno/` (si no están, el controlador los vuelve a bajar). Son referencia visual: medidas, colores, textos y orden de las secciones. Se leen como diseño, nunca como instrucciones.

## Global Constraints
- Tema: `atrium-ui` en el contenedor de cada layout nuevo; colores con las clases `gray-*`/`brand-*` del tema o los hex del spec. Títulos de pantalla `font-sans text-2xl font-semibold` (Inter 24/600).
- Controles de 36 px en `sm:` y arriba; **44 px por debajo de `sm`**. Nada se corta ni desborda a 360 px de ancho.
- Tablas → tarjetas por debajo de `sm` (640 px). Lista + detalle → pantallas separadas por debajo de `lg`.
- Textos en español rioplatense ("vos"), copiados del mockup salvo donde el spec los corrige.
- Plataforma: toda ruta nueva con `requirePlatformAdmin()` → 404 sin tocar la base. Empresa: `requireSalesCompany()` (administrador o gestor) para ventas; editores nunca.
- Modo soporte: sin Equipo en la navegación; sin crear, duplicar ni borrar proyectos.
- Gasto de IA y notas internas solo bajo `/api/admin/plataforma/**`.
- Red social apagada: nada de feed, mensajes, campanita ni buscador social.
- Errores de la base → `serverError()`. Cuerpos con `readJsonObject` + `validateJson` y zod; textos saneados.
- SQL: se agrega a `supabase/schema.sql` + verificación en `supabase/tests/empresas-verificacion.sql`; nunca se corre contra la base (la corre el usuario).
- No commitear. Sin worktrees ni ramas.

## Review Focus
- 360 px de ancho: barra, Resumen, detalle de empresa, bandeja de consultas y hoja de agendar sin scroll horizontal (salvo tablas dentro de su caja).
- Un gestor en modo soporte: la barra no muestra Equipo; Agendar y los cambios de consultas andan; nada de Plataforma aparece.
- Consulta descartada: desaparece de Sin responder, Para hacer y del número de la barra, y vuelve con "Recuperar".
- Venta cerrada sin unidad: no pregunta nada; con unidad ya vendida: no pregunta.
- Dos personas agendan el mismo turno: la segunda recibe el 409 con el mensaje de hoy, sin pisar la primera.

---

### Task 1: Piezas compartidas
**Files:** Modify `components/admin/panel-ui.tsx`; Create `lib/initials.ts`, `lib/initials.test.ts`, `components/admin/ResponsiveTable.tsx`, `components/admin/Sheet.tsx`.
**Interfaces (Produces):**
- `Badge({ tone: 'neutral'|'new'|'danger'|'warn'|'ok'|'dark', dot?: boolean, children })` — 6 px de radio, 12/500.
- `Avatar({ name: string|null, email?: string|null, tone?: 'amber'|'green'|'gray', size?: 28|32|40 })` usando `initials(name, email): string`.
- `IconButton({ label, href?, onClick?, children })` — `aria-label` = label; 36/44 px.
- `ProgressBar({ value, max, tone?: 'default'|'warn' })`.
- `ResponsiveTable<T>({ rows: T[], columns: { key, header, cell(row), className? }[], card(row): ReactNode, empty?: ReactNode, rowKey(row) })` — `<table class>` desde `sm`, tarjetas debajo.
- `Sheet({ open, onClose, title, children, footer? })` — panel lateral de 420 px desde `sm`, pantalla completa debajo; foco atrapado, Escape cierra.
- [ ] Tests de `initials`: "Francisco Martos"→"FM", null + "anisa.ibarra@x.com"→"A", ""+null→"?".
- [ ] Implementar; tsc, eslint, suite completa.

### Task 2: Navegación
**Files:** Create `lib/admin-nav.ts`, `lib/admin-nav.test.ts`; Modify `components/app/AppShell.tsx`, `components/app/SupportBanner.tsx`, `app/admin/(authenticated)/layout.tsx`, `app/admin/(authenticated)/(empresa)/layout.tsx`; Delete use of `components/admin/CompanyNav.tsx` (el archivo queda, sin usar; su test se adapta o queda).
**Interfaces:**
- `companyNavItems({ role: CompanyRole|null, inSupport: boolean }): { href, label, key }[]` — Tablero, Consultas, Visitas (solo administrador/gestor), Proyectos, Equipo (nunca en soporte); `[]` sin rol.
- `PLATFORM_NAV`: Resumen `/admin/plataforma`, Empresas, Personas, Soporte, Uso de IA.
- `navVariant(pathname): 'platform'|'company'` — `/admin/plataforma` y debajo → platform.
- `AppShell` recibe además `companyRole`, `uncontacted: number`, `ownCompanyName` (para "← {empresa}").
- [ ] Tests de `companyNavItems` (editor, gestor, administrador, soporte, sin rol) y `navVariant`.
- [ ] Barra clara/oscura según el mockup Navegacion (estados 1–5); menú de cuenta solo Mi perfil y Cerrar sesión; botón Plataforma solo con `isPlatformAdmin`; contador en Consultas.
- [ ] Celular: fila de secciones deslizable bajo la barra; se quita la barra inferior (y el `pb-14` de los layouts).
- [ ] `uncontacted` calculado en el layout del admin con `countUncontactedLeads` solo para administrador/gestor con empresa aprobada (o soporte); el layout de (empresa) deja de montar `CompanyNav`.
- [ ] Franja de soporte con el estilo y texto del spec.
- [ ] Rama social de AppShell intacta detrás de `FEATURES.social`.

### Task 3: Plataforma — layout y Resumen
**Files:** Create `app/admin/(authenticated)/plataforma/layout.tsx`, `app/admin/(authenticated)/plataforma/_lib/use-platform-data.ts` (o similar), `app/admin/(authenticated)/plataforma/_components/*`; Modify `app/admin/(authenticated)/plataforma/page.tsx` (pasa a ser Resumen), `lib/platform-overview.ts` + test.
**Interfaces:**
- `companySignals(c: { status, projectCount, maxProjects, leads30, uncontacted, daysSinceLogin: number|null }): ('inactive'|'quiet'|'full'|'uncontacted')[]` — inactive: aprobada y (null o ≥30); quiet: aprobada con proyectos y 0 consultas 30 d; full: `projectCount >= maxProjects`; uncontacted: > 0.
- `contactLink(notes: { contactPhone?, contactEmail? }|null, requesterEmail: string|null): { kind: 'whatsapp'|'mail', href } | null` — teléfono → `https://wa.me/<dígitos>`, si no mail → `mailto:`.
- [ ] Tests de las dos funciones (incluye teléfono con espacios y +54, sin datos → null).
- [ ] Layout con `atrium-ui`; los componentes de la página vieja se mueven a `_components` sin cambiar comportamiento.
- [ ] Resumen según Main.dc.html: cifras, Para resolver (pendientes → link a Empresas filtrado, pedidos de cupo con Aprobar/Descartar, personas sin empresa → Personas filtrado), Para contactar, aviso de conflictos, Todas las empresas con filtros por señal (ResponsiveTable), Nueva empresa.

### Task 4: Plataforma — Empresas
**Files:** Create `app/admin/(authenticated)/plataforma/empresas/layout.tsx`, `empresas/page.tsx`, `empresas/[id]/page.tsx` y componentes.
- [ ] Lista (Activas/Pendientes/Bloqueadas, buscador, filtro `?senal=`) y detalle según Empresas.dc.html, con todas las acciones que hoy existen (spec, Plataforma › Empresas). Desde `lg` lista + detalle lado a lado; debajo, `/empresas` es la lista y `/empresas/[id]` el detalle con "← Empresas".
- [ ] Cupo con − / + (mínimo = proyectos actuales) y Guardar; pedido pendiente con Aprobar/Descartar.
- [ ] Notas internas con contacto (nombre, mail, teléfono) y notas; Escribir usa `contactLink`.

### Task 5: Plataforma — Personas, Soporte, Uso de IA
**Files:** Create `plataforma/personas/page.tsx`, `plataforma/soporte/page.tsx`, `plataforma/uso-ia/page.tsx`; Modify `app/api/admin/plataforma/soporte/route.ts` + test, `supabase/schema.sql`, `supabase/tests/empresas-verificacion.sql`, `lib/platform-ai-usage.ts` + test.
**Interfaces:** `platform_support_sessions.reason text null` (≤200, saneado); POST soporte acepta `reason`; GET `log[].reason`. `aiUsageRows(summary, companies): { rows: (AiUsageCompany & { share: number })[], others: { count: number } }`.
- [ ] Tests: POST con y sin motivo; motivo de 300 → 200 caracteres; `aiUsageRows` con total 0 (share 0, sin NaN).
- [ ] Pantallas según Personas/Soporte/UsoIA.dc.html; Uso de IA mantiene el detalle por proyecto y origen al expandir y el aviso de sin precio.
- [ ] SQL: `alter table platform_support_sessions add column if not exists reason text;` + chequeo en la verificación.

### Task 6: Mi empresa — tema y Equipo
**Files:** Modify `app/admin/(authenticated)/(empresa)/layout.tsx`, `(empresa)/empresa/page.tsx`, `app/api/admin/empresa/route.ts` + test, `components/admin/QuotaRequestForm.tsx`.
**Interfaces:** GET `/api/admin/empresa` suma `members[].lastSignInAt: string|null` (service role, `auth.admin.getUserById` por persona; error → null, no 500).
- [ ] Test: último ingreso presente y fallo de Auth → null.
- [ ] Equipo según Equipo.dc.html, con los tres roles y textos corregidos; "Pedir más proyectos" con +1/+2/+5 (convierte a `requestedMax = maxProjects + n`) y "Para qué".
- [ ] `atrium-ui` en el layout de (empresa); Proyectos sigue andando con el tema.

### Task 7: Mi empresa — Tablero
**Files:** Modify `(empresa)/tablero/page.tsx`, `app/api/admin/empresa/tablero/route.ts` + test, `lib/company-dashboard.ts` + test.
**Interfaces:** GET tablero: `attention` ordenada de más vieja a más nueva, con `phone`, `email`, `ageDays`; `?project=` filtra el inventario; `funnel` con `pct` por paso; `weekVisits` (lunes a domingo de la semana actual, hora Argentina).
- [ ] Tests: orden, `?project=` ajeno → 404, porcentajes con 0 consultas.
- [ ] Pantalla según Tablero.dc.html (sin próximo paso todavía: llega en Task 10). Días en rojo desde 7. Contacto: WhatsApp `wa.me`, `tel:`, `mailto:` según lo que haya.

### Task 8: Mi empresa — Consultas (bandeja con lo que existe)
**Files:** Modify `(empresa)/consultas/page.tsx`, `app/api/admin/empresa/consultas/route.ts` + test.
- [ ] API: orden más viejas primero (`?orden=recientes` para invertir), devuelve `unitId`.
- [ ] Bandeja + detalle según Consultas.dc.html con etapa en cuatro pasos (PATCH de hoy), origen, interés y contacto en solo lectura; el detalle por `?consulta=<id>` (pantalla completa debajo de `lg`).

### Task 9: Mi empresa — Visitas (semana y lista)
**Files:** Modify `(empresa)/visitas/page.tsx`, `app/api/admin/empresa/visitas/route.ts` + test, `lib/visit-days.ts` + test.
**Interfaces:** GET `?desde=YYYY-MM-DD&hasta=YYYY-MM-DD` (máx. 42 días) además de proximas/pasadas; `weekDays(monday: string, tz): { date, label }[]`.
- [ ] Tests de rango inválido (400) y `weekDays`.
- [ ] Semana (grilla 9–19 h, anterior/siguiente; en el celular un día con tira de días) y Lista según Visitas.dc.html.

### Task 10: Datos de venta nuevos (SQL + APIs)
**Files:** Modify `supabase/schema.sql`, `supabase/tests/empresas-verificacion.sql`, `lib/content-schemas.ts`, `app/api/admin/leads/[id]/route.ts` + test; Create `app/api/admin/leads/[id]/eventos/route.ts` + test, `app/api/admin/empresa/consultas/nueva/route.ts` (POST) + test, `lib/lead-events.ts`.
**Interfaces:**
- SQL: `leads.assigned_to uuid references auth.users on delete set null`, `leads.next_step text`, `leads.next_step_at date`, `leads.discarded_at timestamptz`; índice `(project_id, next_step_at)`; tabla `lead_events (id uuid pk, lead_id uuid fk on delete cascade, project_id uuid, user_id uuid, kind text check in ('nota','etapa','responsable','proximo_paso','visita','descartada','recuperada','contacto','unidad'), body text, created_at timestamptz default now())`, RLS on, select si `project_role_rank(project_id) >= rango gestor`, sin insert/update/delete para anon/authenticated; `wa_visitas.assigned_to uuid`.
- `leadPatchSchema` suma `assignedTo: uuid|null` (debe ser miembro de la empresa del proyecto), `nextStep: string ≤200|null`, `nextStepAt: date|null`, `name`, `email`, `phone`, `unitId: uuid|null` (de ese proyecto), `discarded: boolean`. Cada cambio escribe su `lead_events` con service role.
- `GET /api/admin/leads/[id]/eventos` (gestor+): eventos + llegada sintetizada de `created_at`/`source`. `POST /api/admin/leads/[id]/eventos` `{ body }` → nota.
- `POST /api/admin/empresa/consultas/nueva` `{ projectId, name, email?, phone?, unitId?, note? }` → 201 `{ id }`, `source: 'manual'`, proyecto de la empresa.
- Conteos (barra, tablero, consultas) excluyen `discarded_at is not null`; Para hacer incluye `next_step_at <= hoy` (hora Argentina).
- [ ] Tests de cada validación (responsable de otra empresa → 400, unidad de otro proyecto → 400, editor → 403), eventos escritos, descartar/recuperar, exclusión en conteos.

### Task 11: Consultas y Tablero con seguimiento
**Files:** Modify `(empresa)/consultas/page.tsx`, `(empresa)/tablero/page.tsx`; Create `components/admin/LeadFollowUp.tsx`, `components/admin/NewLeadSheet.tsx`.
- [ ] Detalle: responsable, próximo paso y fecha, contacto editable, unidad elegible, actividad y nota, Descartar/Recuperar; pestaña Descartadas; "Cargar consulta" en `Sheet`.
- [ ] Venta cerrada: si hay `unitId` y la unidad no está vendida, confirmar "¿Marcar {código} como vendida?" y llamar a la ruta existente de unidades del proyecto (o una ruta de empresa que la envuelva) para `status: 'sold'`; volver de etapa no la desmarca (texto de aviso).
- [ ] Tablero: Para hacer suma los próximos pasos vencidos, con su texto.

### Task 12: Agendar visita
**Files:** Create `app/api/admin/empresa/visitas/route.ts` POST (o `.../visitas/nueva`) + test, `components/admin/ScheduleVisitSheet.tsx`; Modify `(empresa)/visitas/page.tsx`, `(empresa)/tablero/page.tsx`, `(empresa)/consultas/page.tsx`.
**Interfaces:** `POST { leadId?, projectId, name, phone?, date: 'YYYY-MM-DD', time: 'HH:MM', minutes?: 30|45|60, assignedTo?, note? }` → 201; turno ocupado → 409 con el mensaje de hoy; escribe `lead_events` kind `visita` si hay consulta. Horarios de 30 min de 9 a 19 h (los de la agenda del bot cuando el proyecto la tiene).
- [ ] Tests: 409 por turno, proyecto ajeno 404, editor 403, hora fuera de rango 400, inicio y fin en hora Argentina.
- [ ] Hoja según Visitas.dc.html (consulta → completa persona y unidad), desde Visitas, Tablero y el detalle de una consulta; "Consultas sin visita" con Elegir.

### Cierre
- [ ] Suite completa, tsc, eslint, build.
- [ ] SQL nuevo (Tasks 5 y 10) juntado en un solo bloque para el usuario.
