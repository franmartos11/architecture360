# Botón de consulta: formulario o WhatsApp directo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada proyecto elija en Configuración si los botones "Consultar" del sitio abren el formulario o WhatsApp directo con el mensaje precargado, al número del bot o a uno cargado a mano.

**Architecture:** Tres columnas nuevas en `projects`. El repositorio las resuelve a `project.contacto = { modo, whatsapp }` (número efectivo o caída a formulario). Un contexto nuevo lo lleva al sitio, y `useContactModal().open()` decide en el mismo clic: abre `wa.me` o el modal. El texto del mensaje sale del modal a una función pura compartida.

**Tech Stack:** Next.js (app router), React, Supabase, zod, vitest + Testing Library, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-02-boton-consulta-whatsapp-design.md`

## Global Constraints

- Columnas: `contacto_modo text not null default 'formulario'` (`'formulario' | 'whatsapp'`), `contacto_whatsapp_origen text not null default 'bot'` (`'bot' | 'manual'`), `contacto_whatsapp_manual text null` (solo dígitos, con código de país).
- Número manual válido: solo dígitos, entre 8 y 15 dígitos.
- Si `modo === 'whatsapp'` y no hay número efectivo → se entrega `modo: 'formulario'`.
- El número manual **no** reemplaza al del bot en el brief (`HomeContactForm`) ni en la ficha PDF: `ProjectWhatsappProvider` / `project.whatsappNumber` siguen siendo solo el bot.
- `window.open` siempre dentro del handler del clic, nunca en un `useEffect`.
- Clic directo a WhatsApp registra `track('whatsapp', { unitId })`, igual que hoy.
- Cambiar el ajuste: rol administrador o más (`hasRole(role, 'administrador')`).
- Los botones explícitos "Email" y "Teléfono" (`open('email')`, `open('phone')`) siguen abriendo el formulario aunque el modo sea WhatsApp. Lo decidió el que escribe el plan: un botón que dice Email no puede abrir WhatsApp.
- El repo usa pnpm. Trabajar directo en `main`. **No commitear ni pushear hasta que el usuario lo pida**: los pasos "Commit" de cada tarea quedan como checkpoint (correr los tests y seguir).
- El SQL de prod se pasa al usuario como sentencias sueltas, una por línea.

## Review Focus

1. **Vista previa del borrador:** ahí el número del bot no se carga (`onlyPublished` es false). Con origen `bot`, los botones tienen que caer al formulario, no quedar muertos. Con origen `manual`, WhatsApp funciona igual. Test en Task 2 (`resolverContacto` con `botDigits = ''`).
2. **Número manual con formato humano** (`+54 9 351 455-6677`): se guarda `5493514556677`. Si tiene letras o menos de 8 dígitos → 400 en el PATCH y error en la tarjeta. Tests en Task 1 y Task 2.
3. **Botón "Email" o "Teléfono" en modo WhatsApp:** abre el formulario. Test en Task 3.
4. **Mensaje de una unidad** (CompareView, FloorPlanViewer, UnitViewer): el texto directo incluye la unidad y el piso, igual que el que precargaba el modal. Test en Task 1 (`mensajeConsulta` con unidad) y Task 3 (`open` con `{ unit }`).
5. **Proyecto en inglés (`/en`):** el mensaje directo sale en inglés porque usa el mismo `t`. Test en Task 1 con `crearT('en')`.

---

### Task 1: Funciones puras de contacto

**Files:**
- Create: `lib/contacto.ts`
- Test: `lib/contacto.test.ts`
- Modify: `components/ui/LeadCaptureModal.tsx:72-86` (usar `mensajeConsulta`, sin cambio de comportamiento)

**Interfaces:**
- Produces:
  - `type ContactoModo = 'formulario' | 'whatsapp'`
  - `type ContactoOrigen = 'bot' | 'manual'`
  - `interface ProjectContacto { modo: ContactoModo; whatsapp: string | null }`
  - `normalizarWhatsapp(input: string | null | undefined): string | null`: quita todo lo que no sea dígito; devuelve `null` si quedan menos de 8 o más de 15, o si el input tenía letras.
  - `resolverContacto(row: { contacto_modo?: string | null; contacto_whatsapp_origen?: string | null; contacto_whatsapp_manual?: string | null }, botDigits: string): ProjectContacto`
  - `mensajeConsulta(args: { unit: Unit | null; initialMessage?: string; typeConfig: ProjectTypeConfig; t: T }): string`: la lógica que hoy es `defaultMessage` en el modal, movida tal cual.
  - `urlWhatsapp(numero: string, texto: string): string` → `https://wa.me/<dígitos>?text=<encodeURIComponent(texto)>`

