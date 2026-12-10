# Panel de la empresa y panel de la plataforma: lo que falta

Fecha: 2026-12-10. Estado: alcance aprobado en la conversación ("las 8", gasto de IA "solo vos").

## Por qué

Atrium se vende a empresas. Dos personas usan el sistema "desde arriba":

- **El dueño de una empresa** (administrador) y su gente de ventas (gestores): hoy tienen el Tablero, la lista de proyectos y "Mi empresa" (gente e invitaciones). Las consultas y las visitas se ven proyecto por proyecto, entrando a cada uno.
- **El admin global** (`franmartos11@gmail.com`, `/admin/plataforma`): hoy aprueba, bloquea y arma empresas, ve el resumen de 30 días, los proyectos de cada empresa, las personas y entra como soporte. No ve cuánto gasta cada empresa en IA, no tiene dónde anotar datos comerciales, no puede pasar un proyecto de una empresa a otra y no ve si una empresa usa el sistema.

Esta tanda completa los dos paneles.

## Objetivos

Panel de la empresa:
1. **Consultas**: una bandeja con las consultas de todos los proyectos.
2. **Visitas**: una agenda con las visitas de todos los proyectos.
3. **Pedir más cupo**: el administrador pide más proyectos; al admin global le llega y lo resuelve desde Plataforma.
4. **Menú de empresa**: Tablero · Consultas · Visitas · Proyectos · Equipo.

Panel de la plataforma:
5. **Gasto de IA** por empresa y total, por mes, en USD estimados.
6. **Notas internas** por empresa: contacto y observaciones. Solo las ve el admin global.
7. **Pasar un proyecto** de una empresa a otra.
8. **Última actividad** de cada empresa (último ingreso de su gente).

## No objetivos

- Cobros, planes o facturación. El gasto de IA es informativo.
- Mostrarle a la empresa su gasto de IA (decisión del usuario: "solo vos").
- Asignar consultas a un vendedor, notas por consulta, o crear visitas a mano desde la agenda (no existen hoy por proyecto tampoco).
- Registro de actividad detallado (quién editó qué).
- Reemplazar las pantallas de consultas y visitas de cada proyecto: siguen igual. La bandeja y la agenda son una vista de toda la empresa que lleva al proyecto para lo que no se puede hacer ahí.

## Anti-objetivos

- Que la gente de una empresa vea notas internas, pedidos de otras empresas o el gasto de IA, por cualquier camino (incluido PostgREST directo con su sesión).
- Que la bandeja o la agenda muestren datos de proyectos de otra empresa.
- Que pasar un proyecto rompa su sitio publicado, su dominio o sus consultas.
- Borrar código o tablas: lo que deje de usarse se apaga.

## Restricciones

- `supabase/schema.sql` es la única fuente de verdad; los cambios van como bloques idempotentes en su lugar. El SQL de producción lo corre el usuario a mano; se le pasa una sola vez, junto.
- Dev y prod comparten el mismo Supabase (cuota de egress del plan Free): no traer tablas grandes enteras sin necesidad; paginar de a 1000 con `lib/supabase/fetch-all.ts`.
- Permisos: `project_role_rank()` en la base. Rutas que leen varios proyectos usan service role **acotado a los proyectos de la empresa de quien pide**, como `app/api/admin/empresa/tablero/route.ts`.
- La empresa "de trabajo" sale de `getWorkingCompany()` (`lib/company/server.ts`): en modo soporte es la empresa de la sesión. Todo lo nuevo del lado empresa la usa.
- Tests con vitest y `mockSupabase` (`lib/test-helpers/supabase-mock.ts`: cola de resultados por `.from()` en orden de llamada). pnpm. Se trabaja directo en `main`; no se commitea sin que el usuario lo pida.
- Textos en castellano rioplatense, como el resto del admin. Estilo visual de las pantallas actuales (Tablero, Plataforma).

## Enfoques considerados

- **A. Pantallas nuevas de empresa que leen con service role acotado y escriben por las rutas por id que ya existen (elegido).** Cambiar la etapa de una consulta (`PATCH /api/admin/leads/[id]`) y el estado de una visita (`PATCH /api/admin/whatsapp-bot/visitas/[id]`) ya resuelven el proyecto por id y chequean rango gestor: se reusan tal cual. Solo hacen falta dos GET nuevos.
- B. Reusar los componentes de la pantalla de consultas de cada proyecto (`TableroLeads.tsx`, 748 líneas) con un filtro de proyecto: están atados a la cookie de proyecto activo y a funciones de un solo proyecto (bot, simulador). Adaptarlos rompe más de lo que ahorra. Descartado.
- C. Vistas SQL o funciones nuevas para la bandeja: más SQL en producción para algo que la app resuelve con dos consultas. Descartado.

