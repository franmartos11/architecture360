# Apagar la red social (sin borrarla)

## Por qué
Atrium pasa a ser una herramienta para cargar proyectos y publicar sus sitios. La parte de red social se deja de usar, pero el código, las tablas y las funciones quedan intactos para poder volver a prenderla más adelante.

## Objetivos
- Un solo interruptor `FEATURES.social` (en `lib/features.ts`, en `false`). Cambiarlo a `true` deja todo como hoy.
- Con el interruptor apagado, nadie llega a lo social: ni por la interfaz ni escribiendo la URL.
- El portfolio público (`/portfolio/[handle]`) y su editor (`/admin/portfolio`) **siguen andando**, sin sus partes sociales.

## No objetivos / anti-objetivos
- No se borra código, ni tablas, ni columnas, ni policies. No hay SQL.
- No se rompe nada que hoy dependa de `profiles`: invitaciones al equipo, transferencia de proyecto, créditos de colaboradores, comentarios del sitio público.
- Que se pueda volver a prender sin arreglar nada: el código social se sigue compilando y testeando.

## Enfoques considerados
- **A. Interruptor (elegido):** el código queda donde está; el proxy corta las rutas y la interfaz esconde las entradas. Volver es cambiar una línea. Costo: el código social se sigue manteniendo.
- B. Mover lo social a una carpeta archivada: app más limpia, pero volver implica moverlo y arreglar lo que se haya desfasado.
- C. Guardarlo en una rama y sacarlo de main: en la práctica es borrarlo.

## Qué se apaga
**Páginas** (el proxy las reescribe a una ruta privada: 404 con la página de "no encontrado"): `/feed`, `/mensajes/**`, `/guardados`, `/etiqueta/**`, `/directorio`, `/portfolio/[handle]/seguidores`, `/portfolio/[handle]/siguiendo`.

**APIs** (404 desde el proxy): `/api/posts/**`, `/api/post-comments/**`, `/api/conversations/**`, `/api/follows/**`, `/api/notifications/**`, `/api/blocks/**`, `/api/reports/**`, `/api/events/**`, `/api/profiles/suggestions`.
Quedan: `/api/profiles/search` (buscador de personas del admin), `/api/comments` (comentarios del sitio público), `/api/collaborators`, `/api/members`, `/api/transfers` y el resto.

**Entradas en la interfaz** (se esconden con el interruptor):
- Barra de arriba (`AppShell`, compartida por el admin y el portfolio): sin Feed, Mensajes, campanita ni buscador de personas. Quedan logo, mi perfil/portfolio, admin y salir. El logo lleva a `/admin/proyectos`.
- Portfolio público: sin seguir, sin mensaje, sin contadores de seguidores/siguiendo, sin la pestaña Publicaciones; no registra vistas (`profile_views`, solo las usaba el feed).
- Tarjeta de perfil al pasar el mouse (`ProfileHoverCard`, se usa en comentarios): no se muestra (sus datos salen de `/api/follows/[handle]`, que se apaga); queda el link al portfolio.
- Avances de obra: sin "Compartir en el feed" (queda "Enviar a los interesados").
- `app/page.tsx`: con sesión manda a `/admin/proyectos` en vez de `/feed`.
- `app/proyecto/not-found.tsx`: el link a `/directorio` se esconde.
- `app/sitemap.ts`: sin `/directorio`; los `/portfolio/{handle}` siguen.

**Textos** (landing de Atrium y descripción del sitio): se sacan las promesas de "Comunidad", feed y "conectá con otros". Lo de portfolio queda. Los textos sociales quedan detrás del interruptor (no se borran) cuando es fácil; si no, se reescriben.

## Notificaciones
`lib/notify` sigue escribiendo notificaciones (invitaciones, transferencias, créditos), aunque la campanita esté apagada: así, si se vuelve a prender, están. Las invitaciones pendientes ya se ven en `/admin/proyectos` y llegan por mail.

## Tests
Los tests de lo social se mantienen y siguen pasando (prueban el código, que no cambia). Se agrega un test del proxy: con el interruptor apagado, las rutas sociales dan 404 y las que se quedan (portfolio, `/api/profiles/search`, `/api/comments`) no.

## Queda para el builder
- Si el interruptor vive como constante o lee además una env var: constante, decisión mía (más simple y se ve en el código).
- La forma exacta de la barra del admin sin lo social.