- [ ] **Step 1: Write the failing tests** en `lib/contacto.test.ts`:
  - `normalizarWhatsapp('+54 9 351 455-6677')` → `'5493514556677'`; `('1234567')` → `null`; `('1234567890123456')` → `null`; `('54911abc5566')` → `null`; `('')` / `(null)` → `null`.
  - `resolverContacto({}, '')` → `{ modo: 'formulario', whatsapp: null }`.
  - `resolverContacto({ contacto_modo: 'whatsapp', contacto_whatsapp_origen: 'bot' }, '5493510000000')` → `{ modo: 'whatsapp', whatsapp: '5493510000000' }`.
  - `resolverContacto({ contacto_modo: 'whatsapp', contacto_whatsapp_origen: 'bot' }, '')` → `{ modo: 'formulario', whatsapp: null }` (Review Focus 1).
  - `resolverContacto({ contacto_modo: 'whatsapp', contacto_whatsapp_origen: 'manual', contacto_whatsapp_manual: '5491122334455' }, '')` → `{ modo: 'whatsapp', whatsapp: '5491122334455' }`.
  - `resolverContacto({ contacto_modo: 'formulario', contacto_whatsapp_origen: 'manual', contacto_whatsapp_manual: '5491122334455' }, '549351')` → `{ modo: 'formulario', whatsapp: '5491122334455' }` (el botón de WhatsApp del modal usa el manual).
  - `resolverContacto({ contacto_modo: 'raro' }, '549...')` → modo `'formulario'`.
  - `mensajeConsulta({ unit: null, typeConfig, t: crearT('es') })` === `crearT('es')('sitio.lead.msgProyecto')`; con `initialMessage: 'x'` → `'x'`; con una unidad de edificio (`name: '3B'`, `floor: 3`, `modelName: 'Tipo A'`) el texto contiene `'3B'`, `'Tipo A'` y el piso; con `crearT('en')` el texto es distinto al de `'es'` (Review Focus 4 y 5).
  - `urlWhatsapp('+54 9 11', 'hola qué tal')` → `'https://wa.me/54911?text=hola%20qu%C3%A9%20tal'`.
- [ ] **Step 2: Run** `pnpm vitest run lib/contacto.test.ts`. Expected: FAIL (el módulo no existe).
- [ ] **Step 3: Implement** `lib/contacto.ts` con las firmas de arriba. En `LeadCaptureModal`, reemplazar el cálculo de `defaultMessage` por `mensajeConsulta({ unit, initialMessage, typeConfig, t })` y `handleWhatsApp` por `urlWhatsapp`.
- [ ] **Step 4: Run** `pnpm vitest run lib/contacto.test.ts components/ui/LeadCaptureModal.test.tsx components/ui/whatsapp-sin-bot.test.ts`. Expected: PASS.
- [ ] **Step 5: Checkpoint** (no commitear).

### Task 2: Base de datos, tipos, repositorio y PATCH

