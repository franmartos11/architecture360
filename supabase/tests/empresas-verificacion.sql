-- ═══════════════════════════════════════════════════════════════════
-- Verificación de empresas, rangos y cupo de proyectos
-- Spec: docs/superpowers/specs/2026-12-09-empresas-y-panel-global-design.md
--
-- Cómo correrlo: después de aplicar supabase/schema.sql entero (con el
-- bloque "Empresas y cupo" del final), pegar la PARTE 1 de este archivo
-- (hasta el rollback) en Supabase Dashboard → SQL Editor → Run. No hace
-- falta reemplazar nada: crea sus propias cuentas y empresas de prueba.
--
-- Corre todo dentro de begin; … rollback;, así que no deja rastros: las
-- cuentas ficticias (auth.users), las empresas, los proyectos y el lead de
-- prueba desaparecen al terminar.
--
-- Cada caso imprime un aviso "ok …" o "FALLA …" (raise notice) y sigue con
-- el próximo. Resultado esperado: el último aviso dice "OK: todas las
-- verificaciones de empresas pasaron". Si dice "HUBO N FALLA(S)", buscar
-- los avisos FALLA de arriba.
--
-- Para impersonar se usa el rol "authenticated" (o "anon") con
-- request.jwt.claims, que es lo que leen auth.uid() y auth.jwt(); "reset
-- role" vuelve a postgres (sin claims: auth.uid() nulo, como el service
-- role). Un bloqueo de RLS o de los triggers de guarda llega como
-- insufficient_privilege (42501); los del trigger de cupo como
-- raise_exception (P0001) con el texto EMPRESA_NO_APROBADA o CUPO_AGOTADO.
--
-- La PARTE 2 (al final, comentada) es la prueba de dos "crear proyecto" a
-- la vez con una sola plaza libre: necesita dos sesiones de verdad, así
-- que se corre a mano en dos pestañas.
-- ═══════════════════════════════════════════════════════════════════

-- ═══ PARTE 1 ═══════════════════════════════════════════════════════

begin;

select set_config('t.fallas', '0', true);

-- ─── 0. Como postgres: cuentas, empresas y un borrador ──────────────
-- Empresa A (aprobada, cupo 2): administrador, gestor y editor.
-- Empresa P (pendiente, cupo 5): su administrador.
-- Empresa O (aprobada, cupo 5): una persona de otra empresa.
-- Una cuenta sin empresa.
-- A arranca con un proyecto (borrador, con un lead): le queda 1 plaza.
do $$
declare
  v_suffix text := substr(gen_random_uuid()::text, 1, 8);
  v_company_a uuid;
  v_company_p uuid;
  v_company_o uuid;
  v_project uuid;
  v_user uuid;
  v_key text;
begin
  foreach v_key in array array['admin_a', 'gestor_a', 'editor_a', 'admin_p', 'admin_o', 'sin_empresa'] loop
    v_user := gen_random_uuid();
    insert into auth.users (id, email, aud, role)
    values (v_user, 'verif-' || replace(v_key, '_', '-') || '-' || v_suffix || '@example.invalid', 'authenticated', 'authenticated');
    perform set_config('t.' || v_key, v_user::text, true);
  end loop;

  insert into companies (name, status, max_projects, approved_at)
  values ('Verificación A ' || v_suffix, 'approved', 2, now()) returning id into v_company_a;
  insert into companies (name, status, max_projects)
  values ('Verificación P ' || v_suffix, 'pending', 5) returning id into v_company_p;
  insert into companies (name, status, max_projects, approved_at)
  values ('Verificación O ' || v_suffix, 'approved', 5, now()) returning id into v_company_o;

  insert into company_members (company_id, user_id, role) values
    (v_company_a, current_setting('t.admin_a')::uuid, 'administrador'),
    (v_company_a, current_setting('t.gestor_a')::uuid, 'gestor'),
    (v_company_a, current_setting('t.editor_a')::uuid, 'editor'),
    (v_company_p, current_setting('t.admin_p')::uuid, 'administrador'),
    (v_company_o, current_setting('t.admin_o')::uuid, 'administrador');

  -- Sin sesión (como el service role): el trigger de cupo igual corre.
  insert into projects (slug, name, owner_id, company_id, show_in_portfolio, published)
  values ('verificacion-empresas-' || v_suffix, 'Verificación de empresas', current_setting('t.admin_a')::uuid, v_company_a, false, false)
  returning id into v_project;

  insert into leads (project_id, name, email, message)
  values (v_project, 'Lead de prueba', 'lead@example.com', 'Verificación de empresas');

  perform set_config('t.company_a', v_company_a::text, true);
  perform set_config('t.company_p', v_company_p::text, true);
  perform set_config('t.company_o', v_company_o::text, true);
  perform set_config('t.project', v_project::text, true);
  perform set_config('t.suffix', v_suffix, true);
end $$;

-- ─── Estado de acceso (lo que lee el proxy) ─────────────────────────
set local role authenticated;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_state jsonb := my_access_state();
begin
  if v_state ->> 'state' = 'approved' and v_state ->> 'role' = 'administrador'
     and v_state ->> 'company_id' = current_setting('t.company_a') then
    raise notice 'ok    acceso: el administrador de A está "approved"';
  else
    raise notice 'FALLA acceso: el administrador de A debería estar approved y devuelve %', v_state;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_p'), 'role', 'authenticated')::text, true);
do $$
declare
  v_state jsonb := my_access_state();
begin
  if v_state ->> 'state' = 'pending' then
    raise notice 'ok    acceso: el administrador de P está "pending"';
  else
    raise notice 'FALLA acceso: el administrador de P debería estar pending y devuelve %', v_state;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.sin_empresa'), 'role', 'authenticated')::text, true);
do $$
declare
  v_state jsonb := my_access_state();
