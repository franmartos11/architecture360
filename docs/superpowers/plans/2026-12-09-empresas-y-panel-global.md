# Empresas, cupo de proyectos y panel global — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que los proyectos pertenezcan a empresas aprobadas desde un panel global, con cupo de proyectos y roles de empresa (administrador, gestor, editor) que valen para todos sus proyectos.

**Architecture:** Tablas `companies`, `company_members`, `company_invitations` y `projects.company_id`. `project_role_rank()` pasa a leer el rol de empresa, así todas las políticas existentes siguen andando; un trigger hace cumplir aprobación y cupo al crear proyectos. El proxy consulta una RPC `my_access_state()` y una función pura decide si deja pasar, manda a `/admin/acceso` o corta. Panel global en `/admin/plataforma` con rutas service-role, solo para los mails de `lib/platform-admin.ts`.

**Tech Stack:** Next.js (app router), React, Supabase (Postgres + RLS), zod (`lib/validate`), Resend (`lib/email.ts`), vitest, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-09-empresas-y-panel-global-design.md`

## Global Constraints

- Admin global: `PLATFORM_ADMIN_EMAILS = ['franmartos11@gmail.com']` en `lib/platform-admin.ts`; comparación en minúsculas.
- Estados de empresa: `'pending' | 'approved' | 'blocked'`. Rechazar = `blocked`.
- Roles de empresa: `'administrador' | 'gestor' | 'editor'` → rango 4 / 2 / 1 en `project_role_rank`. El rango 3 no lo da nadie.
- Una persona, una empresa: `unique (user_id)` en `company_members`.
- El cupo (`max_projects`, int ≥ 0) cuenta todos los proyectos de la empresa (publicados y borradores). Bajarlo no borra nada.
- La empresa nunca queda sin administrador.
- Invitaciones por mail, guardado en minúsculas; una pendiente por (empresa, mail).
- Empresa `pending` o `blocked`: nadie de la empresa tiene rango; siguen sitio, leads y dominio; se apagan bot de WhatsApp y chat del sitio.
- Portfolio: un proyecto aparece en el de quien lo creó (`owner_id`) solo si `projects.company_id` = la empresa actual de esa persona. `show_in_portfolio` lo cambia rango 4.
- Lo que deja de usarse (miembros por proyecto, transferencias) se apaga con `FEATURES.perProjectMembers = false` en `lib/features.ts`; no se borra código ni tablas.
- Errores del trigger de cupo: `raise exception 'EMPRESA_NO_APROBADA'` y `raise exception 'CUPO_AGOTADO'` (errcode `P0001`); las rutas los mapean a 403 con texto en castellano.
- `schema.sql` se re-ejecuta entero: todo bloque nuevo es idempotente y va al final, con cabecera `-- ═══ Empresas y cupo (2026-12-09) ═══` y referencia al spec.
- Repo en pnpm. Trabajar directo en `main`. **No commitear ni pushear hasta que el usuario lo pida**: los pasos "Checkpoint" son correr los tests y seguir.
- El SQL de producción se le pasa al usuario como sentencias sueltas.

## Review Focus

1. **Dos "crear proyecto" a la vez con una sola plaza libre:** solo uno entra. El trigger bloquea la fila de la empresa (`select … for update`). Se prueba en `supabase/tests/empresas-verificacion.sql` (Task 2).
2. **Mail con mayúsculas** (`Juan@Gmail.com` invitado, entra `juan@gmail.com`): la invitación aparece y se acepta. Tests en Task 6 y Task 7.
3. **Bajar de rol o sacar al último administrador:** 409 "La empresa tiene que tener al menos un administrador". Test en Task 1 (`wouldLeaveNoAdmin`) y Task 7 (rutas).
4. **Aceptar una invitación estando ya en otra empresa:** 409 con mensaje claro, sin tocar nada. Test en Task 6.
5. **Cuenta pendiente que le pega directo a `/api/admin/places-search` o `/api/admin/upload`** (cuestan plata o espacio): 403, no pasa. Test en Task 4 (`accessGateDecision`).

---

### Task 1: Reglas puras de empresa y admin global

**Files:**
- Create: `lib/company-roles.ts`, `lib/platform-admin.ts`, `lib/features.ts`
- Test: `lib/company-roles.test.ts`, `lib/platform-admin.test.ts`

**Interfaces:**
- Produces:
  - `type CompanyRole = 'administrador' | 'gestor' | 'editor'`
  - `type CompanyStatus = 'pending' | 'approved' | 'blocked'`
  - `COMPANY_ROLES: readonly CompanyRole[]`, `COMPANY_ROLE_LABELS: Record<CompanyRole, string>`, `isCompanyRole(v: unknown): v is CompanyRole`
  - `companyRoleToProjectRole(role: CompanyRole): ProjectRole` → administrador→`'dueño'`, gestor→`'gestor'`, editor→`'editor'` (usa `lib/project-roles.ts`).
  - `wouldLeaveNoAdmin(members: { user_id: string; role: CompanyRole }[], change: { userId: string; newRole: CompanyRole | null }): boolean` (`null` = sacarlo).
  - `companyLeadRecipientIds(members: { user_id: string; role: CompanyRole }[]): string[]` → administradores y gestores, sin duplicados, administradores primero.
  - `PLATFORM_ADMIN_EMAILS: readonly string[]`, `isPlatformAdminEmail(email: string | null | undefined): boolean`
  - `FEATURES = { perProjectMembers: false } as const` (el apagado de lo social después suma `social` acá).

- [ ] **Step 1: Write the failing tests**
  - `companyRoleToProjectRole('administrador')` → `'dueño'`; `('gestor')` → `'gestor'`; `('editor')` → `'editor'`.
  - `wouldLeaveNoAdmin([{user_id:'a',role:'administrador'},{user_id:'b',role:'editor'}], {userId:'a', newRole:'editor'})` → `true`; con `newRole: null` → `true`; con dos administradores → `false`; cambiar a `b` → `false`.
  - `companyLeadRecipientIds([{user_id:'e',role:'editor'},{user_id:'g',role:'gestor'},{user_id:'a',role:'administrador'}])` → `['a','g']`.
  - `isPlatformAdminEmail('FranMartos11@gmail.com')` → `true`; `(' franmartos11@gmail.com ')` → `true`; `('otro@gmail.com')`, `(null)`, `('')` → `false`.
- [ ] **Step 2:** `pnpm vitest run lib/company-roles.test.ts lib/platform-admin.test.ts` → FAIL (módulos no existen).
- [ ] **Step 3:** Implementar los tres archivos con las firmas de arriba.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 2: SQL — tablas, permisos, cupo

**Files:**
- Modify: `supabase/schema.sql` (bloque nuevo al final)
- Create: `supabase/empresas.test.ts` (chequeos estáticos del schema, mismo estilo que `supabase/politicas-insert.test.ts`)
- Create: `supabase/tests/empresas-verificacion.sql` (pruebas reales para el SQL Editor, mismo estilo que `supabase/tests/roles-verificacion.sql`)

**Interfaces:**
- Produces (SQL):
  - Tablas `companies (id uuid pk, name text not null, status text not null default 'pending' check in (...), max_projects int not null default 0 check (max_projects >= 0), requested_by uuid references auth.users, request_note text, approved_at timestamptz, approved_by uuid references auth.users, created_at, updated_at)`.
  - `company_members (company_id uuid not null references companies on delete cascade, user_id uuid not null unique references auth.users on delete cascade, role text not null check in (...), created_at, primary key (company_id, user_id))`.
  - `company_invitations (id uuid pk, company_id uuid not null references companies on delete cascade, email text not null check (email = lower(email)), role text not null check in (...), invited_by uuid not null references auth.users, status text not null default 'pending' check in ('pending','accepted','revoked'), created_at)` + índice único parcial `(company_id, email) where status = 'pending'` + índice `(email, status)`.
  - `company_migration_conflicts (user_id uuid, project_id uuid, company_id uuid, previous_role text, created_at, primary key (user_id, project_id))`. Sin políticas (solo service role).
  - `projects.company_id uuid references companies(id) on delete restrict` (nullable acá; `not null` lo pone la migración, Task 3) + índice. `fonts.company_id` y `saved_themes.company_id` igual, nullable.
  - `my_company_id() returns uuid`, `my_company_role() returns text`: security definer, stable, solo `authenticated`.
  - `company_is_active(p_company_id uuid) returns boolean` (status = 'approved'), security definer, `anon, authenticated`.
  - `my_access_state() returns jsonb` → `{ "state": "approved"|"pending"|"blocked"|"none", "company_id": uuid|null, "role": text|null }`, security definer, `authenticated`.
  - `project_role_rank(p_project_id)` reescrita: si el proyecto tiene `company_id`, rango según `company_members` de esa empresa **y** `company_is_active`; si `company_id` es null (antes de migrar), el dueño (`owner_id = auth.uid()`) vale 4 y nadie más. No lee `project_members`.
  - Trigger `enforce_company_project_quota` (before insert on projects): si `new.company_id` es null lo completa con `my_company_id()`; bloquea la fila de la empresa con `for update`; `EMPRESA_NO_APROBADA` si no está `approved`; `CUPO_AGOTADO` si `count(*) >= max_projects`.
  - Políticas: `owner insert projects` → `with check (company_id = my_company_id() and my_company_role() = 'administrador' and owner_id = auth.uid())`. `owner delete projects` → `project_role_rank(id) >= 4`. Las `public read …` de projects, buildings, floors, units, aerial_slides, aerial_hotspots, amenities, points_of_interest, content_translations pierden el `or owner_id = auth.uid()` (quedan en `published`; los miembros leen por las políticas por rango que ya existen). `owner read project_domains` → rango ≥ 3. `owner manage fonts` / `owner manage saved_themes` → `(company_id is not null and company_id = my_company_id()) or (company_id is null and owner_id = auth.uid())`. `companies` select: `id = my_company_id()`. `company_members` select: `company_id = my_company_id()`. `company_invitations` select: `(company_id = my_company_id() and my_company_role() = 'administrador') or email = lower(auth.jwt() ->> 'email')`. Ninguna escritura de usuario en las tablas de empresa.
  - `guard_project_owner_fields`: el chequeo de `show_in_portfolio` pasa a `project_role_rank(old.id) < 4` (con `auth.uid()` no nulo).
  - `public_project_chat`: suma `and company_is_active(p.company_id)`.

- [ ] **Step 1: Write the failing tests** en `supabase/empresas.test.ts` (leyendo `schema.sql`, mirando la **última** definición de cada política como hace el test existente):
  - existen `create table if not exists companies`, `company_members`, `company_invitations`, `company_migration_conflicts`.
  - `company_members` tiene `user_id uuid not null unique`.
  - ninguna política final `for insert|update|delete|all` sobre `companies`, `company_members`, `company_invitations`, `company_migration_conflicts`.
  - ninguna política final contiene `owner_id = auth.uid()` salvo `owner manage fonts`, `owner manage saved_themes`, `owner insert projects` y las de `project_ownership_transfers`.
  - la última definición de `project_role_rank` no menciona `project_members` y sí `company_members`.
  - la última definición de `public_project_chat` contiene `company_is_active`.
  - el bloque contiene `for update` dentro de `enforce_company_project_quota` y los textos `EMPRESA_NO_APROBADA` y `CUPO_AGOTADO`.
- [ ] **Step 2:** `pnpm vitest run supabase/` → FAIL.
- [ ] **Step 3:** Escribir el bloque SQL con todo lo de Interfaces. Cada función con `set search_path = public, pg_temp`, `revoke … from public` y los `grant` indicados.
- [ ] **Step 4:** `pnpm vitest run supabase/` → PASS (incluye que `politicas-insert.test.ts` sigue pasando).
- [ ] **Step 5:** Escribir `supabase/tests/empresas-verificacion.sql`: transacción con `rollback` al final que, con `set local role authenticated` y `set local request.jwt.claims`, prueba: (a) admin de empresa aprobada crea proyecto con cupo libre; (b) con cupo lleno → `CUPO_AGOTADO`; (c) empresa `pending` → `EMPRESA_NO_APROBADA`; (d) editor no puede insertar; (e) gestor ve leads, editor no; (f) empresa `blocked` → `project_role_rank` = 0; (g) editor no cambia `show_in_portfolio`, admin sí; (h) persona de otra empresa no lee un borrador; (i) Review Focus 1: dos sesiones con una plaza libre, la segunda espera el lock y falla con `CUPO_AGOTADO` (instrucciones para correrlo en dos pestañas). Cada caso imprime `ok`/`FALLA` con `raise notice`.
- [ ] **Step 6: Checkpoint.**

---

### Task 3: SQL — migración de lo que existe

**Files:**
- Create: `supabase/empresas-migracion.sql`
- Test: `supabase/empresas-migracion.test.ts` (estático)

**Interfaces:**
- Consumes: tablas y funciones de Task 2.
- Produces: el archivo, con dos partes separadas por cabecera:
  1. **Vista previa (solo lectura):** cuántas empresas se crean (owners distintos de proyectos sin `company_id`), cuántos miembros se mueven y la lista de conflictos (persona, proyecto, dueño, rol).
  2. **Migración (idempotente):**
     - por cada `owner_id` de proyectos con `company_id` null y sin `company_members`: crear empresa `approved`, `name = coalesce(nullif(profiles.display_name,''), split_part(auth.users.email,'@',1))`, `max_projects` = cantidad de proyectos, `approved_at = now()`, y la persona como `administrador`.
     - `projects.company_id` = empresa de su `owner_id`.
     - `project_members` aceptados: si la persona no tiene empresa y **todos** sus proyectos aceptados son de una sola empresa, entra con su rol; si no, una fila en `company_migration_conflicts` por proyecto (`on conflict do nothing`).
     - `fonts` y `saved_themes`: `company_id` = empresa de su `owner_id`, si tiene.
     - al final: `alter table projects alter column company_id set not null`.

- [ ] **Step 1: Write the failing test**: el archivo existe; contiene `on conflict do nothing`; cada `insert into companies` está protegido por `not exists`/`where company_id is null`; termina con `alter column company_id set not null`; la parte de vista previa no tiene `insert`, `update` ni `delete`.
- [ ] **Step 2:** `pnpm vitest run supabase/empresas-migracion.test.ts` → FAIL.
- [ ] **Step 3:** Escribir el archivo.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 4: Corte de acceso en el proxy

**Files:**
- Create: `lib/access-gate.ts`
- Test: `lib/access-gate.test.ts`
- Modify: `proxy.ts` (después del chequeo de sesión de `/admin` y `/api/admin`, ~línea 204)
- Modify: `proxy.test.ts` (un caso de integración)

**Interfaces:**
- Consumes: `isPlatformAdminEmail` (Task 1); RPC `my_access_state` (Task 2).
- Produces:
  - `type AccessState = 'approved' | 'pending' | 'blocked' | 'none'`
  - `accessGateDecision(args: { pathname: string; state: AccessState; email: string | null }): { kind: 'pass' } | { kind: 'redirect'; to: '/admin/acceso' } | { kind: 'forbidden' } | { kind: 'not-found' }`
  - Reglas: siempre `pass` para `/admin/login`, `/admin/signup`, `/admin/auth/callback`, `/admin/acceso`, `/api/admin/acceso/**`, `/admin/portfolio`, `/api/admin/profile` y `/api/admin/profile/**`. `/admin/plataforma/**` y `/api/admin/plataforma/**`: `pass` si `isPlatformAdminEmail(email)`, si no `not-found`. Resto de `/admin/**`: `pass` si `approved`, si no `redirect`. Resto de `/api/admin/**`: `pass` si `approved`, si no `forbidden`.
  - En `proxy.ts`: con usuario y ruta de admin, `supabase.rpc('my_access_state')`; si la RPC falla con función inexistente (`PGRST202`/`42883`), `state = 'approved'` y `console.error` (mismo criterio de deploy que `requireProjectAccess`); otro error → `forbidden`/`redirect` (fail-closed). `forbidden` → JSON 403 `{ error: 'Tu empresa todavía no tiene acceso.' }`; `not-found` → 404.

- [ ] **Step 1: Write the failing tests** (`lib/access-gate.test.ts`):
  - `pending` en `/admin/proyectos` → redirect `/admin/acceso`; `none` igual; `blocked` igual.
  - `pending` en `/api/admin/places-search` y `/api/admin/upload` → `forbidden` (Review Focus 5).
  - `pending` en `/admin/portfolio`, `/api/admin/profile/cv`, `/admin/acceso`, `/api/admin/acceso/solicitar` → `pass`.
  - `approved` en `/admin/edificios/x` → `pass`.
  - `/admin/plataforma` con `franmartos11@gmail.com` y estado `none` → `pass`; con otro mail `approved` → `not-found`; `/api/admin/plataforma/empresas` igual.
  - `/admin/portfolios-raros` (prefijo parecido) con `pending` → redirect (no se cuela por prefijo de string).
- [ ] **Step 2:** `pnpm vitest run lib/access-gate.test.ts` → FAIL.
- [ ] **Step 3:** Implementar `accessGateDecision` y conectarlo en `proxy.ts`.
- [ ] **Step 4:** Sumar a `proxy.test.ts`: con `createServerClient` mockeado devolviendo usuario y `rpc` → `{ data: { state: 'pending' } }`, `GET /admin/proyectos` → 307 a `/admin/acceso`. `pnpm vitest run lib/access-gate.test.ts proxy.test.ts` → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 5: Helpers de servidor de empresa

**Files:**
- Create: `lib/company/server.ts`
- Test: `lib/company/server.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2.
- Produces (`import 'server-only'`):
  - `interface MyCompany { id: string; name: string; status: CompanyStatus; maxProjects: number; role: CompanyRole }`
  - `getMyCompany(): Promise<{ user: User; company: MyCompany | null } | null>`: `null` sin sesión; lee con el cliente de sesión (`companies` + `company_members` por RLS).
  - `requireCompanyAdmin(): Promise<{ user: User; company: MyCompany } | null>`: empresa `approved` y rol `administrador`.
  - `requirePlatformAdmin(): Promise<User | null>`: sesión con `isPlatformAdminEmail(user.email)`.
  - `mapQuotaError(error: { message?: string } | null): NextResponse | null` → 403 `{ error: 'Llegaste al límite de proyectos de tu empresa. Escribinos para ampliarlo.' }` para `CUPO_AGOTADO`, 403 `{ error: 'Tu empresa todavía no está aprobada.' }` para `EMPRESA_NO_APROBADA`, `null` para cualquier otro.
  - `emailsOfUsers(userIds: string[]): Promise<Map<string, string>>` con `createAdminClient().auth.admin.getUserById` (para listados que muestran mails).

- [ ] **Step 1: Write the failing tests** con `mockSupabase`: sin sesión → `null`; sin fila en `company_members` → `{ company: null }`; editor en empresa aprobada → `requireCompanyAdmin()` = `null`; administrador en empresa `pending` → `null`; `requirePlatformAdmin` con mail en mayúsculas → user; `mapQuotaError({ message: 'CUPO_AGOTADO' })` → status 403 con el texto exacto; `mapQuotaError({ message: 'otro' })` → `null`.
- [ ] **Step 2:** `pnpm vitest run lib/company/server.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 6: Pantalla de acceso (pedir, esperar, invitación, suspendida)

**Files:**
- Create: `app/api/admin/acceso/route.ts` (GET), `app/api/admin/acceso/solicitar/route.ts` (POST), `app/api/admin/acceso/invitaciones/[id]/aceptar/route.ts` (POST)
- Create: `app/admin/(authenticated)/acceso/page.tsx`
- Test: un `route.test.ts` junto a cada ruta

**Interfaces:**
- Consumes: `getMyCompany`, `PLATFORM_ADMIN_EMAILS`, `sendEmail`, `createAdminClient`.
- Produces:
  - `GET /api/admin/acceso` → `{ state: AccessState; company: { name: string } | null; invitations: { id: string; companyName: string; role: CompanyRole }[] }`. Las invitaciones son las `pending` con `email = lower(user.email)`.
  - `POST /api/admin/acceso/solicitar` body `{ companyName: string (1–120, sanitizeText), note?: string (≤ 1000) }` → 201 `{ companyId }`. Con service role: crea empresa `pending` con `requested_by`, y a la persona como `administrador`. 409 `'Ya pertenecés a una empresa.'` si ya tiene. Manda mail a cada `PLATFORM_ADMIN_EMAILS` (asunto `Nueva empresa pidió acceso: <nombre>`, con link a `/admin/plataforma`) vía `after()`. Rate limit `acceso-solicitar:user:<id>`, 3 por hora.
  - `POST /api/admin/acceso/invitaciones/[id]/aceptar` → 200. Requiere invitación `pending` cuyo `email` = `lower(user.email)` (si no, 404). 409 `'Ya pertenecés a otra empresa. Para sumarte a esta, primero tienen que sacarte de la actual.'` si ya tiene empresa. Inserta en `company_members` y marca la invitación `accepted`.
  - Página: según `state` muestra (a) invitaciones con botón Aceptar; (b) sin empresa: formulario "Pedí acceso para tu empresa" (nombre + nota); (c) `pending`: "Tu empresa está esperando aprobación"; (d) `blocked`: "El acceso de tu empresa está suspendido"; (e) `approved`: redirige a `/admin/proyectos`. Siempre un link a "Mi perfil" (`/admin/portfolio`) y Salir. Estilo del admin actual (mismas clases que `/admin/proyectos`).

- [ ] **Step 1: Write the failing tests:**
  - solicitar: sin sesión 401; nombre vacío 400; ya en empresa 409; ok → 201, inserts a `companies` (status `pending`) y `company_members` (rol `administrador`), y `sendEmail` llamado con `franmartos11@gmail.com`.
  - aceptar: invitación para `juan@gmail.com` con sesión `Juan@Gmail.com` → 200 (Review Focus 2); invitación de otro mail → 404; ya en otra empresa → 409 sin tocar `company_members` (Review Focus 4).
  - GET: devuelve las invitaciones pendientes del mail en minúsculas.
- [ ] **Step 2:** `pnpm vitest run app/api/admin/acceso` → FAIL.
- [ ] **Step 3:** Implementar rutas y página.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 7: "Mi empresa"

**Files:**
- Create: `app/api/admin/empresa/route.ts` (GET, PATCH), `app/api/admin/empresa/invitaciones/route.ts` (POST), `app/api/admin/empresa/invitaciones/[id]/route.ts` (DELETE), `app/api/admin/empresa/miembros/[userId]/route.ts` (PATCH, DELETE)
- Create: `app/admin/(authenticated)/empresa/page.tsx`
- Test: `route.test.ts` junto a cada ruta

**Interfaces:**
- Consumes: `getMyCompany`, `requireCompanyAdmin`, `wouldLeaveNoAdmin`, `isCompanyRole`, `emailsOfUsers`, `sendEmail`.
- Produces:
  - `GET` (cualquier miembro) → `{ company: { id, name, status, maxProjects, projectCount }, role: CompanyRole, members: { userId, email, displayName, handle, avatarImage, role }[], invitations: { id, email, role, createdAt }[] }` (`invitations` vacío si no es administrador).
  - `PATCH` `{ name }` (admin) → 200.
  - `POST invitaciones` `{ email, role }` (admin) → 201. Mail en minúsculas y validado. 409 si ya hay una pendiente para ese mail o si ese mail ya es miembro de esta empresa. Manda mail al invitado: `Te invitaron a <empresa> en Atrium` con link a `/admin/acceso`.
  - `DELETE invitaciones/[id]` (admin) → marca `revoked`.
  - `PATCH miembros/[userId]` `{ role }` y `DELETE miembros/[userId]` (admin) → 409 `'La empresa tiene que tener al menos un administrador.'` si `wouldLeaveNoAdmin`.
  - Escrituras con `createAdminClient()`, siempre filtrando por `company.id` del que pide.
  - Página: nombre (editable si admin), "N de M proyectos", lista de miembros con rol (select y Sacar si admin), invitar por mail + rol, invitaciones pendientes con Revocar.

- [ ] **Step 1: Write the failing tests:** editor → 403 en POST/PATCH/DELETE; invitar `Ana@Mail.com` guarda `ana@mail.com`; invitación duplicada → 409; bajar al único admin → 409 (Review Focus 3); sacar al único admin → 409; con dos admins → 200; PATCH miembro de otra empresa → 404.
- [ ] **Step 2:** `pnpm vitest run app/api/admin/empresa` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 8: Proyectos por empresa ("Mis proyectos", crear, duplicar)

**Files:**
- Modify: `app/api/admin/projects/route.ts` (GET ~34–60, POST ~177–235), `app/api/admin/projects/[id]/duplicate/route.ts` (~37–40)
- Modify: `app/admin/(authenticated)/proyectos/page.tsx` (sacar `PendingInvitations` y "Salir del proyecto" detrás de `FEATURES.perProjectMembers`; mostrar cupo; ocultar "Nuevo proyecto" si no es administrador)
- Modify: `app/admin/(authenticated)/(project)/settings/page.tsx` (`TeamMembersCard` y `TransferOwnershipCard` detrás de `FEATURES.perProjectMembers`)
- Test: `app/api/admin/projects/route.test.ts`, `app/api/admin/projects/[id]/duplicate/route.test.ts`

**Interfaces:**
- Consumes: `getMyCompany`, `companyRoleToProjectRole`, `mapQuotaError`, `FEATURES`.
- Produces:
  - `GET /api/admin/projects` → misma forma de hoy, más `company: { name, maxProjects, projectCount, role } | null`. `PROJECT_COLUMNS` suma `owner_id` (lo usa Task 10 para listar "los que creé"). Los proyectos son los de `company_id = company.id`, cada uno con `role = companyRoleToProjectRole(company.role)`. Ya no consulta `project_members`.
  - `POST`: inserta con `company_id: company.id` y `owner_id: user.id`; si la empresa no existe o el rol no es administrador → 403; error del insert pasa primero por `mapQuotaError`.
  - `duplicate`: igual, `company_id` de la empresa y `mapQuotaError`.

- [ ] **Step 1: Write the failing tests:** GET lista solo proyectos de la empresa con rol `'dueño'` para un admin y `'editor'` para un editor; GET sin empresa → `{ projects: [], company: null }`; POST de editor → 403; POST con error `CUPO_AGOTADO` → 403 con el texto de `mapQuotaError`; POST ok manda `company_id` en el insert; duplicate con `CUPO_AGOTADO` → 403. Ajustar los tests existentes que encolaban `project_members`.
- [ ] **Step 2:** `pnpm vitest run app/api/admin/projects` → FAIL.
- [ ] **Step 3:** Implementar rutas y cambios de pantalla.
- [ ] **Step 4:** `pnpm vitest run app/api/admin/projects lib/supabase/require-project-access.test.ts` → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 9: Avisos de leads, bot y chat según la empresa

**Files:**
- Modify: `app/api/leads/route.ts` (~70–140), `lib/whatsapp-bot/repo.ts` (`emailAlEquipo`, ~955–1000; función nueva), `scripts/whatsapp-bot.ts` (~371), `app/api/chat/[slug]/route.ts` (`chatDelProyecto`, ~47–56)
- Test: `app/api/leads/route.test.ts`, `lib/whatsapp-bot/repo.test.ts`, `app/api/chat/[slug]/route.test.ts`

**Interfaces:**
- Consumes: `companyLeadRecipientIds` (Task 1); RPC `company_is_active` (Task 2).
- Produces:
  - Leads y `emailAlEquipo`: leen `projects.company_id` y luego `company_members` de esa empresa; destinatarios = `companyLeadRecipientIds(members)`. Si el proyecto no tiene `company_id` (base sin migrar), caen al comportamiento de hoy (`leadRecipientIds(owner_id, project_members)`).
  - `repo.botsDeEmpresasActivas(sb: SupabaseClient, bots: WaBot[]): Promise<WaBot[]>`: deja solo los bots cuyo proyecto es de una empresa `approved` (o sin `company_id`). Si la consulta falla, devuelve los mismos bots y loguea (no apaga bots por un error de red).
  - `scripts/whatsapp-bot.ts`: después de `tomarBots`, `tomados = await repo.botsDeEmpresasActivas(sb, tomados)`.
  - `chatDelProyecto`: devuelve `null` (404) si el proyecto tiene `company_id` y la empresa no está `approved`.

- [ ] **Step 1: Write the failing tests:** lead nuevo en proyecto de empresa con admin, gestor y editor → mails a admin y gestor, no al editor; proyecto sin `company_id` → mismo resultado que hoy; `botsDeEmpresasActivas` filtra un bot de empresa `blocked` y mantiene uno de empresa `approved`; con error de consulta devuelve todos; chat de proyecto de empresa `blocked` → 404.
- [ ] **Step 2:** `pnpm vitest run app/api/leads lib/whatsapp-bot/repo.test.ts app/api/chat` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 10: Portfolio, fuentes y temas por empresa

**Files:**
- Modify: `data/profile-repository.ts` (`getPortfolioByHandle` ~60 y ~105), `app/api/admin/profile/cv/route.tsx` (~170), `app/api/admin/profile/route.ts` (~79), `app/admin/(authenticated)/portfolio/page.tsx` (lista de proyectos y toggle)
- Modify: `app/api/admin/fonts/route.ts`, `app/api/admin/fonts/[id]/route.ts`, `app/api/admin/saved-themes/route.ts`, `app/api/admin/saved-themes/[id]/route.ts`
- Test: los `*.test.ts` existentes de esas rutas y de `data/profile-repository`

**Interfaces:**
- Consumes: `getMyCompany`; `company_members`.
- Produces:
  - `currentCompanyIdOf(sb: SupabaseClient, userId: string): Promise<string | null>` en `data/profile-repository.ts`.
  - Portfolio público, CV y proyecto destacado: proyectos con `owner_id = persona`, `show_in_portfolio = true` **y** `company_id = currentCompanyIdOf(persona)`; sin empresa → ninguno.
  - `/admin/portfolio`: lista los proyectos que la persona creó en su empresa actual; el toggle "mostrar en portfolio" se habilita solo si su rol de empresa es `administrador` (si no, texto "Lo decide un administrador de tu empresa").
  - Fuentes y temas: listar por `company_id` de la empresa (o `owner_id` si no tiene empresa); crear con `company_id` y `owner_id`.

- [ ] **Step 1: Write the failing tests:** portfolio de alguien cuyo proyecto es de una empresa a la que ya no pertenece → no aparece; con empresa actual → aparece; persona sin empresa → lista vacía; fuentes de una empresa: el GET filtra por `company_id`; POST guarda `company_id`.
- [ ] **Step 2:** `pnpm vitest run data app/api/admin/fonts app/api/admin/saved-themes app/api/admin/profile` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 11: Panel global

**Files:**
- Create: `app/api/admin/plataforma/empresas/route.ts` (GET), `app/api/admin/plataforma/empresas/[id]/route.ts` (PATCH), `app/api/admin/plataforma/personas/route.ts` (GET), `app/api/admin/plataforma/conflictos/route.ts` (GET)
- Create: `app/admin/(authenticated)/plataforma/page.tsx`
- Test: `route.test.ts` junto a cada ruta

**Interfaces:**
- Consumes: `requirePlatformAdmin`, `createAdminClient`, `sendEmail`, `emailsOfUsers`.
- Produces:
  - Todas: `requirePlatformAdmin()` o 404 (no 403: no se anuncia que existe).
  - `GET empresas` → `{ companies: { id, name, status, maxProjects, projectCount, memberCount, requestedBy: { email, displayName } | null, requestNote, createdAt, approvedAt }[] }`, `pending` primero y después por `createdAt` desc.
  - `PATCH empresas/[id]` body discriminado por `action`: `{ action: 'approve', maxProjects: number }` (entero ≥ 0; setea `approved`, `approved_at`, `approved_by`; manda mail a `requested_by`: `Tu empresa ya tiene acceso a Atrium` con link a `/admin/proyectos`), `{ action: 'block' }`, `{ action: 'unblock' }` (vuelve a `approved`), `{ action: 'setQuota', maxProjects }`, `{ action: 'rename', name }`. 400 con acción o valor inválido.
  - `GET personas` → todas las cuentas de `auth.admin.listUsers` (paginando) con `{ id, email, displayName, createdAt, lastSignInAt, company: { id, name, role } | null }`.
  - `GET conflictos` → filas de `company_migration_conflicts` con mail, nombre del proyecto y de la empresa.
  - Página: pestañas Empresas (filtro Pendientes / Todas; por fila: Aprobar con input de cupo sugerido 1, Bloquear/Desbloquear, editar cupo y nombre, ver miembros), Personas (tabla con buscador por mail) y Conflictos (si hay).

- [ ] **Step 1: Write the failing tests:** sin sesión o con otro mail → 404 en las cuatro rutas; `approve` con `maxProjects: -1` o `1.5` → 400; `approve` ok → update con `status: 'approved'` y `sendEmail` al mail de `requested_by`; `block` → `status: 'blocked'`; acción desconocida → 400; GET empresas ordena pendientes primero.
- [ ] **Step 2:** `pnpm vitest run app/api/admin/plataforma` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Checkpoint.**

---

### Task 12: Barra y links

**Files:**
- Modify: `app/admin/(authenticated)/layout.tsx`, `components/app/AppShell.tsx`, `app/(social)/layout.tsx`

**Interfaces:**
- Consumes: `getMyCompany`, `isPlatformAdminEmail`.
- Produces: `AppShellProps` suma `companyName: string | null` e `isPlatformAdmin: boolean`. El menú de cuenta suma "Mi empresa" (`/admin/empresa`, si `companyName`) y "Plataforma" (`/admin/plataforma`, si `isPlatformAdmin`). `app/(social)/layout.tsx` pasa `companyName={null} isPlatformAdmin={false}` (lo social se apaga después).

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** `pnpm lint && pnpm vitest run && pnpm build` → todo verde.
- [ ] **Step 3: Checkpoint.**

---

### Task 13: Puesta en producción (con el usuario)

- [ ] **Step 1:** Pasarle al usuario la **vista previa** de `supabase/empresas-migracion.sql` envuelta en `begin; <bloque SQL "Empresas y cupo" de Task 2+3>; <consulta 1a, 1b o 1c>; rollback;` (una ejecución por consulta). La ve ANTES de aplicar nada: el rollback deja la base como estaba. Revisar juntos cuántas empresas y conflictos salen.
- [ ] **Step 2:** Con su OK, pasarle el bloque de schema y la parte 2 de la migración para correr **de corrido**, en una misma ejecución y sin pausa (entre uno y otro los miembros por proyecto no tienen acceso y nadie crea proyectos).
- [ ] **Step 3:** Verificación: correr `supabase/tests/empresas-verificacion.sql`: todos `ok`.
- [ ] **Step 4:** Recién después del SQL, y cuando el usuario lo pida: commit y push (deploy en Vercel). El orden es SQL antes del deploy. Avisarle que el puente del bot de WhatsApp hay que actualizarlo y reiniciarlo en su servidor para que tome el filtro de Task 9.
- [ ] **Step 5:** Prueba manual en prod: entrar con una cuenta nueva → pantalla de pedir acceso; aprobarla desde `/admin/plataforma` con cupo 1; crear un proyecto; intentar un segundo → mensaje de cupo.