**Files:**
- Modify: `supabase/schema.sql` (al final: los 3 `alter table projects add column if not exists …` de Global Constraints, más dos `check`: `contacto_modo in ('formulario','whatsapp')` y `contacto_whatsapp_origen in ('bot','manual')`, con `drop constraint if exists` antes, como `projects_locales_check`)
- Modify: `types/database.ts` (`ProjectRow`: `contacto_modo: string; contacto_whatsapp_origen: string; contacto_whatsapp_manual: string | null`)
- Modify: `types/index.ts:~625` (`Project.contacto?: ProjectContacto`)
- Modify: `data/project-repository.ts:~524` (`mapped.contacto = resolverContacto(project, whatsappDigits)`)
- Modify: `app/api/admin/project/route.ts` (schema + handler)
- Test: `app/api/admin/project/route.test.ts`

**Interfaces:**
- Consumes: `resolverContacto`, `normalizarWhatsapp`, `ProjectContacto` (Task 1).
- Produces: `project.contacto` en el `Project` público. PATCH acepta `contactoModo?: 'formulario' | 'whatsapp'`, `contactoWhatsappOrigen?: 'bot' | 'manual'`, `contactoWhatsappManual?: string | null`. El GET de admin ya devuelve la fila con `select('*')`, así que trae las columnas `contacto_*`.

- [ ] **Step 1: Write the failing tests** en `route.test.ts`, siguiendo los mocks que ya usa el archivo:
  - un administrador manda `{ contactoModo: 'whatsapp', contactoWhatsappOrigen: 'manual', contactoWhatsappManual: '+54 9 351 455-6677' }` → 200, y el update lleva `contacto_whatsapp_manual: '5493514556677'`;
  - `contactoWhatsappManual: 'abc'` → 400;
  - `contactoWhatsappManual: null` o `''` → update con `null`;
  - rol `editor` mandando cualquiera de los tres campos → 403;
  - `contactoModo: 'otro'` → 400 (zod).
- [ ] **Step 2: Run** `pnpm vitest run app/api/admin/project/route.test.ts`. Expected: FAIL en los casos nuevos.
- [ ] **Step 3: Implement.** Campos en `projectPatchSchema`. Chequeo de rol en el bloque de permisos por campo, junto a `published` / `slug`, con el mensaje `'Solo un administrador o el dueño puede cambiar el botón de consulta'`. Mapear a las columnas: el manual pasa por `normalizarWhatsapp`; si no es vacío y da `null` → 400 con `'El número de WhatsApp tiene que tener entre 8 y 15 dígitos, con código de país.'`. En el repositorio, setear `mapped.contacto` siempre, aunque no haya bot.
- [ ] **Step 4: Run** `pnpm vitest run app/api/admin/project data lib/contacto.test.ts` y `pnpm tsc --noEmit`. Expected: PASS, sin errores de tipos.
- [ ] **Step 5: Checkpoint** (no commitear).

### Task 3: Contexto del sitio, hook y modal

**Files:**
- Create: `lib/project-contacto-context.tsx`
- Modify: `app/proyecto/[slug]/layout.tsx:88` (envolver con `<ProjectContactoProvider contacto={project.contacto}>`)
- Modify: `hooks/useContactModal.ts`
- Modify: `components/ui/LeadCaptureModal.tsx`, `components/unit/UnitMobileView.tsx:92`, `components/unit/UnitViewer.tsx:280`, `components/floorplan/FloorPlanViewer.tsx:309` (los botones de WhatsApp leen `useProjectContacto().whatsapp` en vez de `useProjectWhatsapp()`)
- Test: `hooks/useContactModal.test.ts`, `components/ui/whatsapp-sin-bot.test.ts`

**Interfaces:**
- Consumes: `ProjectContacto`, `mensajeConsulta`, `urlWhatsapp` (Task 1); `useTrack` (`components/analytics/SiteTracker`); `useT`; `useProjectTypeConfig`.
- Produces:
  - `ProjectContactoProvider({ contacto?: ProjectContacto | null, children })` y `useProjectContacto(): ProjectContacto`. Sin provider devuelve `{ modo: 'formulario', whatsapp: null }`.
  - `useContactModal().open(method?: ContactMethod, opts?: { unit?: Unit | null; message?: string }): void`. Devuelve lo mismo que hoy (`{ isOpen, method, open, close }`).