Para las notas internas:
- **Tabla aparte `company_admin_notes` sin acceso para el navegador (elegido).** Columnas en `companies` no sirven: la política "members read companies" deja que los miembros lean su fila.

Para "última actividad":
- **Calcularla en el navegador con la lista de Personas que el panel ya carga (elegido).** Tiene el último ingreso de cada cuenta y su empresa. Sin consultas nuevas.

## Diseño

### Base de datos (un bloque nuevo en `supabase/schema.sql`, al final del bloque de empresas)

**`company_quota_requests`**: `id`, `company_id` (→ companies, on delete cascade), `requested_by` (→ auth.users, on delete set null), `requested_max` int ≥ 1, `note` text ≤ 1000 (opcional), `status` (`pending` | `approved` | `dismissed`), `created_at`, `resolved_at`.
- Como mucho un pedido `pending` por empresa (índice único parcial).
- RLS prendida, sin políticas, `revoke all … from anon, authenticated`: todo por rutas con service role.

**`company_admin_notes`**: `company_id` (pk, → companies, on delete cascade), `contact_name` ≤ 120, `contact_email` ≤ 200, `contact_phone` ≤ 50, `notes` ≤ 4000, `updated_at`.
- RLS prendida, sin políticas, `revoke all … from anon, authenticated`.

Verificación: sumar a `supabase/tests/empresas-verificacion.sql` (parte 1) que un administrador de empresa con sesión no lee ni escribe ninguna de las dos tablas.

### 1. Consultas (`/admin/consultas`)

Para administradores y gestores de la empresa de trabajo (mismo criterio que el Tablero).

`GET /api/admin/empresa/consultas?project=<id>&status=<etapa>&q=<texto>`:
- 401 sin sesión; 403 si no es administrador ni gestor de una empresa aprobada (o en soporte).
- Proyectos de la empresa de trabajo; si `project` no es uno de ellos, 404.
- Leads de esos proyectos, más nuevos primero, **hasta 300**, con: id, proyecto (id y nombre), nombre, mail, teléfono, unidad (`unit_name`), origen (`source`), etapa (`status`), fecha. `q` busca en nombre, mail y teléfono (ilike, escapando `%`, `_` y `,`).
- Devuelve también el conteo por etapa (para las pestañas) y si se cortó en 300.
- Etapas: las de `LEAD_STAGES` en `lib/company-dashboard.ts` (`nuevo`, `contactado`, `negociacion`, `cerrado`, con sus `LEAD_STAGE_LABELS`). La columna es texto libre: un valor que no sea una de esas aparece solo en "Todas" y en el `<select>` se muestra tal cual como opción extra. *(Respuesta a la revisión.)*
- Los conteos por etapa respetan los filtros de proyecto y búsqueda, no el de etapa (con head counts, sin traer filas). El tope de 300 se aplica después de todos los filtros. *(Mía.)*

Pantalla:
- Pestañas por etapa con su número (Todas · Nuevas · Contactadas · En negociación · Venta cerrada), selector de proyecto y buscador.
- Tabla (en celular, tarjetas): fecha, nombre, contacto (tel/mail con link `tel:`/`mailto:`), proyecto, unidad, origen, etapa como `<select>` que guarda con `PATCH /api/admin/leads/[id]` `{ status }`.
- "Abrir" lleva al detalle en su proyecto: activa el proyecto (`POST /api/admin/active-project`) y va a `/admin/leads?tab=tablero&lead=<id>`, como hace el Tablero (`openProject` en `app/admin/(authenticated)/tablero/page.tsx`).
- Si se cortó en 300: "Mostrando las 300 más nuevas. Usá los filtros para ver otras."

### 2. Visitas (`/admin/visitas`)

Mismo acceso que Consultas.

`GET /api/admin/empresa/visitas?when=proximas|pasadas&project=<id>`:
- `proximas` (default): visitas con `fin ≥ ahora` que no estén canceladas, ordenadas por `inicio` ascendente, hasta 200. *(Mía, a partir de la revisión: una cancelada no es una visita próxima.)*
- `pasadas`: `inicio` en los últimos 60 días y `fin < ahora`, descendente, hasta 200.
- Campos: id, proyecto (id y nombre), nombre, teléfono, inicio, fin, estado, notas.

