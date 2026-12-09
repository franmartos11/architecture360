# Empresas, cupo de proyectos y panel global

Fecha: 2026-12-09. Estado: diseño, pendiente de aprobación.

## Por qué

Hoy cualquiera que entra con Google al admin puede crear proyectos sin límite, y cada proyecto es de una persona. Atrium pasa a venderse a **empresas**: nosotros decidimos quién entra y cuántos proyectos puede tener cada empresa, y cada empresa maneja a su propia gente.

## Objetivos

1. **Empresas como dueñas de los proyectos.** Un proyecto pertenece a una empresa, no a una persona.
2. **Aprobación por empresa.** Quien se registra pide acceso para su empresa; queda pendiente hasta que el admin global la aprueba.
3. **Cupo de proyectos por empresa**, fijado por el admin global.
4. **Roles dentro de la empresa** que valen para *todos* los proyectos de la empresa: administrador, gestor, editor.
5. **Los administradores de cada empresa suman a su gente** sin pasar por el admin global.
6. **Panel global** (`/admin/plataforma`) al que solo entra `franmartos11@gmail.com`.

## No objetivos

- Planes, cobros, facturación.
- Que el admin global vea o edite los proyectos de una empresa desde el panel (se puede sumar después).
- Que una persona esté en más de una empresa: **una persona, una empresa**.
- Apagar la red social: es otro trabajo (`2026-12-09-apagar-red-social-design.md`), va después.

## Anti-objetivos (sería un fracaso aunque ande)

- Que alguien que hoy usa el admin quede afuera o pierda proyectos al migrar.
- Que el cupo o la aprobación se puedan saltear hablándole directo a Supabase (la base también tiene que hacerlos cumplir, no solo la app).
- Que bloquear una empresa tire abajo los sitios publicados de sus proyectos.
- Borrar código o tablas viejas: lo que deja de usarse queda en su lugar, apagado (mismo criterio que lo social).

## Restricciones

- `supabase/schema.sql` es la única fuente de verdad y se vuelve a correr entero; los cambios se agregan como bloques idempotentes al final. El SQL de producción lo corre el usuario a mano (se le pasa como sentencias sueltas).
- Desarrollo y producción comparten el mismo proyecto de Supabase, que hoy puede estar devolviendo 402 por la cuota de egress del plan Free. Las pruebas reales dependen de eso.
- Todos los permisos de la base pasan por `project_role_rank(project_id)` (4 dueño, 3 administrador, 2 gestor, 1 editor, 0 nada). La app la usa por RPC en `lib/supabase/require-project-access.ts`, y `lib/project-roles.ts` tiene la tabla de rangos para la interfaz.
- Inserts en tablas sensibles van por rutas con `createAdminClient()` (service role), con la validación en la ruta.
- Proyecto en pnpm; tests con vitest. Se trabaja directo en `main`, sin commitear hasta que el usuario lo pida.

## Enfoques considerados

- **A. Tablas `companies` y `company_members`, y `projects.company_id` (elegido).** Se reescribe `project_role_rank()` para que lea el rol de la persona en la empresa dueña del proyecto; todas las políticas existentes siguen andando sin tocarlas una por una. Cupo, aprobación y bloqueo viven en la fila de la empresa.
- B. Usar el perfil de tipo empresa (`profiles.account_type = 'company'`) como empresa: un perfil es una cuenta de login, así que la empresa tendría que ser un usuario con su propio Google. No encaja con varias personas por empresa. Descartado.
- C. Mantener los miembros por proyecto y sincronizarlos con la empresa: el mismo dato en dos lugares, que se desfasa. Descartado.

## Diseño

### Modelo de datos

**`companies`**
- `id`, `name`, `status` (`pending` | `approved` | `blocked`), `max_projects` (int, ≥ 0), `requested_by` (auth.users), `request_note` (texto libre opcional del pedido), `approved_at`, `approved_by`, `created_at`, `updated_at`.
- RLS: lectura para los miembros de la empresa; ninguna escritura desde el navegador (todo por rutas con service role).

