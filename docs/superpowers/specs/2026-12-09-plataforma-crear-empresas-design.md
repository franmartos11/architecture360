# Plataforma: crear empresas y manejar su gente (2026-12-09)

Agregado a `2026-12-09-empresas-y-panel-global-design.md`.

## Por qué

Hoy el admin global (/admin/plataforma) solo aprueba, bloquea, cambia cupo y
nombre, y saca gente. Las empresas las pide cada persona y a la gente la
invita el administrador de cada empresa. Francisco quiere poder armar todo
desde el panel global: crear la empresa y asignarle las personas él mismo.

## Qué se agrega (solo para el admin global)

1. **Nueva empresa**: nombre + cupo. Queda aprobada al instante
   (`approved_at`, `approved_by` = admin global, `requested_by` nulo), sin
   miembros. Sin mail.
2. **Agregar persona** a una empresa: mail + rol (administrador, gestor,
   editor).
   - Sin cuenta con ese mail → invitación pendiente en `company_invitations`
     (la misma que usan los administradores de empresa, con el mismo mail de
     invitación). Entra al registrarse y aceptarla en /admin/acceso.
   - Con cuenta y sin empresa → entra directo. Se le manda un mail corto
     ("te sumaron a X").
   - Ya es de esa empresa → 409 "ya es miembro".
   - Está en otra empresa → **se mueve**, con confirmación: el panel avisa
     "está en X, ¿moverla?" y recién con el OK la mueve (un solo `update` de
     su fila en `company_members`: empresa y rol). Sus proyectos quedan en
     la empresa anterior (los proyectos son de la empresa).
     - Si es la única administradora de la empresa anterior y ahí queda más
       gente → no se mueve: "es la única administradora de X; nombrá otra
       antes".
     - Si es la única persona de la empresa anterior y esa empresa tiene
       proyectos → no se mueve: "es la única persona de X, que tiene N
       proyectos".
     - Si es la única persona y la empresa anterior no tiene proyectos (por
       ejemplo un pedido de acceso pendiente) → se mueve y la empresa
       anterior, vacía, se borra.
3. **Cambiar rol** de un miembro desde el panel global. Sin el chequeo de
   "queda un administrador" (igual que sacar: el admin global es el
   rescate).
4. **Invitaciones pendientes** de cada empresa visibles en su lista de
   miembros, con opción de cancelarlas.

## Qué no cambia

- El flujo de pedir acceso y aprobar sigue igual.
- Los administradores de empresa siguen invitando como hasta ahora.
- No hay SQL nuevo: todo con service role sobre las tablas que ya existen.

## Decisiones de Francisco

- Mover a quien ya está en otra empresa (no obligar a sacarla a mano antes).
- Orden: primero verificar y publicar lo de empresas; esto va después.

## Calls del builder

- La búsqueda de cuenta por mail recorre `auth.admin.listUsers` (como
  /api/admin/plataforma/personas); comparación en minúsculas.
- Mails con `after()` y errores solo al log, como las rutas existentes.
