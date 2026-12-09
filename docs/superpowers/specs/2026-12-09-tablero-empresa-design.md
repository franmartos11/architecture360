# Tablero de la empresa (2026-12-09)

Agregado a `2026-12-09-empresas-y-panel-global-design.md`.

## Por qué

El dueño de una empresa ve hoy sus proyectos de a uno. Quiere un tablero con
lo que pasa en toda la empresa, empezando por **consultas (leads) y visitas**.
Cada proyecto se sigue manejando desde /admin/proyectos: el tablero resume y
lleva ahí.

## Qué es

Página nueva **/admin/tablero** ("Tablero" en el menú), para administradores y
gestores de una empresa aprobada (los que ya ven leads y métricas). Editores
y quien no tiene empresa: no la ven (403 en la API, sin link en el menú).

Período: 7 días · 30 días · Todo (mismo `parseRange`/`rangeSince` que
Métricas).

1. **Números de arriba** (en este orden): consultas del período (y % sobre
   visitantes), sin contactar (todas, status `nuevo`), visitas próximas
   (agendada/confirmada, sin terminar), visitas realizadas del período,
   visitantes del período, unidades vendidas / total y monto vendido por
   moneda.
2. **Consultas por etapa** del período: Nuevos ▸ Contactados ▸ En
   negociación ▸ Venta cerrada (los mismos estados del tablero de leads).
3. **Para atender**: las últimas consultas sin contactar (8), con proyecto y
   unidad. Click → entra al proyecto y abre ese lead
   (`/admin/leads?tab=tablero&lead=<id>`).
4. **Próximas visitas** (8): día y hora, proyecto, nombre. Click → entra al
   proyecto en la pestaña Visitas.
5. **Por proyecto**: visitantes, consultas, sin contactar, visitas próximas,
   vendidas/total, publicado o borrador. Click → entra al proyecto. Abajo,
   "N de M de cupo".

"Entrar al proyecto" = el mismo `POST /api/admin/active-project` que usa
/admin/proyectos, y después navegar.

## Cómo se calcula

`GET /api/admin/empresa/tablero?range=`. Sin SQL nuevo:
- visitantes: `site_metrics_summary` por proyecto con el cliente de sesión
  (la función exige rango ≥ gestor);
- leads, visitas (`wa_visitas`) y unidades (buildings → floors → units) con
  service role, siempre filtrado por los proyectos de la empresa de quien
  pide; listas largas paginadas de a 1000.
- La suma de visitantes es la suma por proyecto (un mismo visitante en dos
  proyectos cuenta dos veces).

## Fuera de alcance

Inmobiliarias/canales y ranking de unidades a nivel empresa (quedan en
Métricas de cada proyecto). Gráficos en el tiempo.