- [ ] **Step 1: Write the failing tests** en `useContactModal.test.ts`. Hacer `renderHook` con un wrapper `ProjectContactoProvider` y stubear `window.open`:
  - con `{ modo: 'whatsapp', whatsapp: '5491122334455' }`: `open()` llama a `window.open` una vez, con una URL que empieza con `https://wa.me/5491122334455?text=`, y `isOpen` queda en `false`;
  - mismo provider: `open(undefined, { message: 'Hola cuota' })` → la URL contiene `text=Hola%20cuota`;
  - mismo provider: `open(undefined, { unit })` con una unidad `name: '3B'` → la URL decodificada contiene `'3B'`;
  - mismo provider: `open('whatsapp')` → `window.open`;
  - mismo provider: `open('email')` y `open('phone')` → no llama a `window.open` y `isOpen === true` (Review Focus 3);
  - con `{ modo: 'formulario', whatsapp: '549...' }`: `open()` → modal, sin `window.open`;
  - los 4 tests que ya existen siguen pasando sin provider.
  - En `whatsapp-sin-bot.test.ts`, cambiar `ProjectWhatsappProvider` por `ProjectContactoProvider contacto={{ modo: 'formulario', whatsapp }}`. Las expectativas no cambian.
- [ ] **Step 2: Run** `pnpm vitest run hooks/useContactModal.test.ts components/ui/whatsapp-sin-bot.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Contexto con el mismo patrón que `lib/project-whatsapp-context.tsx`. En `open`: si `modo === 'whatsapp' && whatsapp && method !== 'email' && method !== 'phone'`, hacer `track('whatsapp', { unitId: opts?.unit?.dbId || undefined })` y `window.open(urlWhatsapp(whatsapp, mensajeConsulta({ unit: opts?.unit ?? null, initialMessage: opts?.message, typeConfig, t })), '_blank')`. Si no, el comportamiento de hoy. `HomeContactForm` y la ficha no se tocan.
- [ ] **Step 4: Run** `pnpm vitest run hooks components/ui components/unit components/floorplan`. Expected: PASS.
- [ ] **Step 5: Checkpoint** (no commitear).

### Task 4: Los botones pasan unidad y mensaje a `open`

**Files:**
- Modify: `components/ui/ProjectMenu.tsx:43-47`, `components/amenities/AmenitiesView.tsx:59-62`, `components/location/LocationView.tsx:~70-73`, `components/units/UnitsListView.tsx:~156-159`: `openLead(message)` → `contactModal.open(undefined, { message })` (el `setLeadMessage` se queda para el modal)
- Modify: `components/unit/CompareView.tsx:144`: `contactModal.open(undefined, { unit: u })`
- Modify: `components/unit/UnitViewer.tsx:547,721,998`: `open(method, { unit })`
- Modify: `components/floorplan/FloorPlanViewer.tsx:668,776,853,858,864`: `open(method, { unit: selectedUnit })`
- Modify: `components/Calculator.tsx:152-168,234-255`: reemplazar `isLeadModalOpen` por `useContactModal()`. Cada uno de los dos botones llama `open(undefined, { message })` con el mismo `initialMessage` que hoy le pasa a su modal (`planLeadMessage(...)` / `msgPlan`, y `msgHipoteca`).
- `components/ui/Navbar.tsx:245`: sin cambio (`open()` sin unidad).

**Interfaces:**
- Consumes: `open(method?, { unit?, message? })` (Task 3).

- [ ] **Step 1: Write the failing test** en `components/Calculator.test.tsx` (crearlo si no existe; si existe, sumar el caso). Con `ProjectContactoProvider { modo: 'whatsapp', whatsapp: '5491122334455' }` y `window.open` stubeado, el clic en "Solicitar información" llama a `window.open` con un texto que contiene el monto de la cuota mostrado en pantalla.
- [ ] **Step 2: Run** `pnpm vitest run components/Calculator.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** los cambios de la lista de arriba.
- [ ] **Step 4: Run** `pnpm vitest run` (toda la suite), `pnpm tsc --noEmit` y `pnpm lint`. Expected: todo en verde.
- [ ] **Step 5: Checkpoint** (no commitear).