Pantalla:
- Pestañas Próximas / Pasadas y selector de proyecto.
- Agrupadas por día ("Hoy", "Mañana", "jueves 12 de diciembre"), con hora, nombre, teléfono, proyecto y estado.
- Estado como `<select>` que guarda con `PATCH /api/admin/whatsapp-bot/visitas/[id]` `{ estado }`.
- "Abrir" lleva a `/admin/leads?tab=visitas` del proyecto (activándolo).
- En modo soporte, activar el proyecto funciona: `POST /api/admin/active-project` chequea `project_role_rank`, que con la sesión de soporte da 4. *(Respuesta a la revisión.)*

### 3. Pedir más cupo

Lado empresa (solo administrador; en soporte no se muestra):
- Donde hoy aparece "Llegaste al límite de N proyectos…" (`app/admin/(authenticated)/proyectos/page.tsx`) y en "Mi empresa": botón **Pedir más proyectos** que abre un formulario chico: cuántos proyectos querría en total (número, mínimo cupo actual + 1, sugerido cupo + 1) y una nota opcional.
- `POST /api/admin/empresa/cupo` `{ requestedMax, note? }`: 403 si no es administrador de empresa aprobada o está en soporte; 400 si `requestedMax ≤ max_projects` actual; 409 si ya hay un pedido pendiente. Inserta y manda un mail a `PLATFORM_ADMIN_EMAILS` con `lib/email.ts` (en `after()`, como el pedido de acceso en `app/api/admin/acceso/solicitar/route.ts`).
- `GET /api/admin/empresa/cupo` → el pedido pendiente, si hay. Con un pedido pendiente, el botón se cambia por "Pediste N proyectos el <fecha>. Te avisamos cuando lo veamos."

Lado plataforma:
- `GET /api/admin/plataforma/empresas` suma a cada empresa su pedido pendiente (`quotaRequest: { id, requestedMax, note, createdAt } | null`) y al `summary` la lista `quotaRequests` (empresa, pedido).
- En el resumen: bloque **Pedidos de cupo** (si hay), que lleva a la tarjeta.
- En la tarjeta: "Pide N proyectos: «nota»" con **Aprobar** (pone `max_projects = N` y marca `approved`) y **Descartar** (`dismissed`).
- `PATCH /api/admin/plataforma/pedidos-cupo/[id]` `{ action: 'approve' | 'dismiss' }`. Al aprobar, mail al administrador que lo pidió ("Ya podés crear hasta N proyectos").
- El cambio de estado es condicional (`… where id = ? and status = 'pending'`): un doble click no aprueba dos veces ni manda dos mails; si no cambió ninguna fila, 409. Aprobar nunca baja el cupo: pone `max_projects = max(cupo actual, N)`. *(Mías, a partir de la revisión.)*
- Cambiar el cupo a mano desde Ajustes no toca los pedidos.

### 4. Menú de empresa

Componente `CompanyNav` debajo de la barra, en las pantallas de empresa: `/admin/tablero`, `/admin/consultas`, `/admin/visitas`, `/admin/proyectos`, `/admin/empresa`.
- Administrador y gestor: Tablero · Consultas · Visitas · Proyectos · Equipo.
- Editor: Proyectos · Equipo.
- "Equipo" es la pantalla de `/admin/empresa`, que pasa a titularse "Equipo".
- Consultas muestra cuántas hay sin contactar (badge): todas las consultas en etapa `nuevo` de la empresa, de cualquier fecha. Es el mismo número que "Sin contactar" del Tablero (`totals.uncontacted`). El layout lo cuenta con service role acotado a la empresa, solo para administrador y gestor. *(Respuesta a la revisión.)*
- No aparece dentro de un proyecto (ahí manda el menú lateral del proyecto).
- El menú de la cuenta (AppShell) sigue con Tablero y Mi empresa → renombrar "Mi empresa" a "Equipo".

### 5. Gasto de IA (Plataforma)

`GET /api/admin/plataforma/uso-ia?month=YYYY-MM` (default: mes actual, hora Argentina):
- Filas de `wa_uso_ia` del mes (paginadas): `project_id`, `origen`, `modelo` y los cuatro conteos de tokens.
- Costo por fila con `costoEstimadoUsd` (`lib/whatsapp-bot/ia/uso.ts`); filas con modelo sin precio suman tokens pero no costo, y se cuentan aparte ("N respuestas sin precio").
- Suma por proyecto y por empresa (vía `projects.company_id`), y total. Respuestas = cantidad de filas.
- Por empresa: costo, respuestas, desglose por origen (respuesta/seguimiento/web/simulador) y por proyecto.