begin
  if v_state = '{"state": "none", "company_id": null, "role": null, "trial_ends_at": null}'::jsonb then
    raise notice 'ok    acceso: una cuenta sin empresa está "none"';
  else
    raise notice 'FALLA acceso: una cuenta sin empresa debería estar none y devuelve %', v_state;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (d) Un editor no crea proyectos (con plaza libre) ──────────────
-- Hay 1 plaza libre en A, así que el rechazo es de RLS (42501) y no del
-- cupo. Lo mismo para el gestor.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.editor_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_resultado text;
begin
  begin
    insert into projects (slug, name, owner_id, published)
    values ('verificacion-editor-' || current_setting('t.suffix'), 'Del editor', current_setting('t.editor_a')::uuid, false);
    v_resultado := 'entró';
  exception
    when insufficient_privilege then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'rechazado' then
    raise notice 'ok    (d) un editor no puede crear proyectos';
  else
    raise notice 'FALLA (d) un editor creando un proyecto: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.gestor_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_resultado text;
begin
  begin
    insert into projects (slug, name, owner_id, published)
    values ('verificacion-gestor-' || current_setting('t.suffix'), 'Del gestor', current_setting('t.gestor_a')::uuid, false);
    v_resultado := 'entró';
  exception
    when insufficient_privilege then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'rechazado' then
    raise notice 'ok    (d) un gestor tampoco puede crear proyectos';
  else
    raise notice 'FALLA (d) un gestor creando un proyecto: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (a) El administrador crea con plaza libre ──────────────────────
-- Sin company_id (como la app): el trigger lo completa. Con returning,
-- como hace la app (.insert().select()): la fila nueva tiene que pasar
-- también la política de lectura.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_id uuid;
  v_company uuid;
  v_resultado text;
begin
  begin
    insert into projects (slug, name, owner_id, published)
    values ('verificacion-admin-' || current_setting('t.suffix'), 'Del administrador', current_setting('t.admin_a')::uuid, false)
    returning id, company_id into v_id, v_company;
    v_resultado := 'entró';
  exception
    when others then v_resultado := 'error: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'entró' and v_company = current_setting('t.company_a')::uuid then
    raise notice 'ok    (a) el administrador de una empresa aprobada crea un proyecto con cupo libre (queda en su empresa)';
  else
    raise notice 'FALLA (a) el administrador creando con cupo libre: % (company_id %)', v_resultado, v_company;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (b) Con el cupo lleno: CUPO_AGOTADO ────────────────────────────
do $$
declare
  v_resultado text;
begin
  begin
    insert into projects (slug, name, owner_id, published)
    values ('verificacion-sin-cupo-' || current_setting('t.suffix'), 'Sin cupo', current_setting('t.admin_a')::uuid, false);
    v_resultado := 'entró';
  exception
    when raise_exception then v_resultado := sqlerrm;
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'CUPO_AGOTADO' then
    raise notice 'ok    (b) con el cupo lleno el insert falla con CUPO_AGOTADO';
  else
    raise notice 'FALLA (b) con el cupo lleno: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (c) Empresa pendiente: EMPRESA_NO_APROBADA ─────────────────────
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_p'), 'role', 'authenticated')::text, true);
do $$
declare
  v_resultado text;
begin
  begin
    insert into projects (slug, name, owner_id, published)
    values ('verificacion-pendiente-' || current_setting('t.suffix'), 'Pendiente', current_setting('t.admin_p')::uuid, false);
    v_resultado := 'entró';
  exception
    when raise_exception then v_resultado := sqlerrm;
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'EMPRESA_NO_APROBADA' then
    raise notice 'ok    (c) con la empresa pendiente el insert falla con EMPRESA_NO_APROBADA';
  else
    raise notice 'FALLA (c) con la empresa pendiente: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Una cuenta sin empresa tampoco crea.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.sin_empresa'), 'role', 'authenticated')::text, true);
do $$
declare
  v_resultado text;
begin
  begin
    insert into projects (slug, name, owner_id, published)
    values ('verificacion-sin-empresa-' || current_setting('t.suffix'), 'Sin empresa', current_setting('t.sin_empresa')::uuid, false);
    v_resultado := 'entró';
  exception
    when raise_exception then v_resultado := sqlerrm;
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'EMPRESA_NO_APROBADA' then
    raise notice 'ok    (c) una cuenta sin empresa no crea proyectos (EMPRESA_NO_APROBADA)';
  else
    raise notice 'FALLA (c) una cuenta sin empresa creando un proyecto: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (e) Leads: el gestor los ve, el editor no ──────────────────────
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.gestor_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_count int;
begin
  select count(*) into v_count from leads where project_id = current_setting('t.project')::uuid;
  if v_count = 1 then
    raise notice 'ok    (e) el gestor ve el lead del proyecto';
  else
    raise notice 'FALLA (e) el gestor debería ver 1 lead y ve %', v_count;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.editor_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_count int;
  v_project int;
begin
  select count(*) into v_count from leads where project_id = current_setting('t.project')::uuid;
  -- Control: el editor sí ve el borrador (si no lo viera, el 0 de leads no probaría nada).
  select count(*) into v_project from projects where id = current_setting('t.project')::uuid;
  if v_count = 0 and v_project = 1 then
    raise notice 'ok    (e) el editor ve el borrador pero no los leads';
  else
    raise notice 'FALLA (e) el editor ve % lead(s) y % proyecto(s) (esperado 0 y 1)', v_count, v_project;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (g) show_in_portfolio: el editor no, el administrador sí ───────
do $$
declare
  v_resultado text;
begin
  begin
    update projects set show_in_portfolio = true where id = current_setting('t.project')::uuid;
    v_resultado := 'entró';
  exception
    when insufficient_privilege then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'rechazado' then
    raise notice 'ok    (g) un editor no cambia show_in_portfolio';
  else
    raise notice 'FALLA (g) un editor cambiando show_in_portfolio: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Nadie (ni el editor ni el administrador) pasa un proyecto a otra empresa.
