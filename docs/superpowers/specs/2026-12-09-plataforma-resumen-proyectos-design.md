# Plataforma: resumen, proyectos por empresa y sumar desde Personas

Fecha: 2026-12-09. Estado: aprobado en la conversación ("dale, arrancá con 1, 2 y 5").

## Por qué

Desde `/admin/plataforma` el admin global aprueba, bloquea y arma empresas, pero no ve qué proyectos tiene cada una, no tiene una foto general de la plataforma y, para sumar a alguien sin empresa, tiene que copiar el mail de Personas y pegarlo en la tarjeta.

## Qué se hace

1. **Proyectos de cada empresa** en su tarjeta: nombre, publicado o borrador, link al sitio (`/proyecto/<slug>`, solo si está publicado), consultas de los últimos 30 días, sin contactar y visitas próximas. Solo lectura.
2. **Resumen arriba del panel** (últimos 30 días, fijo):
   - empresas aprobadas / pendientes / bloqueadas;
   - proyectos (y cuántos publicados);
   - consultas, sin contactar, visitas próximas;
   - **En el límite**: empresas aprobadas con proyectos ≥ cupo;
   - **Sin consultas en 30 días**: empresas aprobadas sin ninguna consulta en el período.
   Cada empresa de esas listas lleva a su tarjeta.
3. **Personas**: en la fila de alguien sin empresa, "Sumar a empresa" (elegir empresa y rol). Usa la ruta que ya existe, `POST /api/admin/plataforma/empresas/[id]/miembros`, con su mail.

## No objetivos

- Visitantes de los sitios: la función de métricas exige rango en el proyecto y el admin global no lo tiene. Contarlos con service role traería todas las filas de `site_events` (cuota de egress). Queda para cuando se haga el modo soporte, que ya toca SQL.
- Abrir o editar proyectos de otra empresa (modo soporte, punto 3 de la lista).
- Mover gente que ya está en otra empresa desde Personas: eso sigue en la tarjeta de la empresa.

## Cómo

- Todo sale del mismo `GET /api/admin/plataforma/empresas`, que ya lee empresas y proyectos con service role. Se le suma: los datos de cada proyecto, las consultas de los últimos 30 días, las sin contactar y las visitas próximas (paginadas de a 1000), y un objeto `summary`. Sin SQL nuevo.
- Los números los arma una función pura (`lib/platform-overview.ts`) con tests, como `lib/company-dashboard.ts` hace para el Tablero.
- El helper de paginado del Tablero pasa a `lib/supabase/fetch-all.ts` para usarlo en las dos rutas.

## Decisiones mías

- Período fijo de 30 días, sin selector: es un panel de control, no de análisis.
- "Sin movimiento" = sin consultas en 30 días (incluye empresas aprobadas sin proyectos).
- Visitas = visitas agendadas del bot (`wa_visitas` agendada o confirmada, a futuro), como en el Tablero.