Pantalla: pestaña **Uso de IA** con selector de mes (últimos 6), total del mes y tabla por empresa ordenada por costo, que se despliega por proyecto. El resumen de arriba suma "IA este mes: USD X".

### 6. Notas internas (Plataforma)

- En cada tarjeta, sección **Notas internas** (plegada si está vacía): contacto (nombre, mail, teléfono) y notas libres. Botón Guardar.
- `GET` sale junto con `GET /api/admin/plataforma/empresas` (cada empresa trae `adminNotes`).
- `PUT /api/admin/plataforma/empresas/[id]/notas` `{ contactName, contactEmail, contactPhone, notes }` → upsert. Textos saneados con `sanitizeText` y los largos del modelo; mail con formato válido o vacío.

### 7. Pasar un proyecto de empresa (Plataforma)

- En la lista de proyectos de cada tarjeta: **Pasar a otra empresa** → selector de empresa (todas menos la actual y las bloqueadas) → confirmación que dice qué pasa:
  - la otra empresa queda con N / cupo proyectos (aviso si se pasa del cupo; se permite igual, como bajar el cupo);
  - el sitio, el dominio, las consultas, las visitas y el bot se van con el proyecto;
  - la gente de la empresa actual deja de verlo.
- `POST /api/admin/plataforma/proyectos/[id]/mover` `{ companyId }` con service role: 404 si no existe el proyecto o la empresa; 409 si ya es de esa empresa; actualiza `projects.company_id` y revalida el sitio (`revalidateProjectById`).
- El creador (`owner_id`) no cambia: por la regla del portfolio, deja de aparecer en su portfolio si no está en la empresa nueva.
- Qué viaja y qué no *(revisado en el código)*: el sitio, el dominio, las consultas, las visitas, el bot y su uso de IA cuelgan del proyecto y se van con él. Las fuentes propias son de la empresa: el sitio público no las usa (`app/proyecto/[slug]/layout.tsx` llama a `resolveTheme` sin fuentes propias, así que cae a la fuente curada), así que pasar un proyecto no le cambia nada al sitio publicado. En la vista previa del admin, un tema que usaba una fuente propia de la empresa anterior vuelve a la fuente curada; la confirmación lo dice. Las sesiones de soporte son por empresa, no por proyecto: no se tocan. El update es uno solo.

### 8. Última actividad (Plataforma)

- En la página, con la lista de Personas ya cargada (cada persona trae `company: { id, name, role } | null` y `lastSignInAt`; una persona está en una sola empresa): por empresa, el `lastSignInAt` más reciente de su gente. El admin global cuenta para su propia empresa, como cualquiera; entrar como soporte no cambia el último ingreso de nadie.
- En la tarjeta: "Último ingreso: hoy / hace N días / nunca".
- En el resumen: bloque **Sin ingresos en 30 días** (empresas aprobadas), junto a "En el límite" y "Sin consultas".

## Tests

- Unitarios para la lógica pura nueva (agrupar visitas por día, sumar gasto por empresa, última actividad por empresa).
- Rutas nuevas con `mockSupabase`: acceso (401/403/404), acotado a la empresa de trabajo, modo soporte donde corresponda, errores de la base → 500.
- Los tests existentes que cambien de forma se actualizan (p. ej. la cantidad de `.from()` de `GET /api/admin/plataforma/empresas`).

## Decisiones tomadas en la conversación

- Hacer las 8 piezas en esta tanda; primero las del dueño, después las de Plataforma.
- El gasto de IA lo ve solo el admin global.
- Se ejecuta con subagentes: un agente por pieza, revisión por pieza y una revisión final.

## Decisiones mías (para revisar)

- Bandeja limitada a las 300 consultas más nuevas, con filtros del lado del servidor.
- Agenda: próximas sin límite de fecha (hasta 200) y pasadas de 60 días.
- Un solo pedido de cupo pendiente por empresa.
- Pasar un proyecto se permite aunque la empresa de destino quede por encima del cupo (con aviso).
- "Mi empresa" pasa a llamarse "Equipo".
- El gasto de IA se calcula con los precios de lista ya cargados en `lib/whatsapp-bot/ia/uso.ts`, en hora de Argentina para cortar el mes.

## Queda para el builder

- Nombres de componentes y archivos dentro de los patrones existentes.
- Diseño visual siguiendo Tablero y Plataforma.
- Textos exactos de mails.