do $$
declare
  v_resultado text;
begin
  begin
    update projects set company_id = current_setting('t.company_o')::uuid where id = current_setting('t.project')::uuid;
    v_resultado := 'entró';
  exception
    when insufficient_privilege then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'rechazado' then
    raise notice 'ok    (g) un editor no pasa el proyecto a otra empresa';
  else
    raise notice 'FALLA (g) un editor cambiando company_id: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_rows int;
  v_resultado text;
begin
  begin
    update projects set show_in_portfolio = true where id = current_setting('t.project')::uuid;
    get diagnostics v_rows = row_count;
    v_resultado := v_rows || ' fila(s)';
  exception
    when others then v_resultado := 'error: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = '1 fila(s)' then
    raise notice 'ok    (g) el administrador cambia show_in_portfolio';
  else
    raise notice 'FALLA (g) el administrador cambiando show_in_portfolio: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  begin
    update projects set company_id = current_setting('t.company_o')::uuid where id = current_setting('t.project')::uuid;
    v_resultado := 'entró';
  exception
    when insufficient_privilege then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'rechazado' then
    raise notice 'ok    (g) el administrador tampoco pasa el proyecto a otra empresa';
  else
    raise notice 'FALLA (g) el administrador cambiando company_id: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (h) Alguien de otra empresa no lee el borrador ─────────────────
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_o'), 'role', 'authenticated')::text, true);
do $$
declare
  v_count int;
  v_rank int;
  v_leads int;
  v_resultado text;
begin
  select count(*) into v_count from projects where id = current_setting('t.project')::uuid;
  select count(*) into v_leads from leads where project_id = current_setting('t.project')::uuid;
  v_rank := project_role_rank(current_setting('t.project')::uuid);
  if v_count = 0 and v_leads = 0 and v_rank = 0 then
    raise notice 'ok    (h) el administrador de otra empresa no ve el borrador ni sus leads (rango 0)';
  else
    raise notice 'FALLA (h) otra empresa ve % proyecto(s), % lead(s), rango %', v_count, v_leads, v_rank;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  -- Tampoco crea un proyecto a nombre de la empresa A.
  begin
    insert into projects (slug, name, owner_id, company_id, published)
    values ('verificacion-ajena-' || current_setting('t.suffix'), 'Ajena', current_setting('t.admin_o')::uuid, current_setting('t.company_a')::uuid, false);
    v_resultado := 'entró';
  exception
    when insufficient_privilege then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'rechazado' then
    raise notice 'ok    (h) nadie crea proyectos en una empresa ajena';
  else
    raise notice 'FALLA (h) creando un proyecto en una empresa ajena: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (f) Empresa bloqueada: rango 0, el sitio publicado sigue ───────
reset role;
select set_config('request.jwt.claims', '', true);
update companies set status = 'blocked' where id = current_setting('t.company_a')::uuid;
update projects set published = true where id = current_setting('t.project')::uuid;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_rank int := project_role_rank(current_setting('t.project')::uuid);
  v_leads int;
  v_state text := my_access_state() ->> 'state';
  v_rows int;
  v_resultado text;
begin
  select count(*) into v_leads from leads where project_id = current_setting('t.project')::uuid;
  if v_rank = 0 and v_leads = 0 and v_state = 'blocked' then
    raise notice 'ok    (f) con la empresa bloqueada el administrador tiene rango 0 (y no ve los leads)';
  else
    raise notice 'FALLA (f) empresa bloqueada: rango %, % lead(s), estado %', v_rank, v_leads, v_state;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  begin
    update projects set name = 'Bloqueada' where id = current_setting('t.project')::uuid;
    get diagnostics v_rows = row_count;
    v_resultado := v_rows || ' fila(s)';
  exception
    when insufficient_privilege then v_resultado := '0 fila(s)';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = '0 fila(s)' then
    raise notice 'ok    (f) con la empresa bloqueada no se edita el proyecto';
  else
    raise notice 'FALLA (f) editando con la empresa bloqueada: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.gestor_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_rank int := project_role_rank(current_setting('t.project')::uuid);
begin
  if v_rank = 0 then
    raise notice 'ok    (f) con la empresa bloqueada el gestor tiene rango 0';
  else
    raise notice 'FALLA (f) empresa bloqueada: el gestor tiene rango %', v_rank;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- El sitio publicado sigue: anon lo lee aunque la empresa esté bloqueada.
set local role anon;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
do $$
declare
  v_count int;
begin
  select count(*) into v_count from projects where id = current_setting('t.project')::uuid;
  if v_count = 1 then
    raise notice 'ok    (f) el sitio publicado de una empresa bloqueada se sigue viendo';
  else
    raise notice 'FALLA (f) anon ve % fila(s) del proyecto publicado de una empresa bloqueada', v_count;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (s) Modo soporte del admin global ──────────────────────────────
-- Spec: docs/superpowers/specs/2026-12-10-modo-soporte-design.md
-- La empresa A sigue bloqueada. El administrador de O (otra empresa) hace
-- de admin global: con una sesión de soporte abierta para A tiene rango 4
-- y edita; vencida o cerrada, vuelve a 0. Nadie toca la tabla de sesiones
-- desde el navegador.
reset role;
select set_config('request.jwt.claims', '', true);
insert into platform_support_sessions (user_id, company_id, expires_at)
values (current_setting('t.admin_o')::uuid, current_setting('t.company_a')::uuid, now() + interval '1 hour');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_o'), 'role', 'authenticated')::text, true);
do $$
declare
  v_rank int := project_role_rank(current_setting('t.project')::uuid);
  v_rows int;
  v_sessions int;
  v_resultado text;
