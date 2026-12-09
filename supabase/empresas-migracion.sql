-- ═══ Migración a empresas (2026-12-09) ═══════════════════════════════
-- Spec: docs/superpowers/specs/2026-12-09-empresas-y-panel-global-design.md
-- (sección "Migración de lo que existe").
--
-- Pasa los datos que ya existen al modelo de empresas. Se corre UNA vez en
-- producción, junto con el bloque "Empresas y cupo (2026-12-09)" de
-- schema.sql: entre uno y otro los miembros por proyecto no tienen acceso
-- y nadie puede crear proyectos, así que no puede haber pausa en el medio.
--
-- Cómo correrlo (SQL Editor de Supabase, como postgres, SIN "impersonate"
-- de un usuario), en este orden:
--   1. Vista previa ANTES de aplicar nada. Las consultas de la parte 1
--      leen las tablas de empresa, así que se corren con el bloque de
--      schema adentro de una transacción que se deshace al final:
--        begin;
--        <bloque "Empresas y cupo (2026-12-09)" de schema.sql>
--        <una consulta de la vista previa: 1a, 1b o 1c>
--        rollback;
--      Una ejecución por consulta (el editor muestra un solo resultado).
--      El rollback deja la base como estaba: no queda nada aplicado.
--   2. Con el OK, el bloque de schema y la parte 2 de este archivo de
--      corrido, en una misma ejecución y sin pausa (así no hay ventana
--      con el panel sin acceso). Cada sentencia de la parte 2 es
--      idempotente: si algo falla, se arregla la causa y se vuelve a
--      correr todo (bloque + parte 2); lo que ya se hizo no se repite ni
--      se pisa.
--   3. Verificación: supabase/tests/empresas-verificacion.sql.
--   4. Recién ahí, el deploy de la app.
-- Tiene que correr sin sesión de usuario (auth.uid() nulo): el trigger
-- guard_project_owner_fields no deja cambiar projects.company_id con una
-- sesión.
--
-- Qué hace:
--   - Cada dueño de proyectos (owner_id) pasa a tener su empresa, aprobada,
--     con cupo = los proyectos que ya tiene, y queda de administrador.
--     Ojo: con el cupo justo, nadie crea un proyecto nuevo hasta que el
--     admin global le suba el cupo.
--   - Cada proyecto pasa a la empresa de su dueño.
--   - Miembros por proyecto aceptados (project_members): si la persona no
--     tiene empresa y todos sus proyectos son de una sola empresa, entra a
--     esa empresa. Si tenía roles distintos en proyectos de esa empresa,
--     entra con el más alto (administrador > gestor > editor): con el más
--     bajo perdería acceso a algo que hoy maneja. Ojo: el rol de empresa
--     vale para TODOS los proyectos de la empresa, no solo los que tenía.
--   - Si no (es dueña de su propia empresa, o es miembro de proyectos de
--     empresas distintas), se queda con su empresa (o sin empresa) y pierde
--     el acceso a esos proyectos: queda una fila por proyecto en
--     company_migration_conflicts para resolverlo a mano (la otra empresa
--     la invita).
--   - Fuentes y temas guardados pasan a la empresa de su owner_id.
--   - Invitaciones pendientes y cuentas sin proyectos ni membresías
--     aceptadas: no se tocan; esas personas quedan sin empresa y piden
--     acceso la próxima vez que entran.
--   - Los proyectos quedan con updated_at = ahora (trigger
--     projects_set_updated_at).
-- ═══════════════════════════════════════════════════════════════════


-- ═══ 1. Vista previa (solo lectura) ═════════════════════════════════
-- No cambia nada. Tres consultas: el resumen, las empresas que se crean y
-- el detalle de los miembros por proyecto (con los conflictos arriba). El
-- SQL Editor muestra un solo resultado: correrlas de a una, cada una entre
-- el begin + bloque de schema y el rollback (ver la cabecera).
--
-- "empresa" en las consultas: la que el proyecto ya tiene, la de su dueño
-- o, si el dueño todavía no tiene, "dueño <uuid>" (la que se crea en la
-- parte 2). Así se cuenta igual antes y después de crear las empresas.

