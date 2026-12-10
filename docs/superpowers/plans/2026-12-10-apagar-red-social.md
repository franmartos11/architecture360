# Apagar la red social — plan

**Goal:** con un interruptor, nadie llega a lo social (ni por la interfaz ni por URL); el portfolio sigue andando. Nada se borra.

**Spec:** docs/superpowers/specs/2026-12-09-apagar-red-social-design.md

**Architecture:** `FEATURES.social` en `lib/features.ts` (ya existe el objeto `FEATURES`; la spec decía `SOCIAL_ENABLED`, se usa el objeto existente). Una función pura `isSocialRoute(pathname)` dice qué rutas corta el proxy; el proxy devuelve 404 antes de tocar Supabase. La interfaz esconde las entradas leyendo `FEATURES.social`.

## Global Constraints
- No se borra código, tablas, columnas ni policies. No hay SQL.
- Con `FEATURES.social = true` todo queda como hoy.
- Siguen andando: `/portfolio/[handle]`, `/admin/portfolio`, `/api/profiles/search`, `/api/comments`, `/api/collaborators`, `/api/members`, `/api/transfers`.
- Los tests de lo social se mantienen y siguen pasando.

## Review Focus
- `/portfolio/[handle]` y `/portfolio/[handle]?tab=...` no dan 404; `/portfolio/x/seguidores` sí.
- Prefijos falsos: `/feedback`, `/api/postsx`, `/mensajeria` no se cortan (se corta el segmento entero).
- La tarjeta de perfil de los comentarios del sitio público pedía `/api/follows/[handle]`: con lo social apagado no se muestra (queda el link).
- La barra de arriba no consulta notificaciones ni mensajes sin leer con lo social apagado.
- Un dominio propio de cliente con `/feed` sigue dando 404 (no hay tal página), sin romper la reescritura.

### Task 1: Interruptor y corte en el proxy
- `lib/features.ts`: `social: false`.
- `lib/social-routes.ts`: `isSocialRoute(pathname: string): boolean`. Páginas `/feed`, `/mensajes`, `/guardados`, `/etiqueta`, `/directorio` (y debajo), `/portfolio/<handle>/seguidores`, `/portfolio/<handle>/siguiendo`. APIs `/api/posts`, `/api/post-comments`, `/api/conversations`, `/api/follows`, `/api/notifications`, `/api/blocks`, `/api/reports`, `/api/events` (y debajo), `/api/profiles/suggestions`.
- `proxy.ts`: después del chequeo de origen/OPTIONS de `/api`, si `!FEATURES.social && isSocialRoute(pathname)` → 404 (JSON `{ error: 'No encontrado' }` con CORS para APIs, vacío para páginas).
- Tests: tabla de `isSocialRoute` (cortadas, las que quedan y prefijos falsos); `proxy.test.ts`: `/feed` y `/api/posts` → 404 sin crear cliente de Supabase; `/portfolio/ana` no.

### Task 2: Interfaz
- `AppShell`: sin Feed, Mensajes, campanita ni buscador; logo a `/admin/proyectos`; barra de abajo del celu sin Feed ni Mensajes; los hooks de no leídos reciben `loggedIn && FEATURES.social`.
- `app/(social)/layout.tsx`: `PresenceProvider` solo con lo social prendido.
- Portfolio público: sin seguir, mensaje ni contadores de seguidores/siguiendo; sin consultas a `follows`/`posts`; `ProfileTabs` sin la pestaña Publicaciones.
- `ProfileHoverCard`: con lo social apagado devuelve solo `children`.
- `ProgressShareActions`: sin "Compartir en el feed".
- `app/page.tsx`: con sesión → `/admin/proyectos`.
- `app/proyecto/not-found.tsx`: sin el link a `/directorio`.
- `app/sitemap.ts`: sin `/directorio` (test del sitemap ajustado).
- Textos: `LandingNav` sin "Comunidad", `LandingPortfolio` sin la tarjeta Comunidad (la de Portfolio ocupa el ancho), `LandingAudienceTabs` sin el punto del feed, descripción de `app/layout.tsx` sin "conectá con otros arquitectos". Lo social queda detrás del interruptor donde es fácil.
- Full suite, tsc, eslint, build.