begin
  if v_rank = 4 then
    raise notice 'ok    (s) con una sesión de soporte abierta, rango 4 en la empresa (aunque esté bloqueada)';
  else
    raise notice 'FALLA (s) sesión de soporte abierta: rango %', v_rank;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  begin
    update projects set name = 'Editado en soporte' where id = current_setting('t.project')::uuid;
    get diagnostics v_rows = row_count;
  exception
    when insufficient_privilege then v_rows := 0;
  end;
  if v_rows = 1 then
    raise notice 'ok    (s) en soporte se edita el proyecto';
  else
    raise notice 'FALLA (s) editando en soporte: % fila(s)', v_rows;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  -- Sin permisos (revoke) o sin políticas (RLS): las dos cosas cuentan como "no ve nada".
  begin
    select count(*) into v_sessions from platform_support_sessions;
  exception
    when insufficient_privilege then v_sessions := 0;
  end;
  begin
    insert into platform_support_sessions (user_id, company_id, expires_at)
    values (current_setting('t.admin_o')::uuid, current_setting('t.company_a')::uuid, now() + interval '9 hours');
    v_resultado := 'entró';
  exception
    when insufficient_privilege then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_sessions = 0 and v_resultado = 'rechazado' then
    raise notice 'ok    (s) desde el navegador no se leen ni se abren sesiones de soporte';
  else
    raise notice 'FALLA (s) tabla de sesiones desde el navegador: ve % fila(s), abrir una: %', v_sessions, v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- La sesión es solo de quien la abrió: a la gente de la empresa no le da nada.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.gestor_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_rank int := project_role_rank(current_setting('t.project')::uuid);
begin
  if v_rank = 0 then
    raise notice 'ok    (s) la sesión de soporte de otro no le da rango al gestor de la empresa';
  else
    raise notice 'FALLA (s) el gestor de la empresa tiene rango % por una sesión de soporte ajena', v_rank;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Una sola sesión abierta por persona.
reset role;
select set_config('request.jwt.claims', '', true);
do $$
declare
  v_resultado text;
begin
  begin
    insert into platform_support_sessions (user_id, company_id, expires_at)
    values (current_setting('t.admin_o')::uuid, current_setting('t.company_o')::uuid, now() + interval '1 hour');
    v_resultado := 'entró';
  exception
    when unique_violation then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'rechazado' then
    raise notice 'ok    (s) no puede haber dos sesiones de soporte abiertas a la vez';
  else
    raise notice 'FALLA (s) segunda sesión de soporte abierta: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Vencida: rango 0.
reset role;
select set_config('request.jwt.claims', '', true);
update platform_support_sessions set expires_at = now() - interval '1 minute'
where user_id = current_setting('t.admin_o')::uuid;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_o'), 'role', 'authenticated')::text, true);
do $$
declare
  v_rank int := project_role_rank(current_setting('t.project')::uuid);
begin
  if v_rank = 0 then
    raise notice 'ok    (s) con la sesión de soporte vencida, rango 0';
  else
    raise notice 'FALLA (s) sesión de soporte vencida: rango %', v_rank;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Cerrada (aunque no haya vencido): rango 0.
reset role;
select set_config('request.jwt.claims', '', true);
update platform_support_sessions set expires_at = now() + interval '1 hour', ended_at = now()
where user_id = current_setting('t.admin_o')::uuid;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_o'), 'role', 'authenticated')::text, true);
do $$
declare
  v_rank int := project_role_rank(current_setting('t.project')::uuid);
begin
  if v_rank = 0 then
    raise notice 'ok    (s) con la sesión de soporte cerrada, rango 0';
  else
    raise notice 'FALLA (s) sesión de soporte cerrada: rango %', v_rank;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (s2) Motivo de la sesión de soporte ────────────────────────────
-- La columna `reason` existe (alter table ... add column if not exists reason text).
reset role;
select set_config('request.jwt.claims', '', true);
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'platform_support_sessions' and column_name = 'reason' and data_type = 'text'
  ) then
    raise notice 'ok    (s2) platform_support_sessions.reason existe';
  else
    raise notice 'FALLA (s2) falta la columna platform_support_sessions.reason';
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (n) Pedidos de cupo y notas internas ───────────────────────────
-- Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md
-- Las dos tablas son solo de service role: el admin desde el navegador no
-- ve filas ni inserta. Un segundo pedido pendiente de la misma empresa
-- no entra.
reset role;
select set_config('request.jwt.claims', '', true);
insert into company_quota_requests (company_id, requested_max, note)
values (current_setting('t.company_a')::uuid, 5, 'prueba');
insert into company_admin_notes (company_id, contact_name, notes)
values (current_setting('t.company_a')::uuid, 'Contacto de prueba', 'nota de prueba');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_pedidos int;
  v_notas int;
  v_ins_pedido text;
  v_ins_nota text;
begin
  -- Sin permisos (revoke) o sin políticas (RLS): las dos cosas cuentan como "no ve nada".
  begin
    select count(*) into v_pedidos from company_quota_requests;
  exception
    when insufficient_privilege then v_pedidos := 0;
  end;
  begin
    select count(*) into v_notas from company_admin_notes;
  exception
    when insufficient_privilege then v_notas := 0;
  end;
  begin
    insert into company_quota_requests (company_id, requested_max)
    values (current_setting('t.company_a')::uuid, 9);
    v_ins_pedido := 'entró';
  exception
    when insufficient_privilege then v_ins_pedido := 'rechazado';
    when others then v_ins_pedido := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  begin
    insert into company_admin_notes (company_id, notes)
    values (current_setting('t.company_a')::uuid, 'desde el navegador');
    v_ins_nota := 'entró';
  exception
    when insufficient_privilege then v_ins_nota := 'rechazado';
    when others then v_ins_nota := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_pedidos = 0 and v_ins_pedido = 'rechazado' then
    raise notice 'ok    (n) desde el navegador no se leen ni se crean pedidos de cupo';
  else
    raise notice 'FALLA (n) pedidos de cupo desde el navegador: ve % fila(s), insertar: %', v_pedidos, v_ins_pedido;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
  if v_notas = 0 and v_ins_nota = 'rechazado' then
    raise notice 'ok    (n) desde el navegador no se leen ni se escriben notas internas';
  else
    raise notice 'FALLA (n) notas internas desde el navegador: ve % fila(s), insertar: %', v_notas, v_ins_nota;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Un solo pedido pendiente por empresa.