-- 1a. Resumen.
with destino as (
  select p.id as project_id,
         coalesce(p.company_id::text, mo.company_id::text, 'dueño ' || p.owner_id::text) as empresa
  from projects p
  left join company_members mo on mo.user_id = p.owner_id
),
duenos_nuevos as (
  select distinct p.owner_id
  from projects p
  where p.company_id is null
    and not exists (select 1 from company_members m where m.user_id = p.owner_id)
),
-- Quién ya va a tener empresa cuando lleguen los miembros: los que ya
-- están en una y los dueños que la reciben.
con_empresa as (
  select user_id, company_id::text as empresa from company_members
  union
  select owner_id, 'dueño ' || owner_id::text from duenos_nuevos
),
aceptados as (
  select pm.user_id, pm.project_id, d.empresa
  from project_members pm
  join destino d on d.project_id = pm.project_id
  where pm.status = 'accepted'
),
entran as (
  select a.user_id
  from aceptados a
  where not exists (select 1 from con_empresa c where c.user_id = a.user_id)
  group by a.user_id
  having count(distinct a.empresa) = 1
),
conflictos as (
  select a.user_id, a.project_id
  from aceptados a
  left join con_empresa c on c.user_id = a.user_id
  where not exists (select 1 from entran e where e.user_id = a.user_id)
    and c.empresa is distinct from a.empresa
)
select
  (select count(*) from duenos_nuevos) as empresas_nuevas,
  (select count(*) from projects where company_id is null) as proyectos_sin_empresa,
  (select count(*) from entran) as miembros_que_entran,
  (select count(*) from conflictos) as conflictos,
  (select count(*) from conflictos k
     where exists (select 1 from company_migration_conflicts g
                    where g.user_id = k.user_id and g.project_id = k.project_id)) as conflictos_ya_guardados,
  (select count(*) from fonts where company_id is null) as fuentes_sin_empresa,
  (select count(*) from saved_themes where company_id is null) as temas_sin_empresa;

-- 1b. Empresas que se crean: nombre, cupo y administrador.
select coalesce(nullif(pr.display_name, ''), nullif(split_part(u.email, '@', 1), ''), 'Empresa sin nombre') as empresa,
       count(*) as cupo,
       u.email as administrador
from projects p
left join profiles pr on pr.id = p.owner_id
left join auth.users u on u.id = p.owner_id
where p.company_id is null
  and not exists (select 1 from company_members m where m.user_id = p.owner_id)
group by p.owner_id, pr.display_name, u.email
order by 1;

-- 1c. Miembros por proyecto aceptados y qué pasa con cada uno.
--   "conflicto": pierde el acceso a ese proyecto (va a la tabla de conflictos);
--   "entra a la empresa": entra con rol_en_la_empresa (el más alto que tenía);
--   "ya es de la empresa": no cambia nada.
with destino as (
  select p.id as project_id,
         coalesce(p.company_id::text, mo.company_id::text, 'dueño ' || p.owner_id::text) as empresa
  from projects p
  left join company_members mo on mo.user_id = p.owner_id
),
duenos_nuevos as (
  select distinct p.owner_id
  from projects p
  where p.company_id is null
    and not exists (select 1 from company_members m where m.user_id = p.owner_id)
),
con_empresa as (
  select user_id, company_id::text as empresa from company_members
  union
  select owner_id, 'dueño ' || owner_id::text from duenos_nuevos
),
aceptados as (
  select pm.user_id, pm.project_id, pm.role, d.empresa
  from project_members pm
  join destino d on d.project_id = pm.project_id
  where pm.status = 'accepted'
),
entran as (
  select a.user_id,
         (array_agg(a.role order by case a.role when 'administrador' then 3 when 'gestor' then 2 else 1 end desc))[1] as rol
  from aceptados a
  where not exists (select 1 from con_empresa c where c.user_id = a.user_id)
  group by a.user_id
  having count(distinct a.empresa) = 1
)
select case
         when e.user_id is not null then 'entra a la empresa'
         when c.empresa is distinct from a.empresa then 'conflicto'
         else 'ya es de la empresa'
       end as resultado,
       pu.email as persona,
       p.name as proyecto,
       p.slug,
       ou.email as dueno,
       a.role as rol,
       e.rol as rol_en_la_empresa
