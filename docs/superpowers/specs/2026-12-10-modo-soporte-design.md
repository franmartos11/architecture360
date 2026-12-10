# Modo soporte del admin global

Fecha: 2026-12-10. Estado: aprobado en la conversación ("dale, que pueda cambiar cosas").

## Por qué

El admin global (`franmartos11@gmail.com`) está en su propia empresa y, por "una persona, una empresa", no puede entrar a los proyectos de otra. Para dar soporte ("arreglame esto") tiene que poder entrar a una empresa y trabajar en sus proyectos como un administrador de ella.

## Qué se hace

- En cada tarjeta de empresa de `/admin/plataforma`: **Entrar como soporte**. Abre una sesión de soporte de **2 horas** y lleva a `/admin/proyectos`.
- Mientras la sesión está activa:
  - la base le da rango 4 (administrador) en **todos los proyectos de esa empresa**, aunque esté pendiente o bloqueada;
  - Proyectos y Tablero muestran los de esa empresa;
  - una franja arriba de todo: "Soporte en *Empresa X* hasta las HH:MM · Salir".
- **Salir** cierra la sesión. Si vence, la base deja de dar acceso sola y la franja desaparece.
- Pestaña **Soporte** en Plataforma: registro de las sesiones (empresa, cuándo entró, cuándo salió o venció).

## No objetivos

- Crear o duplicar proyectos en la empresa: en modo soporte se rechaza con un mensaje claro (la política de insert y el trigger de cupo usan la empresa propia).
- **Borrar proyectos**: no tiene vuelta atrás, así que en modo soporte la ruta lo rechaza y la tarjeta no muestra "Eliminar proyecto".
- Fuentes y temas guardados de la empresa: en soporte se siguen viendo los de la empresa propia.
- "Mi empresa" (gente e invitaciones) sigue siendo la propia; la gente de otra empresa se maneja desde su tarjeta en Plataforma.
- Avisarle a la empresa que alguien entró como soporte.

## Diseño

**Base** (`supabase/schema.sql`, en el bloque de empresas):
- Tabla `platform_support_sessions`: `id`, `user_id`, `company_id`, `started_at`, `expires_at`, `ended_at`. RLS prendida y sin políticas, y sin permisos para `anon` ni `authenticated`: la escriben y leen solo las rutas con service role, que exigen admin global. Índice único: una sola sesión abierta por persona.
- `project_role_rank()`: primero, si hay una sesión de soporte de quien pregunta para la empresa del proyecto, sin cerrar y sin vencer → 4. Así el acceso lo cumple la base aunque la app falle, y no hay acceso permanente: sin sesión, el admin global es uno más.

**App:**
- `getSupportSession()` y `getWorkingCompany()` en `lib/company/server.ts`. `getWorkingCompany()` devuelve la empresa de soporte (como administrador) si hay sesión, o la propia. Si la tabla todavía no existe (la app sale antes que el SQL), no hay sesión y todo sigue como hoy.
- Rutas `GET/POST/DELETE /api/admin/plataforma/soporte`: registro y sesión activa / entrar / salir. Entrar y salir borran la cookie de proyecto activo, para no quedar parado en un proyecto de la otra empresa.
- Usan la empresa de trabajo: lista de proyectos, Tablero y el layout (franja y link al Tablero).

## Decisiones mías

- 2 horas, sin renovar: para seguir se vuelve a entrar desde Plataforma.
- Funciona también con empresas pendientes o bloqueadas (sirve para dejar todo listo antes de aprobar o desbloquear).
- Una sesión activa a la vez: entrar a otra empresa cierra la anterior.
- Las ediciones quedan a nombre del admin global, como cualquier cambio suyo.
- En soporte se puede publicar un proyecto aunque la empresa esté pendiente o bloqueada (rango 4 pasa el control de publicar). Lo decide el admin global.
- "Mi empresa" no aparece en el menú durante el soporte (mostraría la propia).
- Limitación conocida: las fuentes propias del cliente no se ven en la vista previa durante el soporte (las fuentes se leen de la empresa propia), y elegir una fuente propia del admin guardaría una que el sitio del cliente no tiene.