reset role;
select set_config('request.jwt.claims', '', true);
do $$
declare
  v_resultado text;
begin
  begin
    insert into company_quota_requests (company_id, requested_max)
    values (current_setting('t.company_a')::uuid, 8);
    v_resultado := 'entró';
  exception
    when unique_violation then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'rechazado' then
    raise notice 'ok    (n) no puede haber dos pedidos de cupo pendientes de la misma empresa';
  else
    raise notice 'FALLA (n) segundo pedido de cupo pendiente: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── (l) Seguimiento de consultas: columnas y lead_events ───────────
-- Las columnas existen, lead_events tiene RLS y su política de lectura, y
-- desde el navegador (anon, authenticated) no se escribe: solo el service role.
reset role;
select set_config('request.jwt.claims', '', true);
do $$
declare
  v_cols int;
  v_rls boolean;
  v_policy int;
  v_grants int;
  v_wa_col int;
begin
  select count(*) into v_cols from information_schema.columns
  where table_name = 'leads' and column_name in ('assigned_to', 'next_step', 'next_step_at', 'discarded_at');
  select count(*) into v_wa_col from information_schema.columns
  where table_name = 'wa_visitas' and column_name = 'assigned_to';
  if v_cols = 4 and v_wa_col = 1 then
    raise notice 'ok    (l) leads tiene assigned_to, next_step, next_step_at y discarded_at; wa_visitas tiene assigned_to';
  else
    raise notice 'FALLA (l) columnas de seguimiento: % de 4 en leads, % de 1 en wa_visitas', v_cols, v_wa_col;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  select c.relrowsecurity into v_rls from pg_class c
  where c.oid = to_regclass('public.lead_events');
  select count(*) into v_policy from pg_policies
  where schemaname = 'public' and tablename = 'lead_events' and policyname = 'team read lead_events' and cmd = 'SELECT';
  if coalesce(v_rls, false) and v_policy = 1 then
    raise notice 'ok    (l) lead_events existe, con RLS y la política de lectura del equipo';
  else
    raise notice 'FALLA (l) lead_events: RLS %, política de lectura % (esperado true y 1)', v_rls, v_policy;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  -- Ninguna política de escritura, ni permisos de escritura para anon/authenticated.
  select count(*) into v_policy from pg_policies
  where schemaname = 'public' and tablename = 'lead_events' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL');
  select count(*) into v_grants from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'lead_events'
    and grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE', 'DELETE');
  if v_policy = 0 and v_grants = 0 then
    raise notice 'ok    (l) lead_events no tiene políticas ni permisos de escritura para anon/authenticated';
  else
    raise notice 'FALLA (l) lead_events: % política(s) y % permiso(s) de escritura (esperado 0 y 0)', v_policy, v_grants;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_resultado text;
begin
  begin
    insert into lead_events (lead_id, project_id, kind, body)
    select id, project_id, 'nota', 'desde el navegador' from leads where project_id = current_setting('t.project')::uuid limit 1;
    v_resultado := 'entró';
  exception
    when insufficient_privilege then v_resultado := 'rechazado';
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'rechazado' then
    raise notice 'ok    (l) desde el navegador no se escribe en lead_events';
  else
    raise notice 'FALLA (l) insertar en lead_events desde el navegador: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Lectura de lead_events: el gestor de la empresa ve el evento; el editor y
-- alguien de otra empresa, nada. La empresa A estaba bloqueada (rango 0 para
-- todos): se aprueba un momento para esta prueba y se vuelve a bloquear.
reset role;
select set_config('request.jwt.claims', '', true);
update companies set status = 'approved' where id = current_setting('t.company_a')::uuid;
insert into lead_events (lead_id, project_id, kind, body)
select id, project_id, 'nota', 'evento de prueba' from leads where project_id = current_setting('t.project')::uuid limit 1;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.gestor_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_count int;
begin
  select count(*) into v_count from lead_events where project_id = current_setting('t.project')::uuid;
  if v_count = 1 then
    raise notice 'ok    (l) el gestor ve el evento del historial';
  else
    raise notice 'FALLA (l) el gestor debería ver 1 evento y ve %', v_count;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.editor_a'), 'role', 'authenticated')::text, true);
do $$
declare
  v_count int;
begin
  select count(*) into v_count from lead_events where project_id = current_setting('t.project')::uuid;
  if v_count = 0 then
    raise notice 'ok    (l) el editor no ve el historial';
  else
    raise notice 'FALLA (l) el editor ve % evento(s) (esperado 0)', v_count;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.admin_o'), 'role', 'authenticated')::text, true);
do $$
declare
  v_count int;
begin
  select count(*) into v_count from lead_events where project_id = current_setting('t.project')::uuid;
  if v_count = 0 then
    raise notice 'ok    (l) alguien de otra empresa no ve el historial';
  else
    raise notice 'FALLA (l) otra empresa ve % evento(s) (esperado 0)', v_count;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

reset role;
select set_config('request.jwt.claims', '', true);
update companies set status = 'blocked' where id = current_setting('t.company_a')::uuid;