from aceptados a
join projects p on p.id = a.project_id
left join auth.users pu on pu.id = a.user_id
left join auth.users ou on ou.id = p.owner_id
left join con_empresa c on c.user_id = a.user_id
left join entran e on e.user_id = a.user_id
order by 1, persona, proyecto;


-- ═══ 2. Migración (idempotente) ═════════════════════════════════════
-- Correr en orden. Ninguna sentencia pisa lo que ya está: solo completa
-- lo que falta.

-- 2a. Una empresa por dueño de proyectos sin empresa (que todavía no esté
-- en ninguna), aprobada, con cupo = esos proyectos, y el dueño como
-- administrador. requested_by = el dueño: es lo que une la empresa nueva
-- con su administrador en esta misma sentencia. Nombre: display_name del
-- perfil, si no la parte local del mail (y si tampoco hay mail, un texto
-- fijo para no romper el not null).
with duenos as (
  select p.owner_id, count(*) as proyectos
  from projects p
  where p.company_id is null
    and not exists (select 1 from company_members m where m.user_id = p.owner_id)
  group by p.owner_id
),
nuevas as (
  insert into companies (name, status, max_projects, requested_by, approved_at)
  select coalesce(nullif(pr.display_name, ''), nullif(split_part(u.email, '@', 1), ''), 'Empresa sin nombre'),
         'approved',
         d.proyectos,
         d.owner_id,
         now()
  from duenos d
  left join profiles pr on pr.id = d.owner_id
  left join auth.users u on u.id = d.owner_id
  returning id, requested_by
)
insert into company_members (company_id, user_id, role)
select id, requested_by, 'administrador' from nuevas;

-- 2b. Cada proyecto sin empresa pasa a la empresa de su dueño.
update projects
set company_id = m.company_id
from company_members m
where m.user_id = projects.owner_id
  and projects.company_id is null;

-- 2c. Miembros por proyecto aceptados sin empresa cuyos proyectos son
-- todos de una sola empresa: entran a esa empresa con el rol más alto que
-- tenían en ella.
insert into company_members (company_id, user_id, role)
select (array_agg(p.company_id))[1],
       pm.user_id,
       (array_agg(pm.role order by case pm.role when 'administrador' then 3 when 'gestor' then 2 else 1 end desc))[1]
from project_members pm
join projects p on p.id = pm.project_id
where pm.status = 'accepted'
  and not exists (select 1 from company_members m where m.user_id = pm.user_id)
group by pm.user_id
having count(distinct p.company_id) = 1
   and bool_and(p.company_id is not null)
on conflict (user_id) do nothing;

-- 2d. Conflictos: toda membresía aceptada en un proyecto que no es de la
-- empresa de la persona (es dueña de otra, o tiene proyectos de varias
-- empresas y no entró a ninguna). Una fila por proyecto, con la empresa
-- del proyecto y el rol que tenía.
insert into company_migration_conflicts (user_id, project_id, company_id, previous_role)
select pm.user_id, pm.project_id, p.company_id, pm.role
from project_members pm
join projects p on p.id = pm.project_id
left join company_members m on m.user_id = pm.user_id
where pm.status = 'accepted'
  and m.company_id is distinct from p.company_id
on conflict do nothing;

-- 2e. Fuentes y temas guardados: a la empresa de su owner_id, si tiene.
update fonts
set company_id = m.company_id
from company_members m
where m.user_id = fonts.owner_id
  and fonts.company_id is null;

update saved_themes
set company_id = m.company_id
from company_members m
where m.user_id = saved_themes.owner_id
  and saved_themes.company_id is null;

-- 2f. Desde acá todo proyecto tiene empresa. Si quedara alguno sin empresa
-- esta sentencia falla, y es a propósito: mejor que quede a la vista que
-- un proyecto suelto que nadie administra. Revisar con
--   select id, slug, owner_id from projects where company_id is null;
-- arreglar y volver a correr la parte 2.
alter table projects alter column company_id set not null;