**`company_members`**
- `company_id`, `user_id` (auth.users), `role` (`administrador` | `gestor` | `editor`), `created_at`.
- `unique (user_id)`: **una persona, una empresa**, garantizado por la base.
- RLS: lectura para los miembros de la misma empresa; escritura solo por rutas con service role.

**`company_invitations`**
- `company_id`, `email` (en minúsculas), `role`, `invited_by`, `status` (`pending` | `accepted` | `revoked`), `created_at`.
- Se invita **por mail**, no por @handle: el invitado puede no tener cuenta todavía.
- Como mucho una invitación pendiente por mail y empresa.

**`projects.company_id`** (nullable al principio para poder migrar; `not null` cuando la migración termina). `owner_id` queda como "quién lo creó"; deja de dar permisos.

### Permisos

`project_role_rank(p_project_id)` pasa a ser:
- Si la persona es miembro de la empresa del proyecto **y la empresa está `approved`**: administrador → 4, gestor → 2, editor → 1.
- Si no: 0.

El administrador de empresa vale 4 (lo que hoy es "dueño"): crea, borra, publica y maneja a la gente en todos los proyectos de su empresa. El rango 3 deja de usarse. Con la empresa `pending` o `blocked`, nadie de la empresa tiene rango en sus proyectos: así el bloqueo también se cumple en la base.

Hay que **auditar las políticas finales del schema** que todavía comparan `owner_id = auth.uid()` directo (las del bloque de miembros ya usan el rango, pero quedan otras, p.ej. `project_domains`, `project_comments`, `project_collaborators`, `saved_themes`, `fonts`) y pasarlas a `project_role_rank()` cuando son de un proyecto.

**Crear proyectos:** la política de insert de `projects` pasa a exigir que `company_id` sea la empresa de quien inserta, con rol administrador. Un trigger `before insert` rechaza el insert si la empresa no está `approved` o si ya tiene `max_projects` proyectos. Lo mismo aplica a **duplicar** un proyecto (`/api/admin/projects/[id]/duplicate`), que también crea uno. El cupo cuenta **todos** los proyectos de la empresa, publicados y borradores.

Si el cupo se baja por debajo de lo que la empresa ya tiene, no se borra nada: solo no puede crear más hasta estar por debajo.

### Lo que deja de usarse (apagado, no borrado)

- **Miembros por proyecto** (`project_members`, tarjeta de equipo por proyecto, `/api/admin/members`, invitaciones pendientes por proyecto): `project_role_rank` deja de leerlos; la interfaz se esconde. Tabla y código quedan.
- **Transferencia de dueño** (`project_ownership_transfers`, `/api/transfers`, tarjeta de transferencia): se esconde. Entre empresas no aplica en esta versión.

### Flujo de una persona nueva

1. Entra con Google (el login actual no cambia).
2. Si **tiene una invitación pendiente** a su mail: ve "Te invitaron a *Empresa X* como *rol*" y la acepta → queda como miembro, entra al admin.
3. Si **no tiene empresa ni invitación**: ve "Pedí acceso para tu empresa" (nombre de la empresa + nota opcional). Al enviarlo se crea la empresa en `pending` con esa persona como administrador. Al admin global le llega un mail.
4. Mientras la empresa esté `pending`, sus miembros ven "Tu empresa está esperando aprobación".
5. Al aprobarla, a quien la pidió le llega un mail y ya puede crear proyectos hasta su cupo.
6. Si la empresa está `blocked`: "El acceso de tu empresa está suspendido".

**Qué sigue andando con la empresa bloqueada (o pendiente):**
- Siguen: los sitios publicados, el formulario de leads y sus mails, y el dominio propio (con su cron).
- Se apagan: el **bot de WhatsApp** y el **chat del sitio** (`/api/chat`), porque gastan IA. Como corren con service role, `project_role_rank` no los frena: cada uno chequea el estado de la empresa del proyecto antes de responder. El chat del sitio se esconde (como si el proyecto no lo tuviera); el bot no contesta.