-- ─── (t) Prueba de 30 días ──────────────────────────────────────────
-- Spec: docs/superpowers/specs/2026-12-12-prueba-30-dias-design.md
-- Una cuenta empieza la prueba con un código (como lo haría el puente con
-- service role); el mismo código dos veces no crea otra empresa; otra
-- cuenta con el mismo número no la empieza; con 5 códigos equivocados el
-- número queda frenado. Con la prueba vencida el administrador sigue con
-- rango 4 pero no crea proyectos (PRUEBA_VENCIDA). Las consultas de
-- prueba quedan en el proyecto de A (hace de proyecto interno de Atrium).
-- Los números y wids empiezan con "verif-" para no chocar con reales.
reset role;
select set_config('request.jwt.claims', '', true);
do $$
declare
  v_user uuid;
  v_key text;
  v_code text;
begin
  foreach v_key in array array['trial_1', 'trial_2'] loop
    v_user := gen_random_uuid();
    insert into auth.users (id, email, aud, role)
    values (v_user, 'verif-' || replace(v_key, '_', '-') || '-' || current_setting('t.suffix') || '@example.invalid', 'authenticated', 'authenticated');
    perform set_config('t.' || v_key, v_user::text, true);

    -- Un código libre entre los vigentes (índice único parcial).
    loop
      v_code := lpad(floor(random() * 1000000)::int::text, 6, '0');
      exit when not exists (select 1 from trial_codes where code = v_code and used_at is null);
    end loop;
    insert into trial_codes (user_id, code, company_name, contact_name, expires_at)
    values (v_user, v_code, 'Verificación T ' || current_setting('t.suffix'), 'Persona de prueba', now() + interval '30 minutes');
    perform set_config('t.code_' || v_key, v_code, true);
  end loop;

  perform set_config('t.trial_phone', 'verif-' || current_setting('t.suffix'), true);
  perform set_config('t.trial_wid', 'verif-' || current_setting('t.suffix') || '@c.us', true);
end $$;

-- Desde el navegador no se empieza una prueba ni se leen los códigos.
do $$
declare
  v_anon boolean := has_function_privilege('anon', 'public.start_trial_from_whatsapp(text, text, text, uuid)', 'execute');
  v_auth boolean := has_function_privilege('authenticated', 'public.start_trial_from_whatsapp(text, text, text, uuid)', 'execute');
  v_tablas int;
begin
  if not v_anon and not v_auth then
    raise notice 'ok    (t) anon y authenticated no pueden ejecutar start_trial_from_whatsapp';
  else
    raise notice 'FALLA (t) start_trial_from_whatsapp ejecutable por anon: %, por authenticated: %', v_anon, v_auth;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  select count(*) into v_tablas
  from unnest(array['public.trial_codes', 'public.trial_code_attempts', 'public.trial_notices']) as t(tabla)
  cross join unnest(array['anon', 'authenticated']) as r(rol)
  where has_table_privilege(r.rol, t.tabla, 'select') or has_table_privilege(r.rol, t.tabla, 'insert');
  if v_tablas = 0 then
    raise notice 'ok    (t) anon y authenticated no leen ni escriben trial_codes, trial_code_attempts ni trial_notices';
  else
    raise notice 'FALLA (t) % permiso(s) de anon/authenticated sobre las tablas de la prueba', v_tablas;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Empieza la prueba; el mismo código otra vez no crea otra empresa.
do $$
declare
  v_res jsonb;
  v_res2 jsonb;
  v_company uuid;
  v_status text;
  v_max int;
  v_ends timestamptz;
  v_role text;
  v_empresas int;
  v_lead_msg text;
  v_code_result text;
begin
  v_res := start_trial_from_whatsapp(current_setting('t.code_trial_1'), current_setting('t.trial_phone'), current_setting('t.trial_wid'), current_setting('t.project')::uuid);
  v_company := (v_res ->> 'company_id')::uuid;
  select status, max_projects, trial_ends_at into v_status, v_max, v_ends from companies where id = v_company;
  select role into v_role from company_members where company_id = v_company and user_id = current_setting('t.trial_1')::uuid;
  select message into v_lead_msg from leads
  where project_id = current_setting('t.project')::uuid and source = 'prueba' and phone = current_setting('t.trial_phone');
  if v_res ->> 'result' = 'started' and v_status = 'trial' and v_max = 1
     and v_ends between now() + interval '29 days' and now() + interval '31 days'
     and v_role = 'administrador'
     and v_lead_msg = 'Empezó la prueba: Verificación T ' || current_setting('t.suffix') then
    raise notice 'ok    (t) con el código empieza la prueba: empresa trial, cupo 1, 30 días, administradora y consulta para ventas';
  else
    raise notice 'FALLA (t) empezar la prueba: devolvió %, estado %, cupo %, fin %, rol %, consulta %', v_res, v_status, v_max, v_ends, v_role, v_lead_msg;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
  perform set_config('t.company_t', coalesce(v_company::text, ''), true);

  v_res2 := start_trial_from_whatsapp(current_setting('t.code_trial_1'), current_setting('t.trial_phone'), current_setting('t.trial_wid'), current_setting('t.project')::uuid);
  select count(*) into v_empresas from companies where verified_phone = current_setting('t.trial_phone');
  select result into v_code_result from trial_codes where code = current_setting('t.code_trial_1') and user_id = current_setting('t.trial_1')::uuid;
  if v_res2 ->> 'result' = 'sin_codigo' and v_empresas = 1 and v_code_result = 'started' then
    raise notice 'ok    (t) el mismo código dos veces no crea otra empresa';
  else
    raise notice 'FALLA (t) segundo uso del código: devolvió %, % empresa(s) con el número, resultado del código %', v_res2, v_empresas, v_code_result;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Otra cuenta con el mismo número: numero_usado, sin empresa nueva.
do $$
declare
  v_res jsonb;
  v_miembro int;
  v_code_result text;
  v_leads int;