### Task 5: Tarjeta "Botón de consulta" en Configuración

**Files:**
- Create: `components/admin/BotonConsulta.tsx`
- Test: `components/admin/BotonConsulta.test.tsx`
- Modify: `app/admin/(authenticated)/(project)/settings/page.tsx`: sumar `contacto_modo`, `contacto_whatsapp_origen` y `contacto_whatsapp_manual` al estado `project`, y renderizar `<BotonConsulta key={project.id} … puede={canPublish} />` como sección propia después de la sección que contiene `SitioEnIngles`

**Interfaces:**
- Consumes: PATCH `/api/admin/project` con `contactoModo`, `contactoWhatsappOrigen` y `contactoWhatsappManual` (Task 2); GET `withActiveProject('/api/admin/whatsapp-bot', projectId)` → `{ bot: WaBot | null }`; `normalizarWhatsapp` (Task 1).
- Produces: `BotonConsulta({ projectId: string; modo: ContactoModo; origen: ContactoOrigen; manual: string | null; puede: boolean })`.

- [ ] **Step 1: Write the failing tests** (mock de `fetch`, `ToastProvider` real o mockeado como en los otros tests de `components/admin`):
  - muestra `SegmentedTabs` con "Formulario" y "WhatsApp directo", con el modo inicial seleccionado;
  - clic en "WhatsApp directo" → `PATCH` con body `{ contactoModo: 'whatsapp' }`;
  - si el GET del bot devuelve `{ bot: null }` o `estado !== 'conectado'`, la opción "Usar el del bot" queda `disabled` y aparece el texto `Conectá el bot en Leads → Bot de WhatsApp para usar su número.`;
  - con el bot conectado, la opción se habilita y muestra el número del bot;
  - "Otro número": escribir `+54 9 351 455-6677` y salir del campo (blur) → `PATCH` con `{ contactoWhatsappOrigen: 'manual', contactoWhatsappManual: '+54 9 351 455-6677' }`;
  - escribir `123` y salir del campo → no hay PATCH y aparece `Tiene que tener entre 8 y 15 dígitos, con código de país (ej. 549351…).`;
  - si el PATCH falla, se vuelve al valor anterior y aparece el toast `'No se pudo guardar el botón de consulta.'`;
  - `puede={false}` → todo `disabled` y se ve `Solo un administrador o el dueño puede cambiar esto.`.
- [ ] **Step 2: Run** `pnpm vitest run components/admin/BotonConsulta.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Mismo patrón optimista que `SitioEnIngles` y mismo estilo de tarjeta. Título "Botón de consulta". Subtítulo: "Qué pasa cuando alguien toca «Consultar» en tu sitio." El número va con guardado al salir del campo. Si el modo es WhatsApp y no hay número válido, mostrar debajo: `Sin número de WhatsApp, los botones siguen abriendo el formulario.`
- [ ] **Step 4: Run** `pnpm vitest run components/admin app/admin` y `pnpm tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Checkpoint** (no commitear).

### Task 6: Verificación de punta a punta

- [ ] **Step 1:** Pasarle al usuario el SQL de prod como sentencias sueltas (los 3 `alter table … add column` y los 2 `check`), y esperar que confirme que lo corrió.
- [ ] **Step 2:** `pnpm vitest run && pnpm tsc --noEmit && pnpm lint`. Expected: todo en verde.
- [ ] **Step 3:** En el navegador, con un proyecto de prueba (sin tocar inputs de otros proyectos: el admin guarda solo en la base compartida):
  - en modo WhatsApp con número manual, "Consultar" de la barra, el botón de una unidad y la calculadora abren `wa.me/<número>` con el mensaje correcto, en una pestaña nueva y sin aviso de popup bloqueado;
  - en modo formulario, todo igual que antes;
  - en modo WhatsApp con origen bot y sin bot, se abre el formulario.
- [ ] **Step 4:** Dejar el ajuste del proyecto de prueba como estaba.