Una persona **sin empresa** puede igual entrar a "Mi perfil/portfolio" (el portfolio público sigue existiendo). No puede crear proyectos ni ver el resto del admin.

**Dónde se corta:** `proxy.ts` ya resuelve la sesión para `/admin` y `/api/admin`. Se suma ahí (o en el layout de `/admin/(authenticated)` y en un helper para las rutas) el chequeo de empresa aprobada, con excepciones para: login/callback, la pantalla de pedido/espera/invitación, "Mi perfil", y el panel global. La base igual lo cumple por `project_role_rank`, así que el chequeo de la app es para mostrar la pantalla correcta, no la única barrera.

### "Mi empresa" (`/admin/empresa`)

Para cualquier miembro:
- Nombre de la empresa, cupo usado ("3 de 5 proyectos").
- Lista de miembros con su rol.

Solo administradores de la empresa:
- Invitar por mail con rol (se manda el mail con `lib/email.ts`). Si ese mail ya pertenece a una persona que está en otra empresa, al aceptar se rechaza con un mensaje claro.
- Cambiar el rol de alguien, sacar a alguien, revocar invitaciones.
- La empresa nunca queda sin administrador: no se puede sacar ni bajar al último.
- Cambiar el nombre de la empresa.

Cuando un administrador quiere crear un proyecto y no tiene cupo, ve "Llegaste al límite de N proyectos de tu plan. Escribinos para ampliarlo" (sin flujo automático de pedido en esta versión).

### Panel global (`/admin/plataforma`)

Acceso: solo la sesión cuyo mail es `franmartos11@gmail.com`, definido como constante en `lib/platform-admin.ts` (lista de mails, para poder sumar otro después). Se chequea en el servidor en la página y en cada ruta `/api/admin/plataforma/**`, que escriben con service role. Para cualquier otro, 404. En la barra del admin aparece un link "Plataforma" solo para ese mail.

**Empresas** (pendientes primero):
- Nombre, quién la pidió (mail y nombre), fecha del pedido, nota, estado, miembros, proyectos usados / cupo.
- Aprobar (pide el cupo en el momento, sugerido 1), rechazar (queda `blocked`), bloquear, desbloquear, cambiar cupo, cambiar nombre.
- Ver los miembros de cada empresa.

**Personas:**
- Todas las cuentas (mail, nombre, alta, último ingreso, empresa y rol, o "sin empresa").
- Solo lectura en esta versión, para encontrar a alguien y ver dónde está.

**Conflictos de migración:** lista de solo lectura de las personas que perdieron acceso a proyectos de otra empresa al migrar (ver abajo), para saber a quién avisar. No hay herramienta de fusión de empresas en esta versión.

### A quién le llegan los avisos que hoy van al dueño

Los mails y avisos que hoy van a `projects.owner_id` (leads nuevos en `app/api/leads/route.ts`, el bot de WhatsApp en `lib/whatsapp-bot/repo.ts`) pasan a ir a los **administradores y gestores** de la empresa del proyecto (gestor = ventas). Hoy ya se suman los miembros de rango gestor o más (`leadRecipientIds`), así que es el mismo criterio con la empresa.

### Portfolios personales

- Un proyecto aparece en el portfolio público de **quien lo creó** (`owner_id`) **mientras esa persona siga en la empresa del proyecto**. Si se va o la sacan, deja de aparecer. Aplica al portfolio público (`data/profile-repository.ts`), al CV en PDF (`/api/admin/profile/cv`) y al proyecto destacado (`featured_project_id`).
- `show_in_portfolio` lo cambian los **administradores de la empresa** (rango 4), no solo quien lo creó: se ajusta `guard_project_owner_fields`.
- El resto de la gente figura en un proyecto por los créditos de colaboradores que ya existen (`project_collaborators`), sin cambios.