begin
  v_res := start_trial_from_whatsapp(current_setting('t.code_trial_2'), current_setting('t.trial_phone'), 'verif-otro-' || current_setting('t.suffix') || '@c.us', current_setting('t.project')::uuid);
  select count(*) into v_miembro from company_members where user_id = current_setting('t.trial_2')::uuid;
  select result into v_code_result from trial_codes where code = current_setting('t.code_trial_2') and user_id = current_setting('t.trial_2')::uuid;
  select count(*) into v_leads from leads
  where project_id = current_setting('t.project')::uuid and source = 'prueba' and phone = current_setting('t.trial_phone');
  if v_res ->> 'result' = 'numero_usado' and v_res ->> 'company_id' is null and v_miembro = 0
     and v_code_result = 'numero_usado' and v_leads = 2 then
    raise notice 'ok    (t) otra cuenta con el mismo número no empieza otra prueba (numero_usado, con consulta)';
  else
    raise notice 'FALLA (t) mismo número, otra cuenta: devolvió %, miembro %, resultado del código %, % consulta(s)', v_res, v_miembro, v_code_result, v_leads;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- 5 códigos equivocados en la última hora: el número queda frenado.
do $$
declare
  v_res jsonb;
  v_i int;
begin
  for v_i in 1..5 loop
    perform start_trial_from_whatsapp('no-es-un-codigo', 'verif-frenado-' || current_setting('t.suffix'), null, null);
  end loop;
  v_res := start_trial_from_whatsapp('no-es-un-codigo', 'verif-frenado-' || current_setting('t.suffix'), null, null);
  if v_res ->> 'result' = 'demasiados_intentos' then
    raise notice 'ok    (t) con 5 códigos equivocados en una hora el número queda frenado';
  else
    raise notice 'FALLA (t) sexto intento equivocado: devolvió %', v_res;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Prueba vigente: estado "trial", crea su proyecto, en línea.
insert into projects (slug, name, owner_id, company_id, show_in_portfolio, published)
values ('verificacion-prueba-' || current_setting('t.suffix'), 'Verificación de la prueba', current_setting('t.trial_1')::uuid, nullif(current_setting('t.company_t'), '')::uuid, false, true);
select set_config('t.project_t', (select id::text from projects where slug = 'verificacion-prueba-' || current_setting('t.suffix')), true);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.trial_1'), 'role', 'authenticated')::text, true);
do $$
declare
  v_state jsonb := my_access_state();
  v_rank int := project_role_rank(current_setting('t.project_t')::uuid);
begin
  if v_state ->> 'state' = 'trial' and v_state ->> 'trial_ends_at' is not null and v_rank = 4 then
    raise notice 'ok    (t) con la prueba vigente: estado "trial", trial_ends_at y rango 4';
  else
    raise notice 'FALLA (t) prueba vigente: estado %, rango %', v_state, v_rank;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Vencida: se le da cupo de sobra para que el rechazo sea por la fecha.
reset role;
select set_config('request.jwt.claims', '', true);
update companies set trial_ends_at = now() - interval '1 minute', max_projects = 5
where id = current_setting('t.company_t')::uuid;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.trial_1'), 'role', 'authenticated')::text, true);
do $$
declare
  v_state text := my_access_state() ->> 'state';
  v_rank int := project_role_rank(current_setting('t.project_t')::uuid);
  v_resultado text;
begin
  if v_state = 'trial_expired' and v_rank = 4 then
    raise notice 'ok    (t) con la prueba vencida: estado "trial_expired" y el administrador sigue con rango 4';
  else
    raise notice 'FALLA (t) prueba vencida: estado %, rango %', v_state, v_rank;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  begin
    insert into projects (slug, name, owner_id, published)
    values ('verificacion-prueba-vencida-' || current_setting('t.suffix'), 'Prueba vencida', current_setting('t.trial_1')::uuid, false);
    v_resultado := 'entró';
  exception
    when raise_exception then v_resultado := sqlerrm;
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'PRUEBA_VENCIDA' then
    raise notice 'ok    (t) con la prueba vencida el insert falla con PRUEBA_VENCIDA';
  else
    raise notice 'FALLA (t) creando un proyecto con la prueba vencida: %', v_resultado;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- Vencida: el administrador no vuelve a publicar escribiendo directo (como
-- haría el cron, el proyecto se despublica antes con service role), pero
-- sí sigue editando.
reset role;
select set_config('request.jwt.claims', '', true);
update projects set published = false where id = current_setting('t.project_t')::uuid;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.trial_1'), 'role', 'authenticated')::text, true);
do $$
declare
  v_resultado text;
  v_rows int;
  v_published boolean;
begin
  begin
    update projects set published = true where id = current_setting('t.project_t')::uuid;
    get diagnostics v_rows = row_count;
    v_resultado := 'entró (' || v_rows || ' fila(s))';
  exception
    when insufficient_privilege then v_resultado := sqlerrm;
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  select published into v_published from projects where id = current_setting('t.project_t')::uuid;
  if v_resultado = 'PRUEBA_VENCIDA' and v_published is false then
    raise notice 'ok    (t) con la prueba vencida el administrador no vuelve a publicar (PRUEBA_VENCIDA)';
  else
    raise notice 'FALLA (t) volviendo a publicar con la prueba vencida: %, publicado %', v_resultado, v_published;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;

  begin
    update projects set name = 'Editado con la prueba vencida' where id = current_setting('t.project_t')::uuid;
    get diagnostics v_rows = row_count;
  exception
    when others then v_rows := -1;
  end;
  if v_rows = 1 then
    raise notice 'ok    (t) con la prueba vencida el administrador sigue editando el proyecto';
  else
    raise notice 'FALLA (t) editando con la prueba vencida: % fila(s)', v_rows;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- company_is_active es company_is_live (A bloqueada, P pendiente, O
-- aprobada, T vencida); T sigue pudiendo editar. Y el pie del sitio sabe
-- que T está en prueba (anon).
reset role;
select set_config('request.jwt.claims', '', true);
do $$
declare
  v_distintas int;
  v_live_t boolean := company_is_live(current_setting('t.company_t')::uuid);
  v_edit_t boolean := company_can_edit(current_setting('t.company_t')::uuid);
  v_live_o boolean := company_is_live(current_setting('t.company_o')::uuid);
begin
  select count(*) into v_distintas
  from unnest(array[
    current_setting('t.company_a'), current_setting('t.company_p'),
    current_setting('t.company_o'), current_setting('t.company_t')
  ]::uuid[]) as e(id)
  where company_is_active(e.id) is distinct from company_is_live(e.id);
  if v_distintas = 0 and not v_live_t and v_edit_t and v_live_o then
    raise notice 'ok    (t) company_is_active = company_is_live; la prueba vencida no está en línea pero puede editar';
  else
    raise notice 'FALLA (t) % empresa(s) con is_active <> is_live; T en línea %, T edita %, O en línea %', v_distintas, v_live_t, v_edit_t, v_live_o;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

set local role anon;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
do $$
declare
  v_t boolean := public_project_trial(current_setting('t.project_t')::uuid);
  v_a boolean := public_project_trial(current_setting('t.project')::uuid);
begin
  if v_t and not v_a then
    raise notice 'ok    (t) public_project_trial: true para el proyecto en prueba, false para el otro';
  else
    raise notice 'FALLA (t) public_project_trial: en prueba %, el de A %', v_t, v_a;
    perform set_config('t.fallas', (current_setting('t.fallas')::int + 1)::text, true);
  end if;
end $$;

-- ─── Resultado ──────────────────────────────────────────────────────
reset role;
select set_config('request.jwt.claims', '', true);

do $$
begin
  if current_setting('t.fallas')::int = 0 then
    raise notice 'OK: todas las verificaciones de empresas pasaron';
  else
    raise notice 'HUBO % FALLA(S): ver los avisos FALLA de arriba', current_setting('t.fallas');
  end if;
end $$;

rollback;

-- ═══ PARTE 2: dos "crear proyecto" a la vez con una sola plaza ═════
-- El trigger de cupo bloquea la fila de la empresa (select … for update):
-- la segunda creación tiene que ESPERAR a que la primera termine y recién
-- ahí fallar con CUPO_AGOTADO. Necesita dos sesiones a la vez, así que
-- deja datos de prueba confirmados entre pasos (el paso 4 los borra).
--
-- El SQL Editor de Supabase no mantiene una transacción abierta entre una
-- corrida y la siguiente: por eso la pestaña 1 mantiene el lock con un
-- pg_sleep(20) dentro de la misma corrida. Con psql en dos terminales es
-- lo mismo.
--
-- Paso 1 (cualquier pestaña): crear la cuenta y la empresa con 1 plaza.
-- Copia el id que devuelve el select y reemplazá USER_ID en los pasos 2,
-- 3 y 4.
/*
with u as (
  insert into auth.users (id, email, aud, role)
  values (gen_random_uuid(), 'verif-concurrencia-' || substr(gen_random_uuid()::text, 1, 8) || '@example.invalid', 'authenticated', 'authenticated')
  returning id
), c as (
  insert into companies (name, status, max_projects, approved_at)
  values ('Verificación concurrencia', 'approved', 1, now())
  returning id
)
insert into company_members (company_id, user_id, role)
select c.id, u.id, 'administrador' from c, u
returning user_id;
*/
--
-- Paso 2 (pestaña 1): crea el proyecto que ocupa la plaza y mantiene la
-- transacción abierta 20 segundos antes de confirmar.
/*
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"USER_ID","role":"authenticated"}', true);
insert into projects (slug, name, owner_id, published)
values ('verif-concurrencia-1-' || substr(gen_random_uuid()::text, 1, 8), 'Concurrencia 1', 'USER_ID', false);
select pg_sleep(20);
commit;
*/
--
-- Paso 3 (pestaña 2, DENTRO de esos 20 segundos): el segundo insert se
-- queda esperando el lock. Resultado esperado: el aviso "ok (i) …", con
-- una espera de varios segundos (lo que le faltaba a la pestaña 1).
-- Si dice "FALLA (i) … entró", el cupo se puede saltear con dos pedidos a
-- la vez. Si la espera es ~0 s, se corrió fuera de los 20 segundos:
-- repetir desde el paso 4 y el 1.
/*
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"USER_ID","role":"authenticated"}', true);
do $$
declare
  v_inicio timestamptz := clock_timestamp();
  v_resultado text;
begin
  begin
    insert into projects (slug, name, owner_id, published)
    values ('verif-concurrencia-2-' || substr(gen_random_uuid()::text, 1, 8), 'Concurrencia 2', 'USER_ID', false);
    v_resultado := 'entró';
  exception
    when raise_exception then v_resultado := sqlerrm;
    when others then v_resultado := 'error inesperado: ' || sqlerrm || ' (' || sqlstate || ')';
  end;
  if v_resultado = 'CUPO_AGOTADO' then
    raise notice 'ok    (i) la segunda creación esperó % y falló con CUPO_AGOTADO', clock_timestamp() - v_inicio;
  else
    raise notice 'FALLA (i) la segunda creación (esperó %): %', clock_timestamp() - v_inicio, v_resultado;
  end if;
end $$;
rollback;
*/
--
-- Paso 4 (cualquier pestaña): borrar lo que dejaron los pasos 1 y 2.
/*
begin;
delete from projects where company_id = (select company_id from company_members where user_id = 'USER_ID');
delete from companies where id = (select company_id from company_members where user_id = 'USER_ID');
delete from auth.users where id = 'USER_ID';
commit;
*/