### Fuentes y temas guardados

`fonts` y `saved_themes` son hoy por persona (`owner_id`). Pasan a ser **de la empresa**: los ve y usa toda la empresa. Al migrar, los de cada persona quedan en su empresa.

### Migración de lo que existe

Script SQL idempotente:
1. Por cada `owner_id` distinto en `projects`: crear una empresa `approved`, con nombre = `profiles.display_name` (o la parte local del mail si no hay), `max_projects` = cantidad de proyectos que ya tiene, y esa persona como administrador.
2. `projects.company_id` = empresa de su `owner_id`.
3. Por cada `project_members` aceptado: si la persona todavía no está en ninguna empresa y **todos** sus proyectos son de la misma empresa, entra a esa empresa con su rol (`administrador` se mantiene; `gestor` y `editor` igual). Si es dueña de su propia empresa o es miembro de proyectos de empresas distintas, **se queda solo con su propia empresa (o sin empresa si no tiene) y pierde el acceso a los proyectos de las otras**. Si lo necesita, la otra empresa la invita y ella decide. Esos casos quedan guardados (tabla `company_migration_conflicts`: persona, proyecto, empresa, rol que tenía) para mostrarlos en el panel.
4. `fonts` y `saved_themes`: `company_id` = empresa de su `owner_id`, si tiene.
5. Las cuentas sin proyectos ni membresías quedan sin empresa: la próxima vez que entren, piden acceso.
6. Antes de correrlo en producción, una consulta de solo lectura que muestra cuántas empresas se crean y cuántos conflictos habría, para revisar.

**Ojo:** una persona que hoy es dueña de sus proyectos y además miembro de proyectos de otra persona pierde acceso a esos otros proyectos (una persona, una empresa). Aparece en la lista de conflictos para resolverlo a mano.

### Tests

- Unitarios de las reglas: rango por rol de empresa, cupo, último administrador, una empresa por persona, acceso al panel global solo para el mail fijado.
- Rutas nuevas (`/api/admin/empresa/**`, `/api/admin/plataforma/**`) con el mock de Supabase que ya usan los tests de rutas.
- Actualizar los tests existentes que suponen dueño por `owner_id` (`require-project-access`, `projects`, `members`, `leads`).
- Las pruebas contra la base real (RLS, trigger de cupo) se hacen con SQL en el editor de Supabase, que se le pasa al usuario.

## Decisiones tomadas en la conversación

- Aprobación por empresa, no por persona. Cupo por empresa fijado por el admin global.
- Los roles de empresa valen para todos sus proyectos.
- Una persona, una empresa.
- Roles: administrador, gestor, editor (los mismos de hoy, a nivel empresa).
- Lo viejo (miembros por proyecto, transferencias) se apaga, no se borra.
- Admin global: `franmartos11@gmail.com`.
- Conflictos de migración: la persona se queda solo con su propia empresa; sin fusión de empresas.
- Empresa bloqueada: siguen sitio, leads y dominio; se apagan bot de WhatsApp y chat del sitio.
- Portfolio: el proyecto aparece en el de quien lo creó mientras siga en la empresa; lo que se muestra lo deciden los administradores de la empresa.

## Decisiones mías (para revisar)

- Invitación por mail en vez de @handle.
- El cupo cuenta borradores.
- El administrador de empresa equivale a "dueño" (rango 4) en todos los proyectos de la empresa.
- Rechazar una empresa la deja `blocked` (no se borra).
- Fuentes y temas guardados pasan a ser de la empresa.
- Avisos de leads van a administradores y gestores de la empresa.
- La sección "Personas" del panel es solo lectura en esta versión.

## Queda para el builder

- Dónde exactamente se corta en la app (proxy vs. layout + helper de rutas), siempre que la base también lo cumpla.
- Diseño visual de las pantallas nuevas, siguiendo el estilo del admin actual.
- Textos exactos de los mails.
- Orden de los bloques SQL y nombres de funciones/triggers.
