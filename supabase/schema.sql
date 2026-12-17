-- ═══════════════════════════════════════════════════════════════════
-- Esquema inicial — reemplaza data/mockData.ts + data/db.json
--
-- Cómo correrlo: pegar este archivo entero en Supabase Dashboard →
-- SQL Editor → Run. Es idempotente (usa IF NOT EXISTS / OR REPLACE)
-- así que se puede volver a correr sin romper nada.
--
-- Decisión de diseño: polygon / rooms / tour_data / common_areas_tour
-- se guardan como JSONB en vez de normalizarse en tablas propias.
-- El visor los lee y el editor los escribe siempre como bloque
-- completo (nunca se hace una query relacional "dame el hotspot 3
-- del nodo 2"), así que normalizarlos sería complejidad sin
-- beneficio real.
-- ═══════════════════════════════════════════════════════════════════

create extension if not exists "pgcrypto";

-- ─── Proyectos ──────────────────────────────────────────────────────
create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text,
  location text,
  latitude numeric,                 -- centro del mapa de ubicación (Sprint "Ubicación y Puntos de Interés")
  longitude numeric,
  masterplan_image text,
  amenities text[] not null default '{}',
  common_areas_tour jsonb,          -- { initialNodeId, nodes: [...] }
  -- Grados (0-359, sentido horario) desde el norte real hacia donde apunta
  -- yaw=0 de common_areas_tour — null = sin calibrar, sin indicador de sol.
  tour_orientation_degrees int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Para bases que ya tenían projects creada antes de que existieran lat/lng.
alter table projects add column if not exists latitude numeric;
alter table projects add column if not exists longitude numeric;
alter table projects add column if not exists tour_orientation_degrees int;
-- Qué muestra el sitio público (recorrido, plano conjunto, listado de unidades). Ver lib/site-display.ts.
alter table projects add column if not exists site_display jsonb;

-- ─── Dueño del proyecto (Fase 0 — fundación de cuentas) ─────────────
-- Sin esto cualquier sesión válida administra cualquier proyecto. Se
-- agrega nullable primero para poder rellenar los proyectos ya
-- existentes antes de exigirla.
alter table projects add column if not exists owner_id uuid references auth.users(id);

-- Bases nuevas para las que este bloque corre por primera vez y ya
-- tienen un proyecto sin dueño: se lo asigna a la cuenta más antigua
-- (hoy hay un solo admin creado por scripts/create-admin-user.ts). No
-- pisa proyectos que ya tengan owner_id.
update projects
set owner_id = (select id from auth.users order by created_at asc limit 1)
where owner_id is null;

-- Con todo ya asignado, se exige para cualquier proyecto nuevo.
alter table projects alter column owner_id set not null;

-- ─── Perfiles públicos (portfolio con varios proyectos agrupados) ────
-- No toda cuenta necesita esto — una inmobiliaria no tiene "portfolio",
-- por eso es una tabla aparte y opt-in (se crea recién cuando la cuenta
-- define su handle en el admin), no una columna más en auth.users.
-- El handle es la URL pública: tudominio.com/portfolio/[handle].
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  handle text unique not null,
  display_name text not null default '',
  bio text,
  avatar_image text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table profiles enable row level security;

drop policy if exists "public read profiles" on profiles;
create policy "public read profiles" on profiles for select to anon, authenticated using (true);

drop policy if exists "owner write profiles" on profiles;
create policy "owner write profiles" on profiles for all to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ─── Persona vs. empresa ───────────────────────────────────────────────
-- No es un tipo de cuenta nuevo (sigue siendo un solo login de Supabase) —
-- solo cambia cómo se presenta el perfil y qué agrega su portfolio público
-- (una empresa suma una sección "Equipo" derivada de sus colaboradores).
alter table profiles add column if not exists account_type text not null default 'person';
alter table profiles drop constraint if exists profiles_account_type_check;
alter table profiles add constraint profiles_account_type_check check (account_type in ('person', 'company'));

-- ─── Contacto del perfil público ──────────────────────────────────────
-- Todo opcional — un estudiante puede querer mostrar su LinkedIn sin
-- exponer el teléfono, o viceversa. Cada uno se renderiza solo si tiene valor.
alter table profiles add column if not exists location text;
alter table profiles add column if not exists avatar_image text;
alter table profiles add column if not exists banner_image text;
alter table profiles add column if not exists contact_email text;
alter table profiles add column if not exists whatsapp text;
alter table profiles add column if not exists linkedin_url text;
alter table profiles add column if not exists instagram_url text;
alter table profiles add column if not exists website_url text;

-- ─── Secciones de perfil profesional ─────────────────────────────────
-- Todas opcionales — un estudiante que no completa ninguna no ve nada
-- raro en su portfolio, simplemente esas secciones no se renderizan.
-- Se guardan como JSONB porque la estructura de cada ítem puede cambiar
-- sin requerir una migración de esquema (ej. agregar un campo "url" a
-- certifications no rompe filas viejas que no lo tienen).
alter table profiles add column if not exists experiences jsonb not null default '[]';
alter table profiles add column if not exists education jsonb not null default '[]';
alter table profiles add column if not exists certifications jsonb not null default '[]';
-- skills es un array de texto simple — no hace falta JSONB, un string
-- alcanza (ej. ["Revit", "AutoCAD", "SketchUp", "Lumion"]).
alter table profiles add column if not exists skills text[] not null default '{}';

-- ─── Editor de perfil: título, matrícula, disponibilidad, premios ────
alter table profiles add column if not exists headline text;
alter table profiles add column if not exists license text;

alter table profiles add column if not exists availability text not null default 'open';
alter table profiles drop constraint if exists profiles_availability_check;
alter table profiles add constraint profiles_availability_check check (availability in ('open', 'hiring', 'busy'));

alter table profiles add column if not exists specialties text[] not null default '{}';
alter table profiles add column if not exists languages text[] not null default '{}';

-- Premios y publicaciones — mismo criterio que certifications: jsonb suelto
-- en vez de tabla propia, la estructura de cada ítem puede cambiar sin
-- requerir una migración.
alter table profiles add column if not exists awards jsonb not null default '[]';

-- ─── Aptitudes con nivel (1-3) ────────────────────────────────────────
-- skills pasa de text[] a jsonb (array de {label, level}) para poder
-- guardar un nivel por aptitud. Con datos ya cargados no se puede castear
-- text[] -> jsonb directo, así que se arma a mano en una columna nueva y
-- se reemplaza. El guard evita repetir la conversión — este archivo entero
-- se re-corre completo cada vez que se actualiza el esquema.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'profiles' and column_name = 'skills' and data_type = 'ARRAY'
  ) then
    alter table profiles add column skills_jsonb jsonb not null default '[]';
    update profiles set skills_jsonb = (
      select coalesce(jsonb_agg(jsonb_build_object('label', s, 'level', 2)), '[]'::jsonb)
      from unnest(skills) as s
    );
    alter table profiles drop column skills;
    alter table profiles rename column skills_jsonb to skills;
  end if;
end $$;

-- ─── Visibilidad del perfil ───────────────────────────────────────────
-- Todo arranca visible/indexable — el default anterior (sin estas
-- columnas) era "todo público", esto solo lo vuelve explícito y opcional.
alter table profiles add column if not exists is_public boolean not null default true;
alter table profiles add column if not exists show_contact boolean not null default true;
alter table profiles add column if not exists is_indexed boolean not null default true;

-- ─── Proyecto destacado del portfolio ─────────────────────────────────
-- Antes "destacado" era un heurístico del front (el primero de la lista
-- cuando había 3+ proyectos, ver ProfileTabs.tsx) — esto lo vuelve una
-- elección real de la cuenta. on delete set null: si se borra el proyecto
-- destacado, el portfolio vuelve al heurístico en vez de romperse.
alter table profiles add column if not exists featured_project_id uuid;
alter table profiles drop constraint if exists profiles_featured_project_id_fkey;
alter table profiles add constraint profiles_featured_project_id_fkey foreign key (featured_project_id) references projects(id) on delete set null;

-- ─── Posts (feed) ──────────────────────────────────────────────────────
-- A diferencia de project_comments (cualquier cuenta logueada, tenga
-- perfil o no), publicar requiere tener perfil — no tiene sentido
-- mostrar un post sin nombre/handle en un feed. RLS de escritura sin
-- join porque profiles.id = auth.uid() siempre (mismo patrón que
-- "owner write profiles").
create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references profiles(id) on delete cascade,
  body text not null,
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table posts enable row level security;

drop policy if exists "public read posts" on posts;
create policy "public read posts" on posts for select to anon, authenticated using (true);

-- Sin policy de INSERT para usuarios a propósito: un post lo crea el servidor con
-- service-role (ver app/api/posts/route.ts), que es donde viven la validación, el sanitizado y el rate
-- limit. Con una policy de insert, cualquiera con la anon key (que viaja en el
-- bundle) podía insertar directo en /rest/v1/posts salteándose todo eso. Esta línea
-- también retira la policy en bases donde ya existía.
-- Editar y borrar lo propio sigue pasando por la sesión del autor.
drop policy if exists "author write posts" on posts;
drop policy if exists "author update own posts" on posts;
create policy "author update own posts" on posts for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid());
drop policy if exists "author delete own posts" on posts;
create policy "author delete own posts" on posts for delete to authenticated
  using (author_id = auth.uid());

-- Repost: un post normal no lo tiene; uno reposteado apunta al original.
-- on delete set null — si se borra el original, el repost queda como un
-- post huérfano en vez de desaparecer junto con el comentario que se le
-- haya agregado.
alter table posts add column if not exists shared_post_id uuid;
alter table posts drop constraint if exists posts_shared_post_id_fkey;
alter table posts add constraint posts_shared_post_id_fkey foreign key (shared_post_id) references posts(id) on delete set null;

create index if not exists idx_posts_author on posts(author_id, created_at);
create index if not exists idx_posts_created on posts(created_at);

-- ─── Likes de posts ───────────────────────────────────────────────────
create table if not exists post_likes (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (post_id, profile_id)
);

alter table post_likes enable row level security;

drop policy if exists "public read post_likes" on post_likes;
create policy "public read post_likes" on post_likes for select to anon, authenticated using (true);

drop policy if exists "own write post_likes" on post_likes;
create policy "own write post_likes" on post_likes for all to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

create index if not exists idx_post_likes_post on post_likes(post_id);

-- ─── Comentarios de posts ─────────────────────────────────────────────
-- Mismo shape y mismas policies que project_comments: cualquier cuenta
-- logueada comenta (no requiere perfil, a diferencia de crear el post
-- en sí), autor o autor del post pueden borrar.
create table if not exists post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

alter table post_comments enable row level security;

drop policy if exists "public read post_comments" on post_comments;
create policy "public read post_comments" on post_comments for select to anon, authenticated using (true);

-- Sin policy de INSERT para usuarios a propósito: un comentario de post lo crea el servidor con
-- service-role (ver app/api/post-comments/route.ts), que es donde viven la validación, el sanitizado y el rate
-- limit. Con una policy de insert, cualquiera con la anon key (que viaja en el
-- bundle) podía insertar directo en /rest/v1/post_comments salteándose todo eso. Esta línea
-- también retira la policy en bases donde ya existía.
drop policy if exists "authenticated insert own post_comments" on post_comments;

drop policy if exists "author delete own post_comments" on post_comments;
create policy "author delete own post_comments" on post_comments for delete to authenticated
  using (author_id = auth.uid());

drop policy if exists "post author delete post_comments" on post_comments;
create policy "post author delete post_comments" on post_comments for delete to authenticated
  using (exists (
    select 1 from posts where posts.id = post_comments.post_id and posts.author_id = auth.uid()
  ));

create index if not exists idx_post_comments_post on post_comments(post_id, created_at);

-- ─── Visibilidad en el portfolio (por proyecto) ──────────────────────
-- Que una cuenta tenga perfil público no significa que TODOS sus
-- proyectos deban aparecer ahí agrupados — puede tener trabajos
-- privados o comerciales de por medio. Por eso es opt-in por proyecto,
-- no automático a partir de tener profiles.handle.
alter table projects add column if not exists show_in_portfolio boolean not null default false;

-- ─── Publicado / borrador ─────────────────────────────────────────────
-- Con published=false el sitio público del proyecto deja de responder
-- (ver getPublicProjectBySlug en data/project-repository.ts) pero el
-- preview en vivo de /admin/sitio lo sigue mostrando — para eso existe
-- el modo borrador. Default true: los proyectos existentes no se caen.
alter table projects add column if not exists published boolean not null default true;

-- updated_at se ponía una sola vez al crear y nunca más se tocaba (ningún
-- UPDATE lo pisaba) — sin esto "Mis proyectos" no puede mostrar "Editado
-- hace X" de verdad.
create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists projects_set_updated_at on projects;
create trigger projects_set_updated_at before update on projects
  for each row execute function set_updated_at();

-- ─── Colaboradores / créditos de proyecto ────────────────────────────
-- Quién trabajó en un proyecto, más allá de quién es su dueño. El dueño
-- acredita a otra cuenta (por su profiles.handle) con lo que hizo; ese
-- crédito nace "pending" y solo se vuelve público cuando la persona
-- acreditada lo confirma — nadie queda atribuido a algo sin haberlo
-- aceptado. No otorga acceso de edición al proyecto: es una atribución
-- pública (aparece en la ficha del proyecto y en el portfolio propio de
-- la persona), no un mecanismo de coedición.
-- Para dar acceso de edición, ver `project_members` (roles de proyecto).
-- La política "owner manage collaborators" de abajo la redefine ese
-- bloque, al final del archivo, con el mismo nombre: gestionar créditos
-- pasa a pedir rango de administrador (3) en vez de ser el dueño.
create table if not exists project_collaborators (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  contribution text not null default '',
  status text not null default 'pending',
  invited_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, profile_id)
);

alter table project_collaborators drop constraint if exists project_collaborators_status_check;
alter table project_collaborators add constraint project_collaborators_status_check check (status in ('pending', 'accepted', 'declined'));

alter table project_collaborators enable row level security;

drop policy if exists "public read accepted collaborators" on project_collaborators;
create policy "public read accepted collaborators" on project_collaborators for select to anon, authenticated
  using (status = 'accepted');

drop policy if exists "owner manage collaborators" on project_collaborators;
create policy "owner manage collaborators" on project_collaborators for all to authenticated
  using (exists (
    select 1 from projects where projects.id = project_collaborators.project_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from projects where projects.id = project_collaborators.project_id and projects.owner_id = auth.uid()
  ));

-- La persona acreditada ve (para poder responder) y actualiza sus propias
-- invitaciones pendientes. La ruta /api/collaborators/[id]/respond solo
-- deja tocar "status" en la práctica (mismo nivel de confianza app-layer
-- que ya usa el resto del código, ej. los campos academic_* del PATCH
-- general de proyecto) aunque la policy sea de fila completa.
drop policy if exists "invitee respond collaborators" on project_collaborators;
create policy "invitee respond collaborators" on project_collaborators for select to authenticated
  using (profile_id = auth.uid());

drop policy if exists "invitee update own collaborator row" on project_collaborators;
create policy "invitee update own collaborator row" on project_collaborators for update to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

create index if not exists idx_project_collaborators_project on project_collaborators(project_id, status);
create index if not exists idx_project_collaborators_profile on project_collaborators(profile_id, status);

-- ─── Tipo de proyecto: forma + propósito, por separado ───────────────
-- Son dos preguntas independientes: qué FORMA tiene el desarrollo
-- (edificio/loteo/duplex/casa — project_type, determina la jerarquía
-- pisos/unidades y cómo se llama todo) y para QUÉ es (venta/showcase —
-- sale_mode, determina si se muestran precio/estado/leads/calculadora).
-- Antes vivían mezcladas en un solo valor combinado (ej. "edificio-
-- venta"), lo que hacía imposible un loteo o un dúplex puramente
-- ilustrativo — cualquier forma tiene que poder ser showcase. El
-- catálogo completo vive en lib/project-types.ts, acá solo se guardan
-- los identificadores — sin check constraint, extensible en código sin
-- pedir migración de esquema cada vez que se suma un valor.
alter table projects add column if not exists project_type text not null default 'edificio';
alter table projects add column if not exists sale_mode text not null default 'venta';

-- Backfill de los valores combinados que usaba project_type antes de
-- separar esto en dos campos — corre una sola vez: los proyectos nuevos
-- (o los ya migrados) llegan con valores que no matchean ningún WHEN acá
-- y quedan sin tocar.
update projects set project_type = 'edificio', sale_mode = 'venta' where project_type = 'edificio-venta';
update projects set project_type = 'casa', sale_mode = 'showcase' where project_type = 'casa-showcase';
update projects set project_type = 'casa', sale_mode = 'venta' where project_type = 'casas-en-venta';

-- Renombrado de 'casas' (plural) a 'casa' (singular) — cada building
-- es UNA casa, no un conjunto. Migra proyectos creados con el valor
-- anterior.
update projects set project_type = 'casa' where project_type = 'casas';

-- Para bases que ya tenían project_type creada con el default viejo.
alter table projects alter column project_type set default 'edificio';

-- ─── Ficha académica (proyectos en modo showcase) ────────────────────
-- Contexto que un jurado/docente espera ver en un trabajo de facultad —
-- institución, carrera, cátedra/tutor, año, integrantes si fue grupal.
-- Todo nullable y sin relación con el resto del esquema: un proyecto
-- comercial (sale_mode = 'venta') simplemente no completa estos campos
-- y el admin no los muestra.
alter table projects add column if not exists academic_institution text;
alter table projects add column if not exists academic_career text;
alter table projects add column if not exists academic_tutor text;
alter table projects add column if not exists academic_year text;
alter table projects add column if not exists academic_team text;

-- ─── Galería de proceso y comparador antes/después ───────────────────
-- Contenido que casi ningún desarrollo comercial usa, pero central en
-- proyectos de facultad: bocetos/maquetas/diagramas aparte de las fotos
-- finales, y pares de imágenes para un reciclaje/rehabilitación. Mismo
-- criterio que la ficha académica: nullable/vacío por defecto, el admin
-- solo los muestra en modo showcase.
alter table projects add column if not exists process_gallery text[] not null default '{}';
alter table projects add column if not exists before_after jsonb not null default '[]'; -- [{ label, beforeImage, afterImage }]
-- Avance de obra: etapas (las define cada proyecto), porcentaje, entrega
-- estimada y actualizaciones con fecha y fotos. Un solo blob JSON, igual que
-- before_after: se lee y se escribe siempre entero desde un solo editor.
-- null = sin cargar. Forma: ver ConstructionProgress en types/index.ts.
alter table projects add column if not exists construction_progress jsonb;

-- Bajada corta del hero (ej: "3 dormitorios frente al mar en Punta del
-- Este") — separada de `description`, que es el texto largo de "Sobre el
-- proyecto" más abajo en la landing. Opcional: sin esto, el hero se ve
-- igual que siempre (solo nombre + ubicación).
alter table projects add column if not exists tagline text;

-- Orden y habilitación de las secciones de la landing — [{key, enabled}],
-- en el orden a mostrar. Vacío (default) = usar el orden y habilitación
-- por defecto del registro (ver lib/project-sections.ts), así que ningún
-- proyecto existente cambia visualmente hasta que alguien lo edite.
alter table projects add column if not exists section_config jsonb not null default '[]';

-- Tema visual de la landing — { presetKey, headingFont?, bodyFont? }.
-- Vacío (default) = preset "natural" (ver lib/theme-presets.ts), que es
-- exactamente la paleta/tipografía de siempre — así ningún proyecto
-- existente cambia visualmente hasta que alguien elija otro tema.
-- headingFont/bodyFont pueden ser una key curada o "custom:<fontId>"
-- (ver tabla `fonts` más abajo).
alter table projects add column if not exists theme_config jsonb not null default '{}';

-- Brief del proyecto: PDF para el cliente (bucket project-media). Se descarga
-- desde el sitio y el bot de WhatsApp lo manda cuando se lo piden.
alter table projects add column if not exists brief_pdf_url text;

-- ─── Edificios (torres) ─────────────────────────────────────────────
create table if not exists buildings (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  slug text not null,               -- usado en la URL: /edificio/[slug]
  name text not null,
  total_floors int not null default 1,
  amenities_tour jsonb,              -- { initialNodeId, nodes: [...] } — recorrido 360° exclusivo de esta torre
  created_at timestamptz not null default now(),
  unique (project_id, slug)
);

-- Para bases que ya tenían buildings creada antes de que existiera amenities_tour.
alter table buildings add column if not exists amenities_tour jsonb;

-- Foto de portada del edificio (opcional), para el admin y futuros usos en el sitio público.
alter table buildings add column if not exists cover_image text;

-- Grados (0-359, sentido horario) desde el norte real hacia donde apunta
-- yaw=0 del recorrido de este edificio (amenities_tour) — null = todavía
-- sin calibrar, no se muestra indicador de sol en el visor.
alter table buildings add column if not exists tour_orientation_degrees int;

-- ─── Pisos ──────────────────────────────────────────────────────────
create table if not exists floors (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references buildings(id) on delete cascade,
  number int not null,
  label text not null,
  plan_image text,
  unit_dots jsonb not null default '[]',  -- fallback [{unitId,x,y}] para deptos sin polígono
  created_at timestamptz not null default now(),
  unique (building_id, number)
);

-- Vocación del piso — no excluyente de tener unidades (un piso 'amenity'
-- puede igual tener 1-2 unidades, ej. penthouses + terraza compartida):
-- solo determina si el admin lo nagea por "faltan unidades" y cómo se
-- presenta en el sitio público. 'units' (default) es el comportamiento de
-- siempre. floor_kind_description es texto libre para lo que un enum no
-- va a cubrir del todo (ej. "Pileta y solárium").
alter table floors add column if not exists floor_kind text not null default 'units';
alter table floors drop constraint if exists floors_floor_kind_check;
alter table floors add constraint floors_floor_kind_check
  check (floor_kind in ('units', 'amenity', 'offices', 'technical', 'parking', 'other'));
alter table floors add column if not exists floor_kind_description text;

-- Vista por piso (2026-11-24): fotos de lo que se ve desde el piso, una por
-- orientación ([{direction, url}], direction en N/NE/E/SE/S/SO/O/NO), y una
-- panorámica 360° opcional. Ver lib/floor-views.ts.
alter table floors add column if not exists view_photos jsonb not null default '[]'::jsonb;
alter table floors add column if not exists view_panorama text;

-- ─── Unidades / departamentos ───────────────────────────────────────
create table if not exists units (
  id uuid primary key default gen_random_uuid(),
  floor_id uuid not null references floors(id) on delete cascade,
  code text not null,               -- ej. 'A01-01'
  model_name text,
  type text not null,
  total_area numeric,
  inner_area numeric,
  balcony_area numeric not null default 0,
  external_area numeric not null default 0,
  bedrooms int not null default 0,
  bathrooms numeric not null default 1,
  has_service_room boolean not null default false,
  lot_size numeric,                 -- superficie de terreno (m²) — solo aplica a casa
  ceiling_height numeric,           -- altura de techo (m) — solo aplica a casa
  garage_spaces int not null default 0,  -- cantidad de cocheras — solo aplica a casa
  garage_type text check (garage_type is null or garage_type in ('cubierta', 'descubierta')),
  living_rooms int not null default 1,   -- cantidad de livings — solo aplica a casa
  kitchens int not null default 1,       -- cantidad de cocinas — solo aplica a casa
  other_rooms_count int not null default 0,   -- otros ambientes (lavadero, depósito, etc.) — solo casa
  other_rooms_description text,               -- detalle libre de esos otros ambientes
  hoa_fee numeric,                  -- expensas mensuales — solo aplica a casa en barrio privado
  floors_count int not null default 1, -- cantidad de plantas de la casa
  price numeric,
  currency text not null default 'USD',
  status text not null default 'available' check (status in ('available', 'reserved', 'sold')),
  orientation text,
  interior_image_url text,
  gallery_images text[] not null default '{}',
  floor_plan_3d_url text,
  plan_3d_url text,
  technical_plan_url text,
  room_plan_image text,
  polygon jsonb,                    -- [{x,y}, ...] en % sobre floors.plan_image
  rooms jsonb,                      -- [{id,name,polygon,tourNodeId}, ...] de la planta baja/única
  levels jsonb,                     -- [{id,label,planImage,plan3dImage,rooms}, ...] plantas 2+ de una casa
  parking_spots jsonb not null default '[]'::jsonb, -- [{floorId,label,polygon}, ...] cocheras marcadas en el plano del piso de cocheras
  tour_image_url text,
  tour_data jsonb,                  -- { initialNodeId, nodes: [...] }
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (floor_id, code)
);

-- Para bases que ya tenían units creada antes de que existiera la columna
-- currency (el CREATE TABLE de arriba no la agrega retroactivamente) — el
-- default 'USD' se aplica también a las filas existentes.
alter table units add column if not exists currency text not null default 'USD';

-- Campos agregados para la carga de casa (lote/cochera/plantas) — mismo
-- motivo que currency arriba: bases ya creadas no los reciben del CREATE
-- TABLE, así que se agregan acá de forma retroactiva e idempotente.
alter table units add column if not exists lot_size numeric;
alter table units add column if not exists has_garage boolean not null default false;
alter table units add column if not exists hoa_fee numeric;
alter table units add column if not exists floors_count int not null default 1;
alter table units add column if not exists levels jsonb;

-- Rediseño de la sección "Datos" de una casa: altura de techo, cochera con
-- cantidad+tipo (reemplaza el booleano has_garage) y desglose de ambientes
-- (antes solo dormitorios/baños). has_garage se migra a garage_spaces/
-- garage_type y se elimina — no queda ningún lugar del código que siga
-- leyéndolo.
alter table units add column if not exists ceiling_height numeric;
alter table units add column if not exists garage_spaces int not null default 0;
alter table units add column if not exists garage_type text check (garage_type is null or garage_type in ('cubierta', 'descubierta'));
alter table units add column if not exists living_rooms int not null default 1;
alter table units add column if not exists kitchens int not null default 1;
alter table units add column if not exists other_rooms_count int not null default 0;
alter table units add column if not exists other_rooms_description text;

update units set garage_spaces = 1, garage_type = 'cubierta' where has_garage and garage_spaces = 0;
alter table units drop column if exists has_garage;

-- 2ª pasada de "Datos" de una casa: cochera desglosada en cubiertas +
-- descubiertas (permite el caso mixto), estado/antigüedad, y una lista
-- libre de comodidades (pileta, quincho, losa radiante, amoblada, apto
-- crédito, …). garage_spaces/garage_type se mantienen sincronizados (suma
-- y tipo derivado) para los lectores viejos.
alter table units add column if not exists garage_covered int not null default 0;
alter table units add column if not exists garage_uncovered int not null default 0;
alter table units add column if not exists condition text
  check (condition is null or condition in ('a_estrenar', 'en_construccion', 'en_pozo', 'usada'));
alter table units add column if not exists features text[] not null default '{}';

-- Categoría de la unidad: vivienda (default — todas las existentes), local
-- comercial, o cochera que se vende por separado (con precio/estado/código
-- propios y su silueta en el plano del subsuelo). La cochera INCLUIDA con
-- un depto no es una unidad: sigue siendo un parking_spots de ese depto.
alter table units add column if not exists category text not null default 'vivienda'
  check (category in ('vivienda', 'comercial', 'cochera'));

-- Backfill: la cantidad vieja va toda al tipo que tenía marcado (o a
-- cubierta por defecto si no había tipo).
update units set garage_covered = garage_spaces
  where garage_spaces > 0 and coalesce(garage_type, 'cubierta') = 'cubierta' and garage_covered = 0 and garage_uncovered = 0;
update units set garage_uncovered = garage_spaces
  where garage_spaces > 0 and garage_type = 'descubierta' and garage_covered = 0 and garage_uncovered = 0;

-- Cochera marcada sobre el plano del piso de cocheras: qué espacio le toca
-- a cada depto. No reemplaza a garage_spaces/garage_covered/garage_uncovered
-- (esos son contadores) — esto es *cuál* es el espacio y *en qué piso* está.
-- Es una lista porque un depto puede tener más de una cochera, y cada
-- elemento apunta a un piso distinto del de la unidad (la cochera del 7B
-- está dibujada sobre el plano del subsuelo):
--   [{ "floorId": "<uuid de floors>", "label": "C-12",
--      "polygon": [{"x":12.5,"y":40.1}, ...] }, ...]
-- x/y en % sobre floors.plan_image de ese piso — mismas coordenadas que
-- units.polygon y units.rooms.
alter table units add column if not exists parking_spots jsonb not null default '[]'::jsonb;

-- ─── Vistas aéreas (carrusel) ───────────────────────────────────────
create table if not exists aerial_slides (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  image_url text not null, -- se usa siempre como poster/fallback, incluso si hay video
  video_url text, -- opcional — si está, se reproduce en loop en vez de mostrar la foto fija
  label text not null,
  sort_order int not null default 0
);

-- Para bases que ya tenían aerial_slides creada antes de que existiera video_url.
alter table aerial_slides add column if not exists video_url text;
-- Foto aparte para el celular (vertical, opcional). En el celular parado la
-- fachada ocupa la pantalla y la foto horizontal se recorta: con esta, el
-- celular baja la vertical y usa sus propias siluetas (aerial_hotspots con
-- variant = 'mobile').
alter table aerial_slides add column if not exists mobile_image_url text;

create table if not exists aerial_hotspots (
  id uuid primary key default gen_random_uuid(),
  slide_id uuid not null references aerial_slides(id) on delete cascade,
  building_id uuid not null references buildings(id) on delete cascade,
  x numeric not null,
  y numeric not null,
  polygon jsonb -- [{x,y}, ...] en % sobre la imagen del slide — silueta de la torre (opcional, si no está se usa el punto x/y)
);

-- Para bases que ya tenían aerial_hotspots creada antes de que existiera
-- la columna polygon (el CREATE TABLE de arriba no la agrega retroactivamente).
alter table aerial_hotspots add column if not exists polygon jsonb;

-- Cada torre se marca aparte en la foto de computadora ('desktop', la de
-- siempre) y en la del celular ('mobile', sobre aerial_slides.mobile_image_url):
-- son fotos distintas, así que las siluetas y los pines también.
alter table aerial_hotspots add column if not exists variant text not null default 'desktop';
alter table aerial_hotspots drop constraint if exists aerial_hotspots_variant_check;
alter table aerial_hotspots add constraint aerial_hotspots_variant_check check (variant in ('desktop', 'mobile'));

-- ─── Amenities (pileta, gym, SUM, etc.) ──────────────────────────────
-- building_id nulo = amenity de todo el complejo; con valor = exclusiva
-- de esa torre. tour_node_id apunta a un nodo dentro del recorrido que
-- corresponda (common_areas_tour del proyecto si building_id es nulo,
-- o amenities_tour de esa torre si no) — se resuelve en la app, no acá.
create table if not exists amenities (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  building_id uuid references buildings(id) on delete cascade,
  name text not null,
  description text,
  images text[] not null default '{}',
  tour_node_id text,
  tour_3d_url text,
  sort_order int not null default 0,
  visible boolean not null default true,
  created_at timestamptz not null default now()
);

-- Para bases que ya tenían amenities creada antes de que existiera la
-- columna tour_3d_url (el CREATE TABLE de arriba no la agrega retroactivamente).
alter table amenities add column if not exists tour_3d_url text;
-- Idem para "visible" — antes la única señal de oculta era implícita
-- (sin fotos no se mostraba en la landing).
alter table amenities add column if not exists visible boolean not null default true;
-- Categoría libre (ej. "Aire libre", "Bienestar", "Social") para agrupar y
-- filtrar amenities en la página pública — ver lib/amenities.ts para las
-- sugeridas. Sin catálogo fijo en la base: cada proyecto puede necesitar
-- categorías distintas, y no vale la pena migrar un check constraint cada
-- vez que se suma una.
alter table amenities add column if not exists category text;
-- Specs libres clave/valor (ej. SUPERFICIE → "240 m²", HORARIO → "7 a 22 h").
-- Cada amenity tiene datos distintos (una pileta tiene temporada, un
-- gimnasio tiene equipamiento) — por eso es una lista libre y no columnas
-- fijas por atributo.
alter table amenities add column if not exists specs jsonb not null default '[]';
-- Dónde está dentro del edificio/complejo, en texto libre (ej. "Piso 9 ·
-- rooftop", "Subsuelo 1") — libre porque las amenities de todo el complejo
-- no tienen un piso de una torre al cual apuntar.
alter table amenities add column if not exists location text;
-- Ubicación en el plano de un piso (explorador de la torre): a qué piso
-- pertenece, su pin y su silueta, en % sobre el plan_image de ese piso —
-- mismo sistema de coordenadas que units.polygon / floors.unit_dots. El
-- piso puede ser de cualquier torre del proyecto, aunque la amenity sea de
-- todo el complejo (ej. un cowork en el piso 5 de la Torre B).
alter table amenities add column if not exists floor_id uuid references floors(id) on delete set null;
alter table amenities add column if not exists pin jsonb;       -- { x, y } — null = centro del polígono
alter table amenities add column if not exists polygon jsonb;   -- [{ x, y }, ...] — null = sin silueta
create index if not exists idx_amenities_floor on amenities(floor_id);

-- ─── Puntos de interés (colegios, salud, comercios, etc.) ────────────
-- Georreferencian el entorno del proyecto para la sección de Ubicación.
create table if not exists points_of_interest (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  category text not null default 'otro' check (category in ('colegio', 'salud', 'comercio', 'transporte', 'entretenimiento', 'otro')),
  description text,
  distance_label text,              -- ej. "5 min caminando"
  image text,
  latitude numeric,
  longitude numeric,
  walk_minutes  int,                -- tiempo caminando (calculado via Distance Matrix)
  drive_minutes int,                -- tiempo en auto
  bike_minutes  int,                -- tiempo en bicicleta
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- Para bases que ya tenían points_of_interest sin columnas de tiempo.
alter table points_of_interest add column if not exists walk_minutes  int;
alter table points_of_interest add column if not exists drive_minutes int;
alter table points_of_interest add column if not exists bike_minutes  int;

-- ─── Leads (antes vivía en data/db.json, migrado a Supabase) ─────────
-- unit_id queda sin usar desde el sitio público: el Unit.id que
-- maneja el front es el código legible (ej. "N01-07"), no el uuid
-- real de la fila — se guarda como texto libre en unit_name en su lugar.
create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete set null,
  unit_id uuid references units(id) on delete set null,
  unit_name text,
  name text,
  email text,
  phone text,
  method text,
  message text,
  source text,
  status text not null default 'nuevo',
  created_at timestamptz not null default now()
);

-- Para bases que ya tenían leads creada antes de que existieran estas columnas.
alter table leads add column if not exists unit_name text;
alter table leads add column if not exists source text;
alter table leads add column if not exists status text not null default 'nuevo';
-- Para el rate-limit por IP del form público (ver app/api/leads/route.ts)
-- — es el único endpoint de escritura pública sin usuario logueado, así
-- que no puede contar por user_id como comments/posts/messages.
alter table leads add column if not exists ip_address text;

-- ─── Configuración de la calculadora hipotecaria ────────────────────
create table if not exists calculator_settings (
  project_id uuid primary key references projects(id) on delete cascade,
  interest_rate numeric not null default 5.5,
  max_years int not null default 30,
  min_down_payment numeric not null default 20
);

-- ═══════════════════════════════════════════════════════════════════
-- Dominios propios por proyecto (www.torre-del-mar.com → /proyecto/[slug])
-- ═══════════════════════════════════════════════════════════════════
-- Un proyecto puede tener varios (apex + www). El proxy resuelve el Host
-- contra esta tabla (ver lib/project-host.ts) y reescribe a /proyecto/[slug].
-- status: 'pending' (cargado, DNS sin verificar) → 'verified' (Vercel lo ve) →
-- 'active' (sirve el sitio). Solo los 'active' se resuelven.
create table if not exists project_domains (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  hostname text not null unique,
  status text not null default 'pending' check (status in ('pending', 'verified', 'active')),
  vercel_verification jsonb,
  created_at timestamptz not null default now(),
  constraint project_domains_hostname_format
    check (hostname = lower(hostname) and hostname ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')
);
create index if not exists project_domains_project_idx on project_domains(project_id);

alter table project_domains enable row level security;

-- El proxy resuelve el Host como anon, antes de saber quién visita: los
-- dominios activos son públicos (de todos modos están en el DNS).
drop policy if exists "public read active project_domains" on project_domains;
create policy "public read active project_domains" on project_domains for select to anon, authenticated
  using (status = 'active');

drop policy if exists "owner read project_domains" on project_domains;
create policy "owner read project_domains" on project_domains for select to authenticated
  using (exists (select 1 from projects p where p.id = project_domains.project_id and p.owner_id = auth.uid()));

-- Sin policy de escritura a propósito: dar de alta y activar un dominio lo
-- hace el server con service_role, después de verificar contra Vercel. Si el
-- dueño pudiera escribir, podría ponerse 'active' sin haber verificado nada.

-- ─── Comentarios en la ficha de un proyecto ──────────────────────────
-- Cualquier cuenta logueada puede comentar cualquier proyecto público —
-- no hace falta ser el dueño ni tener perfil propio. author_id apunta a
-- auth.users (no a profiles) para que funcione aunque la cuenta nunca
-- haya definido un handle público.
create table if not exists project_comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

alter table project_comments enable row level security;

drop policy if exists "public read comments" on project_comments;
create policy "public read comments" on project_comments for select to anon, authenticated using (true);

-- Sin policy de INSERT para usuarios a propósito: un comentario de proyecto lo crea el servidor con
-- service-role (ver app/api/comments/route.ts), que es donde viven la validación, el sanitizado y el rate
-- limit. Con una policy de insert, cualquiera con la anon key (que viaja en el
-- bundle) podía insertar directo en /rest/v1/project_comments salteándose todo eso. Esta línea
-- también retira la policy en bases donde ya existía.
drop policy if exists "authenticated insert own comments" on project_comments;

-- Borra su propio comentario, o el dueño del proyecto por moderación —
-- dos policies permisivas de delete, se combinan con OR.
drop policy if exists "author delete own comments" on project_comments;
create policy "author delete own comments" on project_comments for delete to authenticated
  using (author_id = auth.uid());

drop policy if exists "owner delete project comments" on project_comments;
create policy "owner delete project comments" on project_comments for delete to authenticated
  using (exists (
    select 1 from projects where projects.id = project_comments.project_id and projects.owner_id = auth.uid()
  ));

create index if not exists idx_project_comments_project on project_comments(project_id, created_at);

-- ═══════════════════════════════════════════════════════════════════
-- Row Level Security
--
-- El sitio público lee con la clave "anon" → solo SELECT en lo que
-- se muestra al público, y solo INSERT en leads (para el formulario
-- de contacto). Las políticas de escritura para el dueño de cada
-- proyecto están un poco más abajo, después de estas de lectura.
-- ═══════════════════════════════════════════════════════════════════

alter table projects enable row level security;
alter table buildings enable row level security;
alter table floors enable row level security;
alter table units enable row level security;
alter table aerial_slides enable row level security;
alter table aerial_hotspots enable row level security;
alter table amenities enable row level security;
alter table points_of_interest enable row level security;
alter table leads enable row level security;
alter table calculator_settings enable row level security;

-- Lectura pública del contenido de un proyecto.
--
-- El filtro de "publicado" vivía sólo en la aplicación (getPublicProjectBySlug),
-- y la anon key viaja en el bundle del navegador: con un curl se podía leer un
-- proyecto en borrador — precios y disponibilidad de un lanzamiento que todavía
-- no salió. Acá la condición baja a la base, que es donde no se puede esquivar.
-- Es el mismo criterio que ya usaba bim_models más abajo.
--
-- El dueño sigue viendo lo suyo aunque esté sin publicar: de eso vive el modo
-- borrador y el preview del admin.
--
-- Desde "Roles de proyecto" (bloque del final del archivo) los miembros
-- aceptados también ven el borrador, pero no por estas políticas: ese bloque
-- suma "members read projects" (aparte, solo "to authenticated", porque
-- project_role_rank no se puede ejecutar como anon) y las "owner write …"
-- por rango ya les dan lectura de las tablas hijas. Estas "public read …" no
-- se tocan.

drop policy if exists "public read projects" on projects;
create policy "public read projects" on projects for select to anon, authenticated
  using (published or owner_id = auth.uid());

-- Las tablas de abajo no tienen estado propio de publicación: heredan el del
-- proyecto al que cuelgan. El exists() sube por las FKs, que están indexadas
-- (idx_buildings_project, idx_floors_building, idx_units_floor).

drop policy if exists "public read buildings" on buildings;
create policy "public read buildings" on buildings for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = buildings.project_id and (p.published or p.owner_id = auth.uid())
  ));

drop policy if exists "public read floors" on floors;
create policy "public read floors" on floors for select to anon, authenticated
  using (exists (
    select 1 from buildings b join projects p on p.id = b.project_id
    where b.id = floors.building_id and (p.published or p.owner_id = auth.uid())
  ));

drop policy if exists "public read units" on units;
create policy "public read units" on units for select to anon, authenticated
  using (exists (
    select 1 from floors f
      join buildings b on b.id = f.building_id
      join projects p on p.id = b.project_id
    where f.id = units.floor_id and (p.published or p.owner_id = auth.uid())
  ));

drop policy if exists "public read aerial_slides" on aerial_slides;
create policy "public read aerial_slides" on aerial_slides for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = aerial_slides.project_id and (p.published or p.owner_id = auth.uid())
  ));

drop policy if exists "public read aerial_hotspots" on aerial_hotspots;
create policy "public read aerial_hotspots" on aerial_hotspots for select to anon, authenticated
  using (exists (
    select 1 from aerial_slides s join projects p on p.id = s.project_id
    where s.id = aerial_hotspots.slide_id and (p.published or p.owner_id = auth.uid())
  ));

drop policy if exists "public read amenities" on amenities;
create policy "public read amenities" on amenities for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = amenities.project_id and (p.published or p.owner_id = auth.uid())
  ));

drop policy if exists "public read points_of_interest" on points_of_interest;
create policy "public read points_of_interest" on points_of_interest for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = points_of_interest.project_id and (p.published or p.owner_id = auth.uid())
  ));

drop policy if exists "public read calculator_settings" on calculator_settings;
create policy "public read calculator_settings" on calculator_settings for select to anon, authenticated using (true);

-- Sin policy de INSERT para anon/authenticated a propósito: los leads se
-- crean solo desde POST /api/leads con service-role, que es donde viven la
-- validación, el sanitizado y el rate limit. Con una policy `with check (true)`
-- cualquiera con la anon key (que viaja en el bundle) podría insertar directo
-- en /rest/v1/leads salteándose todo eso. Esta línea también retira la policy
-- en bases donde ya se había creado.
drop policy if exists "public insert leads" on leads;
-- Nota: a propósito NO hay policy de SELECT en leads para "anon" —
-- así nadie puede leer los leads de otros desde el navegador.

-- ═══════════════════════════════════════════════════════════════════
-- RLS de escritura por dueño (Fase 0 — fundación de cuentas)
--
-- Hasta acá, RLS solo distinguía "público" de "nada": todo admin
-- escribía con la service_role key, que ignora estas políticas por
-- completo. A partir de este bloque, si una ruta admin pasa a usar el
-- cliente de sesión (ver lib/supabase/require-project-access.ts), la
-- base RECHAZA sola cualquier intento de tocar un proyecto que no sea
-- del usuario logueado — no depende de que ninguna ruta se acuerde de
-- chequearlo a mano.
--
-- "for all" cubre insert/update/delete/select con la misma condición;
-- para select no resta nada porque ya existe una policy pública
-- permisiva más arriba (las políticas permisivas del mismo comando se
-- combinan con OR, así que "público" sigue ganando para lectura).
--
-- Desde "Roles de proyecto" (bloque del final del archivo) estas
-- políticas se reemplazan, con los mismos nombres, por otras que piden
-- un rango mínimo en vez de ser el dueño. Como ese bloque corre después,
-- es el que manda.
-- ═══════════════════════════════════════════════════════════════════

drop policy if exists "owner write projects" on projects;
create policy "owner write projects" on projects for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "owner write buildings" on buildings;
create policy "owner write buildings" on buildings for all to authenticated
  using (exists (
    select 1 from projects where projects.id = buildings.project_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from projects where projects.id = buildings.project_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "owner write floors" on floors;
create policy "owner write floors" on floors for all to authenticated
  using (exists (
    select 1 from buildings join projects on projects.id = buildings.project_id
    where buildings.id = floors.building_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from buildings join projects on projects.id = buildings.project_id
    where buildings.id = floors.building_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "owner write units" on units;
create policy "owner write units" on units for all to authenticated
  using (exists (
    select 1 from floors
      join buildings on buildings.id = floors.building_id
      join projects on projects.id = buildings.project_id
    where floors.id = units.floor_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from floors
      join buildings on buildings.id = floors.building_id
      join projects on projects.id = buildings.project_id
    where floors.id = units.floor_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "owner write aerial_slides" on aerial_slides;
create policy "owner write aerial_slides" on aerial_slides for all to authenticated
  using (exists (
    select 1 from projects where projects.id = aerial_slides.project_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from projects where projects.id = aerial_slides.project_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "owner write aerial_hotspots" on aerial_hotspots;
create policy "owner write aerial_hotspots" on aerial_hotspots for all to authenticated
  using (exists (
    select 1 from aerial_slides join projects on projects.id = aerial_slides.project_id
    where aerial_slides.id = aerial_hotspots.slide_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from aerial_slides join projects on projects.id = aerial_slides.project_id
    where aerial_slides.id = aerial_hotspots.slide_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "owner write amenities" on amenities;
create policy "owner write amenities" on amenities for all to authenticated
  using (exists (
    select 1 from projects where projects.id = amenities.project_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from projects where projects.id = amenities.project_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "owner write points_of_interest" on points_of_interest;
create policy "owner write points_of_interest" on points_of_interest for all to authenticated
  using (exists (
    select 1 from projects where projects.id = points_of_interest.project_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from projects where projects.id = points_of_interest.project_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "owner write calculator_settings" on calculator_settings;
create policy "owner write calculator_settings" on calculator_settings for all to authenticated
  using (exists (
    select 1 from projects where projects.id = calculator_settings.project_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from projects where projects.id = calculator_settings.project_id and projects.owner_id = auth.uid()
  ));

-- leads es distinto: no tiene policy de SELECT pública a propósito, así
-- que hace falta una de lectura para el dueño además de las de escritura
-- (si no, el día que el panel de leads pase al cliente de sesión, el
-- dueño no vería ninguno de sus propios leads).
drop policy if exists "owner read leads" on leads;
create policy "owner read leads" on leads for select to authenticated
  using (exists (
    select 1 from projects where projects.id = leads.project_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "owner update leads" on leads;
create policy "owner update leads" on leads for update to authenticated
  using (exists (
    select 1 from projects where projects.id = leads.project_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from projects where projects.id = leads.project_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "owner delete leads" on leads;
create policy "owner delete leads" on leads for delete to authenticated
  using (exists (
    select 1 from projects where projects.id = leads.project_id and projects.owner_id = auth.uid()
  ));

-- ═══════════════════════════════════════════════════════════════════
-- Storage — bucket público para planos, panorámicas y fotos
-- (usado por el uploader del admin y por los editores de polígonos/tours)
-- ═══════════════════════════════════════════════════════════════════

-- file_size_limit es el tope DURO (lo aplica Storage sobre el archivo real);
-- los chequeos de peso de las rutas API solo ven lo que declara el cliente.
-- 100MB = el máximo de video de app/api/admin/upload.
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-media', 'project-media', true, 104857600)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

drop policy if exists "public read project-media" on storage.objects;
create policy "public read project-media"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'project-media');

-- Sin policy de escritura para anon/authenticated a propósito: las
-- subidas se hacen siempre desde rutas API del server con la
-- service_role key (ver lib/supabase/admin.ts), igual que el resto
-- de las escrituras de administración.

-- Bucket privado aparte para adjuntos de mensajería directa. A diferencia
-- de project-media (público, pensado para landing pages que cualquiera
-- visita), un adjunto de DM es privado: se sirve siempre por URL firmada
-- de corta duración (ver POST/GET de app/api/conversations/[id]/attachments
-- y app/api/conversations/[id]/messages), nunca por URL pública — por eso
-- no hay policy de "public read" acá, a propósito.
-- 20MB = el máximo de audio/documento de los adjuntos.
insert into storage.buckets (id, name, public, file_size_limit)
values ('message-attachments', 'message-attachments', false, 20971520)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

-- Bucket aparte para piezas BIM (ver bim_models más arriba) — público en
-- lectura como project-media, pero separado porque no lo toca
-- deleteProjectStorageFiles() al borrar un proyecto: una pieza BIM vive
-- en el portfolio del autor y sobrevive al proyecto salvo que el autor
-- elija borrarla también (ver DeleteProjectModal).
-- 50MB = MAX_GEOMETRY_BYTES de lib/bim.ts.
insert into storage.buckets (id, name, public, file_size_limit)
values ('bim-models', 'bim-models', true, 52428800)
on conflict (id) do update set file_size_limit = excluded.file_size_limit;

drop policy if exists "public read bim-models" on storage.objects;
create policy "public read bim-models"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'bim-models');

-- Sin policy de escritura para anon/authenticated a propósito, mismo
-- motivo que project-media: las subidas pasan por rutas del server con
-- la service_role key.

-- ─── Índices útiles ──────────────────────────────────────────────────
create index if not exists idx_buildings_project on buildings(project_id);
create index if not exists idx_floors_building on floors(building_id);
create index if not exists idx_units_floor on units(floor_id);
create index if not exists idx_aerial_slides_project on aerial_slides(project_id);
create index if not exists idx_aerial_hotspots_slide on aerial_hotspots(slide_id);
create index if not exists idx_amenities_project on amenities(project_id);
create index if not exists idx_amenities_building on amenities(building_id);
create index if not exists idx_points_of_interest_project on points_of_interest(project_id);
create index if not exists idx_leads_project on leads(project_id);
create index if not exists idx_projects_owner_portfolio on projects(owner_id, show_in_portfolio);

-- ─── Sistema de Follows ──────────────────────────────────────────────
-- follower_id sigue a following_id.
-- PK compuesta garantiza unicidad y hace el lookup O(1).
-- cascade delete limpia automáticamente si se borra un perfil.
create table if not exists follows (
  follower_id  uuid not null references profiles(id) on delete cascade,
  following_id uuid not null references profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key  (follower_id, following_id),
  check (follower_id <> following_id)
);

create index if not exists follows_following_id_idx on follows(following_id);
create index if not exists follows_follower_id_idx  on follows(follower_id);

alter table follows enable row level security;

drop policy if exists "public read follows" on follows;
create policy "public read follows" on follows for select to anon, authenticated using (true);

drop policy if exists "own write follows" on follows;
create policy "own write follows" on follows for all to authenticated
  using (follower_id = auth.uid())
  with check (follower_id = auth.uid());

-- ─── Notificaciones in-app ───────────────────────────────────────────
-- entity_id apunta a filas de distintas tablas según el type (el post
-- para 'like'/'comment', nada en particular para 'follow') — es
-- polimórfico a propósito, por eso no lleva foreign key.
create table if not exists notifications (
  id           uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references profiles(id) on delete cascade,
  actor_id     uuid not null references profiles(id) on delete cascade,
  type         text not null check (type in ('follow', 'like', 'comment', 'collaboration_invite', 'collaboration_accepted', 'message', 'mention')),
  entity_id    uuid,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists notifications_recipient_idx on notifications(recipient_id, created_at desc);

alter table notifications enable row level security;

-- Sin policy de INSERT para usuarios a propósito: las notificaciones las crea
-- lib/notify.ts con service-role, desde las rutas que ya validaron la acción
-- (seguir, likear, comentar, mensaje, invitación). Con una policy
-- `actor_id = auth.uid()`, cualquier cuenta logueada podía insertar a mano en
-- /rest/v1/notifications y llenarle la bandeja a cualquier otra persona. Esta
-- línea también retira la policy en bases donde ya existía.
drop policy if exists "insert as actor notifications" on notifications;

drop policy if exists "read own notifications" on notifications;
create policy "read own notifications" on notifications for select to authenticated
  using (recipient_id = auth.uid());

drop policy if exists "mark own notifications read" on notifications;
create policy "mark own notifications read" on notifications for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- 'message'/'mention'/'collaboration_invite' se suman recién ahora al type
-- — en una base que ya tenía la tabla creada, el check original de la
-- columna no los incluye todavía y hay que ampliarlo a mano (el create
-- table de arriba es un no-op si la tabla ya existe).
-- Los cuatro últimos son de roles de proyecto (ver el bloque del final).
-- Tienen que estar también acá: si no, al volver a pegar el archivo
-- entero, este add constraint fallaría con las filas que ya los usan.
alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check
  check (type in ('follow', 'like', 'comment', 'collaboration_invite', 'collaboration_accepted', 'message', 'mention',
                  'project_invite', 'project_invite_accepted', 'ownership_transfer', 'ownership_transfer_accepted'));

-- ─── Bloqueos y denuncias ────────────────────────────────────────────
-- Va antes de mensajería porque las policies de conversations/messages
-- de más abajo consultan user_blocks — tiene que existir primero.
--
-- Bloquear a alguien corta mensajería en ambos sentidos (ver policies de
-- conversations/messages) — no es un sistema de "amistad", es
-- unidireccional: A puede bloquear a B sin que B se entere ni pueda
-- desbloquearse a sí mismo.
create table if not exists user_blocks (
  blocker_id uuid not null references profiles(id) on delete cascade,
  blocked_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index if not exists user_blocks_blocked_id_idx on user_blocks(blocked_id);

alter table user_blocks enable row level security;

drop policy if exists "own read blocks" on user_blocks;
create policy "own read blocks" on user_blocks for select to authenticated
  using (blocker_id = auth.uid());

drop policy if exists "own write blocks" on user_blocks;
create policy "own write blocks" on user_blocks for all to authenticated
  using (blocker_id = auth.uid())
  with check (blocker_id = auth.uid());

-- Las policies de conversations/messages más abajo necesitan chequear "¿A
-- bloqueó a B O B bloqueó a A?" — pero la policy "own read blocks" de
-- arriba solo deja ver los bloqueos que ARMASTE vos (blocker_id =
-- auth.uid()), nunca los que te hicieron a vos. Un subquery común hereda
-- el RLS de la tabla que consulta bajo el mismo rol, así que nunca vería
-- "me bloquearon" desde la policy del que manda el mensaje. security
-- definer corre con los privilegios del dueño de la función (bypasea RLS
-- de user_blocks acá adentro) sin exponer las filas en sí — el que llama
-- a esta función solo se entera de un booleano, nunca de quién bloqueó a
-- quién.
create or replace function is_blocked_either_way(user_a uuid, user_b uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from user_blocks
    where (blocker_id = user_a and blocked_id = user_b)
       or (blocker_id = user_b and blocked_id = user_a)
  );
$$;

revoke all on function is_blocked_either_way(uuid, uuid) from public;
grant execute on function is_blocked_either_way(uuid, uuid) to authenticated;

-- entity_type/entity_id son polimórficos igual que notifications.entity_id
-- — hoy solo se reporta desde mensajería (entity_type = 'conversation'),
-- pensado para poder reusarse después (posts, comments) sin migrar de
-- nuevo. Sin policy de select: los reportes los revisa un humano por
-- fuera de la app con la service_role key, no hace falta exponerlos por API.
create table if not exists user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references profiles(id) on delete cascade,
  reported_id uuid not null references profiles(id) on delete cascade,
  entity_type text not null check (entity_type in ('conversation', 'post', 'comment')),
  entity_id uuid,
  reason text not null,
  created_at timestamptz not null default now(),
  check (reporter_id <> reported_id)
);

create index if not exists user_reports_reported_id_idx on user_reports(reported_id, created_at desc);

alter table user_reports enable row level security;

drop policy if exists "insert own reports" on user_reports;
create policy "insert own reports" on user_reports for insert to authenticated
  with check (reporter_id = auth.uid());

-- ─── Mensajería directa ──────────────────────────────────────────────
-- participant_one siempre el uuid menor de los dos (se normaliza al
-- crear la conversación, ver POST /api/conversations) — permite un
-- unique constraint simple y encontrar/crear la conversación entre dos
-- personas sin duplicados ni tener que probar ambos órdenes.
create table if not exists conversations (
  id               uuid primary key default gen_random_uuid(),
  participant_one  uuid not null references profiles(id) on delete cascade,
  participant_two  uuid not null references profiles(id) on delete cascade,
  last_message_at  timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  unique (participant_one, participant_two),
  check (participant_one < participant_two)
);

create index if not exists conversations_participant_one_idx on conversations(participant_one);
create index if not exists conversations_participant_two_idx on conversations(participant_two);

alter table conversations enable row level security;

drop policy if exists "participants read conversations" on conversations;
create policy "participants read conversations" on conversations for select to authenticated
  using (auth.uid() = participant_one or auth.uid() = participant_two);

-- No se puede crear una conversación entre dos personas donde una
-- bloqueó a la otra, en cualquier dirección — defensa en profundidad,
-- la ruta (POST /api/conversations) hace el mismo chequeo antes para
-- devolver un error legible, esto cubre el caso de que algo le pegue
-- directo a la tabla.
-- Sin policy de INSERT para usuarios a propósito: la conversación la crea el
-- servidor con service-role (app/api/conversations/route.ts), que ya verifica que
-- seas uno de los dos y que no haya un bloqueo. Con una policy de insert, cualquiera
-- con la anon key podía crearlas directo en /rest/v1/conversations salteándose el
-- rate limit de la ruta. Esta línea también retira la policy en bases donde existía.
drop policy if exists "participants insert conversations" on conversations;

-- last_message_at se actualiza al mandar un mensaje — cualquiera de los
-- dos participantes necesita poder tocar la fila, no solo quien la creó.
drop policy if exists "participants update conversations" on conversations;
create policy "participants update conversations" on conversations for update to authenticated
  using (auth.uid() = participant_one or auth.uid() = participant_two)
  with check (auth.uid() = participant_one or auth.uid() = participant_two);

-- body nullable a propósito — desde el Sprint 5 un mensaje puede ser solo
-- un post compartido, sin texto propio (ver messages.shared_post_id).
create table if not exists messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references conversations(id) on delete cascade,
  sender_id        uuid not null references profiles(id) on delete cascade,
  body             text,
  read_at          timestamptz,
  created_at       timestamptz not null default now()
);

create index if not exists messages_conversation_idx on messages(conversation_id, created_at desc);

alter table messages enable row level security;

drop policy if exists "participants read messages" on messages;
create policy "participants read messages" on messages for select to authenticated
  using (exists (
    select 1 from conversations c
    where c.id = messages.conversation_id
      and (c.participant_one = auth.uid() or c.participant_two = auth.uid())
  ));

-- Mismo chequeo de bloqueo que el insert de conversations: si ya existía
-- la conversación de antes de que alguno bloqueara al otro, esto igual
-- corta el envío de mensajes nuevos.
-- Sin policy de INSERT para usuarios a propósito: el mensaje lo crea el servidor con
-- service-role (app/api/conversations/[id]/messages/route.ts), que ya verifica que
-- seas participante y que no haya un bloqueo antes de insertar, además de la
-- validación, el sanitizado y el rate limit. Con una policy de insert, cualquiera
-- con la anon key podía mandar mensajes directo en /rest/v1/messages salteándose
-- todo eso. Esta línea también retira la policy en bases donde existía.
drop policy if exists "participants send messages" on messages;

-- Marcar como leído: cualquiera de los dos participantes puede tocar
-- read_at de los mensajes de la conversación (incluye los propios, no
-- hace falta distinguir — marcar tus propios mensajes como leídos no
-- tiene efecto visible en ningún lado).
drop policy if exists "participants mark messages read" on messages;
create policy "participants mark messages read" on messages for update to authenticated
  using (exists (
    select 1 from conversations c
    where c.id = messages.conversation_id
      and (c.participant_one = auth.uid() or c.participant_two = auth.uid())
  ))
  with check (exists (
    select 1 from conversations c
    where c.id = messages.conversation_id
      and (c.participant_one = auth.uid() or c.participant_two = auth.uid())
  ));

-- Enviar un post por mensaje: un mensaje puede ser solo esto, sin texto
-- propio (body queda null) — mismo criterio que posts.shared_post_id.
alter table messages add column if not exists shared_post_id uuid;
alter table messages drop constraint if exists messages_shared_post_id_fkey;
alter table messages add constraint messages_shared_post_id_fkey foreign key (shared_post_id) references posts(id) on delete set null;

-- Adjuntos (foto, archivo o nota de audio): un mensaje puede ser solo
-- esto, igual que shared_post_id — attachment_type distingue cómo
-- renderizarlo en el hilo ('image' | 'audio' | 'file').
alter table messages add column if not exists attachment_url text;
alter table messages add column if not exists attachment_type text;

-- Denormalización del último mensaje en conversations: evita que
-- GET /api/conversations tenga que traer TODO el historial de mensajes
-- del usuario para quedarse con el más reciente de cada conversación —
-- ahora la fila de conversations ya trae el preview armado (se escribe
-- en el mismo update que ya tocaba last_message_at al mandar un mensaje,
-- ver POST de app/api/conversations/[id]/messages/route.ts).
alter table conversations add column if not exists last_message_body text;
alter table conversations add column if not exists last_message_sender_id uuid references profiles(id) on delete set null;

-- Backfill único para conversaciones que ya tenían mensajes antes de que
-- existieran estas columnas — recalcula el preview con el mismo criterio
-- que usa messagePreview() en app/api/conversations/[id]/messages/route.ts.
-- Se vuelve no-op en cuanto toda fila con al menos un mensaje queda
-- backfillada (deja de cumplir "last_message_body is null"); para
-- conversaciones sin mensajes el join de abajo no encuentra nada, así que
-- seguir corriendo esto en cada deploy es barato.
update conversations c set
  last_message_body = lm.preview,
  last_message_sender_id = lm.sender_id
from (
  select distinct on (conversation_id)
    conversation_id, sender_id,
    coalesce(
      nullif(trim(body), ''),
      case attachment_type
        when 'image' then '📷 Foto'
        when 'audio' then '🎙️ Nota de voz'
        when 'file' then '📎 Archivo'
        else null
      end,
      case when shared_post_id is not null then '🔗 Publicación compartida' else null end
    ) as preview
  from messages
  order by conversation_id, created_at desc
) lm
where c.id = lm.conversation_id and c.last_message_body is null;

-- Índices que faltaban para queries que ya corrían en caliente: el
-- chequeo de rate-limit de POST /messages filtra por sender_id +
-- created_at (antes solo existía el índice por conversation_id); el
-- conteo de no leídos filtra conversation_id con read_at is null —
-- índice parcial porque las filas ya leídas (la mayoría, con el tiempo)
-- ni entran en él.
create index if not exists messages_sender_created_idx on messages(sender_id, created_at);
create index if not exists messages_unread_idx on messages(conversation_id) where read_at is null;

-- Suma messages/conversations/notifications a la publicación de Realtime
-- que ya usa presence-context.tsx (la de presencia usa un canal de
-- broadcast, no postgres_changes, así que no tocaba estas tablas antes) —
-- de acá en más los hooks de mensajes/notificaciones escuchan cambios en
-- vivo en vez de hacer polling a intervalo fijo. `alter publication ...
-- add table` no admite "if not exists" en Postgres, así que se guarda con
-- un chequeo contra pg_publication_tables para que sea seguro re-correr
-- este archivo entero de nuevo.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table conversations;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table notifications;
  end if;
end $$;

-- ─── Tipografías propias y temas guardados (cuenta, no proyecto) ────
-- Ambas viven a nivel de cuenta (owner_id) en vez de project_id a
-- propósito: una misma persona puede tener varios proyectos (ver
-- app/api/admin/projects/route.ts), y lo que sube o guarda acá tiene
-- que estar disponible para reusar en cualquiera de ellos, no solo en
-- el que lo creó.
create table if not exists fonts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  file_url text not null,
  format text not null,             -- 'woff2' | 'ttf' | 'otf' | 'woff'
  created_at timestamptz not null default now()
);

alter table fonts enable row level security;

drop policy if exists "owner manage fonts" on fonts;
create policy "owner manage fonts" on fonts for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create table if not exists saved_themes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  config jsonb not null,            -- mismo shape que projects.theme_config
  created_at timestamptz not null default now()
);

alter table saved_themes enable row level security;

drop policy if exists "owner manage saved_themes" on saved_themes;
create policy "owner manage saved_themes" on saved_themes for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- ─── Rate limiting compartido (lib/rate-limit.ts) ───────────────────
-- Contabilidad de infraestructura, no dato de usuario — RLS habilitado
-- sin ninguna policy a propósito, para que ni anon ni authenticated
-- puedan leer/escribir esta tabla bajo ninguna circunstancia; solo el
-- cliente de service-role (que bypasea RLS) la toca, desde
-- lib/rate-limit.ts. `key` es algo tipo "leads:ip:1.2.3.4" o
-- "comments:user:<uuid>" — un prefijo por ruta + el identificador de
-- quien pega el request.
create table if not exists api_rate_limit_hits (
  id bigint generated always as identity primary key,
  key text not null,
  created_at timestamptz not null default now()
);

create index if not exists api_rate_limit_hits_key_idx on api_rate_limit_hits(key, created_at desc);

alter table api_rate_limit_hits enable row level security;

-- Contar e insertar en una sola ida y vuelta, y sin ventana de carrera.
--
-- Antes esto eran dos consultas desde la app (un count y después un insert).
-- Además de costar el doble, entre una y otra se colaban pedidos: dos
-- requests simultáneos leían el mismo count por debajo del límite y ambos
-- pasaban. El advisory lock, que se suelta solo al terminar la transacción,
-- serializa a los que comparten clave — dos claves distintas no se estorban.
--
-- security definer: la llama el cliente de service-role igual, pero así la
-- función no depende de qué permisos tenga quien la invoque sobre la tabla.
create or replace function check_rate_limit(
  p_key text,
  p_window_seconds int,
  p_max int
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  perform pg_advisory_xact_lock(hashtext(p_key));

  select count(*) into v_count
  from api_rate_limit_hits
  where key = p_key
    and created_at >= now() - make_interval(secs => p_window_seconds);

  if v_count >= p_max then
    return false;
  end if;

  insert into api_rate_limit_hits (key) values (p_key);

  -- Limpieza oportunista: sin esto la tabla crece para siempre. No hace
  -- falta que sea exacta, sólo que no se acumule.
  if random() < 0.01 then
    delete from api_rate_limit_hits where created_at < now() - interval '24 hours';
  end if;

  return true;
end;
$$;

revoke all on function check_rate_limit(text, int, int) from public, anon, authenticated;

-- ─── Posts guardados ("Guardados" del feed) ──────────────────────────
create table if not exists saved_posts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  post_id uuid not null references posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (profile_id, post_id)
);

create index if not exists idx_saved_posts_profile on saved_posts(profile_id, created_at desc);

alter table saved_posts enable row level security;

drop policy if exists "own manage saved_posts" on saved_posts;
create policy "own manage saved_posts" on saved_posts for all to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

-- ─── Vistas de perfil ("Vistas hoy" del rail izquierdo) ──────────────
-- Solo se inserta desde el server (cliente admin, ver lib/supabase/admin.ts)
-- al renderizar /portfolio/[handle] — nadie escribe esto desde el
-- navegador, por eso no hay policy de insert para authenticated/anon.
create table if not exists profile_views (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles(id) on delete cascade,
  viewer_id uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_profile_views_profile on profile_views(profile_id, created_at);

alter table profile_views enable row level security;

drop policy if exists "owner read profile_views" on profile_views;
create policy "owner read profile_views" on profile_views for select to authenticated
  using (profile_id = auth.uid());

-- ─── Eventos de la comunidad ("Próximo evento" del rail derecho) ─────
-- Cualquier cuenta con perfil puede publicar un evento (mismo criterio de
-- apertura que publicar un post o acreditar un colaborador) — no existe
-- un rol de "admin de plataforma" separado del dueño de cada proyecto.
create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  location text,
  starts_at timestamptz not null,
  created_by uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_events_starts_at on events(starts_at);

alter table events enable row level security;

drop policy if exists "public read events" on events;
create policy "public read events" on events for select to anon, authenticated using (true);

-- Sin policy de INSERT para usuarios a propósito: un evento lo crea el servidor con
-- service-role (ver app/api/events/route.ts), que es donde viven la validación, el sanitizado y el rate
-- limit. Con una policy de insert, cualquiera con la anon key (que viaja en el
-- bundle) podía insertar directo en /rest/v1/events salteándose todo eso. Esta línea
-- también retira la policy en bases donde ya existía.
-- Editar y borrar lo propio sigue pasando por la sesión del creador.
drop policy if exists "authenticated insert own events" on events;
drop policy if exists "creator manage own events" on events;
drop policy if exists "creator update own events" on events;
create policy "creator update own events" on events for update to authenticated
  using (created_by = auth.uid())
  with check (created_by = auth.uid());
drop policy if exists "creator delete own events" on events;
create policy "creator delete own events" on events for delete to authenticated
  using (created_by = auth.uid());

-- ─── Asistencia a eventos ─────────────────────────────────────────────
create table if not exists event_rsvps (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (event_id, profile_id)
);

create index if not exists idx_event_rsvps_event on event_rsvps(event_id);

alter table event_rsvps enable row level security;

drop policy if exists "public read event_rsvps" on event_rsvps;
create policy "public read event_rsvps" on event_rsvps for select to anon, authenticated using (true);

drop policy if exists "own manage event_rsvps" on event_rsvps;
create policy "own manage event_rsvps" on event_rsvps for all to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

-- ─── Adjuntar un proyecto propio a un post ────────────────────────────
-- "project" = ficha de proyecto genérica; "tour" = mismo proyecto pero
-- resaltando su recorrido 360 (común_areas_tour ya vive en projects, no
-- se duplica acá). on delete set null: si se borra el proyecto, el post
-- queda como texto suelto en vez de desaparecer.
alter table posts add column if not exists shared_project_id uuid;
alter table posts drop constraint if exists posts_shared_project_id_fkey;
alter table posts add constraint posts_shared_project_id_fkey foreign key (shared_project_id) references projects(id) on delete set null;

alter table posts add column if not exists shared_project_kind text;
alter table posts drop constraint if exists posts_shared_project_kind_check;
alter table posts add constraint posts_shared_project_kind_check check (shared_project_kind is null or shared_project_kind in ('project', 'tour'));

-- ─── Encuestas de posts ────────────────────────────────────────────────
-- Una encuesta por post, sin edición posterior — se define al publicar
-- (ver composer del feed) y las opciones quedan fijas.
create table if not exists post_polls (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null unique references posts(id) on delete cascade,
  question text not null,
  created_at timestamptz not null default now()
);

alter table post_polls enable row level security;

drop policy if exists "public read post_polls" on post_polls;
create policy "public read post_polls" on post_polls for select to anon, authenticated using (true);

drop policy if exists "post author write post_polls" on post_polls;
create policy "post author write post_polls" on post_polls for all to authenticated
  using (exists (select 1 from posts where posts.id = post_polls.post_id and posts.author_id = auth.uid()))
  with check (exists (select 1 from posts where posts.id = post_polls.post_id and posts.author_id = auth.uid()));

create table if not exists post_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references post_polls(id) on delete cascade,
  label text not null,
  position int not null default 0
);

alter table post_poll_options enable row level security;

drop policy if exists "public read post_poll_options" on post_poll_options;
create policy "public read post_poll_options" on post_poll_options for select to anon, authenticated using (true);

drop policy if exists "post author write post_poll_options" on post_poll_options;
create policy "post author write post_poll_options" on post_poll_options for all to authenticated
  using (exists (
    select 1 from post_polls join posts on posts.id = post_polls.post_id
    where post_polls.id = post_poll_options.poll_id and posts.author_id = auth.uid()
  ))
  with check (exists (
    select 1 from post_polls join posts on posts.id = post_polls.post_id
    where post_polls.id = post_poll_options.poll_id and posts.author_id = auth.uid()
  ));

create index if not exists idx_post_poll_options_poll on post_poll_options(poll_id, position);

-- Un voto por persona por encuesta — volver a votar cambia el voto (se
-- borra el anterior y se inserta el nuevo, ver /api/posts/[id]/vote) en
-- vez de acumular varios.
create table if not exists post_poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references post_polls(id) on delete cascade,
  option_id uuid not null references post_poll_options(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (poll_id, profile_id)
);

alter table post_poll_votes enable row level security;

drop policy if exists "public read post_poll_votes" on post_poll_votes;
create policy "public read post_poll_votes" on post_poll_votes for select to anon, authenticated using (true);

drop policy if exists "own manage post_poll_votes" on post_poll_votes;
create policy "own manage post_poll_votes" on post_poll_votes for all to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

create index if not exists idx_post_poll_votes_poll on post_poll_votes(poll_id);

-- ─── Modelos BIM (piezas de portfolio) ──────────────────────────────
-- Pertenecen al AUTOR, no al proyecto: un arquitecto muestra su modelo
-- en su perfil aunque no esté cargado como proyecto en la plataforma, y
-- si lo asocia a uno, aparece además en la landing de ese proyecto.
-- project_id es on delete set null a propósito — borrar el proyecto no
-- debe llevarse una pieza del portfolio (ver DeleteProjectModal, que
-- pregunta explícitamente qué hacer).
--
-- Los archivos van al bucket 'bim-models', NO a 'project-media': ese
-- bucket lo vacía deleteProjectStorageFiles() de las URLs que encuentra
-- en las tablas del proyecto al borrarlo, y una pieza BIM tiene que
-- sobrevivir a eso salvo que su autor decida lo contrario. El bucket se
-- crea más abajo, junto con el resto del storage.
--
-- geometry_url / properties_url / source_* / stats quedan nulos hasta la
-- Fase 2 (ingesta del modelo): una pieza puede publicarse solo con
-- imágenes.
--
-- Desde "Roles de proyecto" (bloque del final del archivo) las políticas
-- "project owner …" de bim_models, bim_model_floors y bim_model_units se
-- reemplazan, con los mismos nombres, por otras que piden rango de editor
-- (1) en el proyecto en vez de ser su dueño. Las "public read …" no se
-- tocan.
create table if not exists bim_models (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references projects(id) on delete cascade,
  title          text not null,
  description    text,
  source_format  text check (source_format is null or source_format in ('ifc','glb')),
  source_url     text,
  geometry_url   text,
  properties_url text,
  gallery_images text[] not null default '{}',
  cover_image    text,
  stats          jsonb,
  status         text not null default 'processing'
                 check (status in ('processing','ready','failed')),
  error_message  text,
  is_public      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists idx_bim_models_project on bim_models(project_id);

alter table bim_models enable row level security;

-- Pública: la pieza se ve si está lista, marcada visible, y su proyecto
-- publicado. El dueño del proyecto la ve igual sin publicar (política de
-- abajo) — es previsualización, mismo criterio que ya usa /admin/sitio.
drop policy if exists "public read bim_models" on bim_models;
create policy "public read bim_models" on bim_models for select to anon, authenticated
  using (
    is_public and status = 'ready'
    and exists (select 1 from projects where projects.id = bim_models.project_id and projects.published)
  );

drop policy if exists "project owner read bim_models" on bim_models;
create policy "project owner read bim_models" on bim_models for select to authenticated
  using (exists (
    select 1 from projects where projects.id = bim_models.project_id and projects.owner_id = auth.uid()
  ));

drop policy if exists "project owner write bim_models" on bim_models;
create policy "project owner write bim_models" on bim_models for all to authenticated
  using (exists (
    select 1 from projects where projects.id = bim_models.project_id and projects.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from projects where projects.id = bim_models.project_id and projects.owner_id = auth.uid()
  ));

-- Soporte para modelos BIM múltiples por Planta o Departamento (N a N)
create table if not exists bim_model_floors (
  bim_model_id uuid references bim_models(id) on delete cascade,
  floor_id     uuid references floors(id) on delete cascade,
  primary key (bim_model_id, floor_id)
);
alter table bim_model_floors enable row level security;
drop policy if exists "public read bim_model_floors" on bim_model_floors;
create policy "public read bim_model_floors" on bim_model_floors for select to anon, authenticated using (true);
drop policy if exists "project owner all bim_model_floors" on bim_model_floors;
create policy "project owner all bim_model_floors" on bim_model_floors for all to authenticated
  using (exists (select 1 from bim_models m join projects p on m.project_id = p.id where m.id = bim_model_floors.bim_model_id and p.owner_id = auth.uid()))
  with check (exists (select 1 from bim_models m join projects p on m.project_id = p.id where m.id = bim_model_floors.bim_model_id and p.owner_id = auth.uid()));

create table if not exists bim_model_units (
  bim_model_id uuid references bim_models(id) on delete cascade,
  unit_id      uuid references units(id) on delete cascade,
  primary key (bim_model_id, unit_id)
);
alter table bim_model_units enable row level security;
drop policy if exists "public read bim_model_units" on bim_model_units;
create policy "public read bim_model_units" on bim_model_units for select to anon, authenticated using (true);
drop policy if exists "project owner all bim_model_units" on bim_model_units;
create policy "project owner all bim_model_units" on bim_model_units for all to authenticated
  using (exists (select 1 from bim_models m join projects p on m.project_id = p.id where m.id = bim_model_units.bim_model_id and p.owner_id = auth.uid()))
  with check (exists (select 1 from bim_models m join projects p on m.project_id = p.id where m.id = bim_model_units.bim_model_id and p.owner_id = auth.uid()));

-- ═══ Roles de proyecto ═══════════════════════════════════════════════
-- Hasta acá, solo el dueño (projects.owner_id) podía escribir en un
-- proyecto. Este bloque suma miembros con rol, de menor a mayor:
--   editor (1) < gestor (2) < administrador (3) < dueño (4).
-- Editor carga y edita contenido (BIM incluido); gestor además ve y
-- gestiona leads; administrador además invita y saca miembros, gestiona
-- créditos y publica, despublica o cambia la dirección (slug) del sitio;
-- el dueño además borra el proyecto, decide si aparece en su portfolio y
-- transfiere la propiedad.
--
-- Es una tabla aparte de project_collaborators a propósito: un crédito
-- es una atribución pública (sus filas aceptadas se leen sin login), y un
-- rol es acceso de edición. Mezclarlos dejaría los permisos de cada
-- persona a la vista y haría que aceptar un crédito diera acceso.
--
-- Una sola función, project_role_rank(), resuelve el rango de la cuenta
-- logueada. La usan todas las políticas de este bloque y también la app
-- (por RPC), así no hay dos versiones de "quién puede qué".
--
-- Tres triggers cierran lo que RLS por fila no alcanza a expresar:
--   - guard_project_owner_fields: nadie cambia owner_id (salvo la RPC de
--     transferencia), solo el dueño cambia show_in_portfolio y solo un
--     administrador o el dueño cambia published o slug. Sin esto, la
--     política de update por rango dejaría que un editor se apropie del
--     proyecto o lo publique.
--   - guard_project_members: toda membresía nace "pending" (nadie queda
--     con acceso sin haberlo aceptado), un miembro sin rango de
--     administrador solo puede aceptar o rechazar su propia invitación,
--     nunca subirse el rol, y solo el dueño nombra o cambia
--     administradores.
--   - guard_project_members_delete: solo el dueño saca a un
--     administrador (irse uno mismo siempre se puede). Así el dueño
--     anterior, que queda como administrador tras una transferencia, no
--     puede ser expulsado por otro administrador.
--
-- Borradores: "public read projects" (más arriba) solo deja ver un
-- proyecto sin publicar a su dueño. Un miembro aceptado necesita verlo
-- también (para entrar al panel, y porque un update con returning exige
-- pasar además las políticas de select), así que se suma "members read
-- projects": una política aparte, solo "to authenticated", porque
-- project_role_rank no se puede ejecutar como anon. Las tablas hijas no
-- necesitan nada nuevo: sus "owner write …" por rango son "for all" y ya
-- incluyen la lectura.
--
-- guard_project_members y guard_project_members_delete son security
-- definer: sus chequeos con exists sobre projects ("el dueño no puede
-- ser miembro", "el proyecto todavía existe") no pueden depender de que
-- quien invita o saca vea el proyecto por RLS de lectura. auth.uid() y
-- project_role_rank() dan lo mismo adentro, porque leen el JWT de la
-- sesión (request.jwt.claims), no el rol de Postgres. Al devolver
-- "trigger", no se pueden llamar sueltas (ni por RPC): Postgres solo las
-- ejecuta como trigger.
--
-- La RPC accept_ownership_transfer() activa el flag de sesión
-- app.ownership_transfer (set_config local a la transacción) para que los
-- triggers la dejen pasar. Ninguna ruta lo pone a mano: PostgREST no
-- expone set_config, así que desde el navegador no se puede activar.
--
-- Las reglas sobre administradores (nombrarlos, cambiarlos, sacarlos)
-- las cierran los triggers; el resto de la jerarquía (un administrador
-- invita como máximo a gestor) se valida además en las rutas de la app.
--
-- Las políticas reemplazan a las "owner write …" y "project owner …" de
-- más arriba, conservando sus nombres. Como este bloque corre después, al
-- volver a pegar el archivo entero el estado final es siempre el de acá.
-- Las políticas "public read …" no se tocan.
-- ═══════════════════════════════════════════════════════════════════

-- ─── Miembros del proyecto ───────────────────────────────────────────
-- El dueño NO tiene fila acá: su rango sale de projects.owner_id.
-- user_id → profiles(id), el mismo patrón que
-- project_collaborators.profile_id (profiles.id = auth.users.id): para
-- invitar a alguien se lo busca por su handle.
create table if not exists project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null check (role in ('editor', 'gestor', 'administrador')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  invited_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, user_id)
);

create index if not exists idx_project_members_project on project_members(project_id, status);
create index if not exists idx_project_members_user on project_members(user_id, status);

-- ─── Rango de la cuenta logueada en un proyecto ─────────────────────
-- 4 dueño, 3 administrador, 2 gestor, 1 editor, 0 sin acceso. Solo
-- cuentan las membresías "accepted". Es security definer para que las
-- políticas puedan llamarla sin recursión de RLS: "members read projects"
-- la llama desde una política de projects y la función lee projects;
-- como corre con el dueño de la tabla, esa lectura no pasa por RLS.
-- Las políticas la invocan como (select project_role_rank(...)).
create or replace function project_role_rank(p_project_id uuid) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from projects where id = p_project_id and owner_id = auth.uid()) then 4
    else coalesce((
      select case role when 'administrador' then 3 when 'gestor' then 2 when 'editor' then 1 end
      from project_members
      where project_id = p_project_id and user_id = auth.uid() and status = 'accepted'
    ), 0)
  end
$$;

revoke execute on function project_role_rank(uuid) from public, anon;
grant execute on function project_role_rank(uuid) to authenticated;

-- ─── Transferencias de propiedad ─────────────────────────────────────
-- El dueño la crea y la puede cancelar; to_user la ve y la puede
-- rechazar. Aceptar solo se hace con la RPC accept_ownership_transfer
-- (ninguna política de update deja pasarla a "accepted"). Como mucho
-- una transferencia "pending" por proyecto (índice único parcial).
create table if not exists project_ownership_transfers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  from_user uuid not null references profiles(id),
  to_user uuid not null references profiles(id),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (from_user <> to_user)
);

create unique index if not exists project_ownership_transfers_one_pending
  on project_ownership_transfers(project_id) where status = 'pending';
create index if not exists idx_project_ownership_transfers_to_user
  on project_ownership_transfers(to_user, status);

-- ─── Trigger: owner_id, show_in_portfolio, published y slug ─────────
-- owner_id solo cambia con el flag de la RPC de transferencia (ni
-- siquiera el dueño lo cambia por update directo). show_in_portfolio
-- solo lo cambia el dueño. published y slug (publicar o despublicar el
-- sitio, cambiar su dirección) piden rango de administrador (3) o más:
-- exponer precios en público o romper links compartidos no es "cargar
-- contenido". Con auth.uid() nulo (service role, SQL Editor) se deja
-- pasar porque esas rutas ya validan el rol en la app.
-- errcode 42501 (insufficient_privilege) = el mismo código que un
-- rechazo de RLS, así la app lo trata igual.
create or replace function guard_project_owner_fields() returns trigger
language plpgsql set search_path = public as $$
declare
  v_transfer boolean := coalesce(current_setting('app.ownership_transfer', true), '') = 'on';
begin
  if new.owner_id is distinct from old.owner_id and not v_transfer then
    raise exception 'El dueño de un proyecto solo cambia aceptando una transferencia de propiedad'
      using errcode = '42501';
  end if;

  if new.show_in_portfolio is distinct from old.show_in_portfolio
     and auth.uid() is not null
     and auth.uid() <> old.owner_id
     and not v_transfer then
    raise exception 'Solo el dueño puede mostrar u ocultar el proyecto en su portfolio'
      using errcode = '42501';
  end if;

  -- if anidado: project_role_rank solo se evalúa con un usuario logueado
  -- (anon no tiene execute sobre ella).
  if (new.published is distinct from old.published or new.slug is distinct from old.slug)
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 3 then
      raise exception 'Solo un administrador o el dueño puede publicar, despublicar o cambiar la dirección del proyecto'
        using errcode = '42501';
    end if;
  end if;

  -- Botón de consulta (a dónde van las consultas del sitio): administrador
  -- o más. Sin esto un editor podría mandarse los leads a su número
  -- escribiendo directo con su sesión, salteando el chequeo de la API.
  if (new.contacto_modo is distinct from old.contacto_modo
      or new.contacto_whatsapp_origen is distinct from old.contacto_whatsapp_origen
      or new.contacto_whatsapp_manual is distinct from old.contacto_whatsapp_manual)
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 3 then
      raise exception 'Solo un administrador o el dueño puede cambiar el botón de consulta'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_project_owner_fields on projects;
create trigger guard_project_owner_fields
  before update on projects
  for each row execute function guard_project_owner_fields();

-- ─── Trigger: membresías ─────────────────────────────────────────────
-- Con el flag de transferencia o sin usuario (service role) no toca
-- nada. Si no:
--   - toda fila nueva nace "pending", aunque el insert diga otra cosa, y
--     con invited_by = quien invita (no se puede atribuir a otro);
--   - el dueño no puede tener fila (su rango sale de owner_id);
--   - project_id y user_id no cambian nunca, e invited_by solo cambia al
--     reinvitar;
--   - la propia persona (sin rango de administrador) no cambia su rol y
--     solo pasa su status de "pending" a "accepted" o "declined". Irse
--     del proyecto es borrar su fila, no un update;
--   - otra persona (RLS ya exige rango >= 3) puede cambiar el rol, pero
--     el status solo puede volver a "pending" (reinvitar), nunca
--     aceptarlo en nombre del invitado;
--   - nombrar un administrador (insert con ese rol) o tocar una fila que
--     es o pasa a ser de administrador pide ser el dueño (rango 4);
--   - cualquier otro caso (ej. un administrador tocando su propia fila)
--     se rechaza.
-- security definer (ver la cabecera del bloque): el exists sobre
-- projects no depende de que quien invita vea el proyecto.
create or replace function guard_project_members() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
begin
  if coalesce(current_setting('app.ownership_transfer', true), '') = 'on' or v_uid is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if exists (select 1 from projects where id = new.project_id and owner_id = new.user_id) then
      raise exception 'El dueño del proyecto no puede ser miembro de su propio proyecto'
        using errcode = '42501';
    end if;
    if new.role = 'administrador' and project_role_rank(new.project_id) < 4 then
      raise exception 'Solo el dueño puede nombrar administradores'
        using errcode = '42501';
    end if;
    new.status := 'pending';
    new.invited_by := v_uid;
    return new;
  end if;

  if new.project_id is distinct from old.project_id or new.user_id is distinct from old.user_id then
    raise exception 'Una membresía no puede cambiar de proyecto ni de persona'
      using errcode = '42501';
  end if;

  if v_uid = new.user_id and project_role_rank(new.project_id) < 3 then
    if new.role is distinct from old.role then
      raise exception 'Un miembro no puede cambiar su propio rol'
        using errcode = '42501';
    end if;
    if new.status is distinct from old.status
       and not (old.status = 'pending' and new.status in ('accepted', 'declined')) then
      raise exception 'Solo se puede aceptar o rechazar una invitación pendiente'
        using errcode = '42501';
    end if;
    new.invited_by := old.invited_by;
    return new;
  end if;

  if v_uid <> new.user_id then
    if (old.role = 'administrador' or new.role = 'administrador')
       and project_role_rank(new.project_id) < 4 then
      raise exception 'Solo el dueño puede nombrar o cambiar administradores'
        using errcode = '42501';
    end if;
    if new.status is distinct from old.status and new.status <> 'pending' then
      raise exception 'Solo la persona invitada puede aceptar o rechazar su invitación'
        using errcode = '42501';
    end if;
    -- Reinvitar (volver a "pending") deja como invitante a quien reinvita;
    -- cualquier otro cambio conserva el invitante original.
    if new.status = 'pending' and old.status is distinct from 'pending' then
      new.invited_by := v_uid;
    else
      new.invited_by := old.invited_by;
    end if;
    return new;
  end if;

  raise exception 'Cambio de membresía no permitido'
    using errcode = '42501';
end;
$$;

drop trigger if exists guard_project_members on project_members;
create trigger guard_project_members
  before insert or update on project_members
  for each row execute function guard_project_members();

-- ─── Trigger: sacar miembros ─────────────────────────────────────────
-- Mismo bypass que el de arriba (flag de transferencia o service role).
-- Irse uno mismo siempre se puede; sacar a un administrador, solo el
-- dueño. El exists sobre projects deja pasar el borrado en cascada al
-- borrar el proyecto entero: ahí la fila del proyecto ya no está y
-- project_role_rank no podría reconocer al dueño. Es security definer
-- para que ese exists vea el proyecto aunque esté en borrador y quien
-- borra no lo pueda leer por RLS (si no, daría falso y dejaría a un
-- administrador sacar a otro).
create or replace function guard_project_members_delete() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
begin
  if coalesce(current_setting('app.ownership_transfer', true), '') = 'on' or v_uid is null then
    return old;
  end if;

  if v_uid <> old.user_id
     and old.role = 'administrador'
     and project_role_rank(old.project_id) < 4
     and exists (select 1 from projects where id = old.project_id) then
    raise exception 'Solo el dueño puede sacar a un administrador'
      using errcode = '42501';
  end if;

  return old;
end;
$$;

drop trigger if exists guard_project_members_delete on project_members;
create trigger guard_project_members_delete
  before delete on project_members
  for each row execute function guard_project_members_delete();

-- ─── RPC: aceptar una transferencia de propiedad ────────────────────
-- Todo en una transacción: el nuevo dueño pasa a owner_id, deja de ser
-- miembro (su rango sale de owner_id), el dueño anterior queda como
-- administrador aceptado (no pierde el acceso de golpe), el proyecto
-- sale del portfolio hasta que el nuevo dueño decida mostrarlo y, si el
-- dueño anterior lo tenía como destacado de su portfolio, deja de serlo
-- (ya no es suyo). El flag se apaga antes de salir para no dejar los
-- triggers abiertos el resto de la transacción.
create or replace function accept_ownership_transfer(p_transfer_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_transfer project_ownership_transfers%rowtype;
begin
  select * into v_transfer
  from project_ownership_transfers
  where id = p_transfer_id
  for update;

  if not found then
    raise exception 'La transferencia no existe' using errcode = 'P0002';
  end if;

  if v_transfer.to_user is distinct from auth.uid() then
    raise exception 'La transferencia no es para esta cuenta' using errcode = '42501';
  end if;

  if v_transfer.status <> 'pending' then
    raise exception 'La transferencia ya no está pendiente' using errcode = '55000';
  end if;

  perform 1 from projects
  where id = v_transfer.project_id and owner_id = v_transfer.from_user
  for update;
  if not found then
    raise exception 'Quien inició la transferencia ya no es el dueño del proyecto' using errcode = '55000';
  end if;

  perform set_config('app.ownership_transfer', 'on', true);

  update projects
  set owner_id = v_transfer.to_user,
      show_in_portfolio = false,
      updated_at = now()
  where id = v_transfer.project_id;

  update profiles
  set featured_project_id = null
  where id = v_transfer.from_user and featured_project_id = v_transfer.project_id;

  delete from project_members
  where project_id = v_transfer.project_id and user_id = v_transfer.to_user;

  insert into project_members (project_id, user_id, role, status, invited_by)
  values (v_transfer.project_id, v_transfer.from_user, 'administrador', 'accepted', v_transfer.to_user)
  on conflict (project_id, user_id) do update
    set role = 'administrador', status = 'accepted', updated_at = now();

  update project_ownership_transfers
  set status = 'accepted', updated_at = now()
  where id = v_transfer.id;

  perform set_config('app.ownership_transfer', 'off', true);

  return v_transfer.project_id;
end;
$$;

revoke execute on function accept_ownership_transfer(uuid) from public, anon;
grant execute on function accept_ownership_transfer(uuid) to authenticated;

-- ─── RLS: project_members ────────────────────────────────────────────
-- Cada persona ve sus propias invitaciones; los miembros aceptados ven
-- quién más está. Invitar pide rango >= 3. Update y delete: rango >= 3,
-- o la propia persona (aceptar, rechazar o irse) — los triggers de arriba
-- limitan qué puede cambiar cada uno.
alter table project_members enable row level security;

drop policy if exists "members read project_members" on project_members;
create policy "members read project_members" on project_members for select to authenticated
  using (user_id = auth.uid() or (select project_role_rank(project_members.project_id)) >= 1);

drop policy if exists "admin invite project_members" on project_members;
create policy "admin invite project_members" on project_members for insert to authenticated
  with check ((select project_role_rank(project_members.project_id)) >= 3);

drop policy if exists "admin or self update project_members" on project_members;
create policy "admin or self update project_members" on project_members for update to authenticated
  using ((select project_role_rank(project_members.project_id)) >= 3 or user_id = auth.uid())
  with check ((select project_role_rank(project_members.project_id)) >= 3 or user_id = auth.uid());

drop policy if exists "admin or self delete project_members" on project_members;
create policy "admin or self delete project_members" on project_members for delete to authenticated
  using ((select project_role_rank(project_members.project_id)) >= 3 or user_id = auth.uid());

-- ─── RLS: project_ownership_transfers ────────────────────────────────
-- Sin política de delete: el historial queda. Las dos de update exigen
-- en el "using" que esté pendiente y en el "with check" que la fila siga
-- siendo de quien la toca: las políticas permisivas del mismo comando se
-- combinan con OR por separado (using con using, check con check), así
-- que sin repetir from_user/to_user en el check el destinatario podría
-- "cancelarla" o el dueño "rechazarla". Ninguna deja pasar "accepted".
alter table project_ownership_transfers enable row level security;

drop policy if exists "parties read ownership transfers" on project_ownership_transfers;
create policy "parties read ownership transfers" on project_ownership_transfers for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());

drop policy if exists "owner create ownership transfers" on project_ownership_transfers;
create policy "owner create ownership transfers" on project_ownership_transfers for insert to authenticated
  with check (
    from_user = auth.uid()
    and status = 'pending'
    and exists (
      select 1 from projects
      where projects.id = project_ownership_transfers.project_id and projects.owner_id = auth.uid()
    )
  );

drop policy if exists "owner cancel ownership transfers" on project_ownership_transfers;
create policy "owner cancel ownership transfers" on project_ownership_transfers for update to authenticated
  using (from_user = auth.uid() and status = 'pending')
  with check (from_user = auth.uid() and status = 'cancelled');

drop policy if exists "recipient decline ownership transfers" on project_ownership_transfers;
create policy "recipient decline ownership transfers" on project_ownership_transfers for update to authenticated
  using (to_user = auth.uid() and status = 'pending')
  with check (to_user = auth.uid() and status = 'declined');

-- ─── RLS: projects ───────────────────────────────────────────────────
-- "owner write projects" (for all) se parte en tres: crear sigue siendo
-- para uno mismo, editar pasa a cualquier miembro (rango >= 1; el trigger
-- guard_project_owner_fields protege owner_id, show_in_portfolio,
-- published, slug y el botón de consulta) y borrar sigue siendo solo del dueño.
-- "public read projects" no cambia (borrador: solo el dueño); "members
-- read projects" suma la lectura para los miembros aceptados (ver la
-- cabecera del bloque).
drop policy if exists "owner write projects" on projects;

drop policy if exists "owner insert projects" on projects;
create policy "owner insert projects" on projects for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "member update projects" on projects;
create policy "member update projects" on projects for update to authenticated
  using ((select project_role_rank(projects.id)) >= 1)
  with check ((select project_role_rank(projects.id)) >= 1);

drop policy if exists "owner delete projects" on projects;
create policy "owner delete projects" on projects for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists "members read projects" on projects;
create policy "members read projects" on projects for select to authenticated
  using ((select project_role_rank(projects.id)) >= 1);

-- ─── RLS: contenido (rango >= 1, editor en adelante) ────────────────
drop policy if exists "owner write buildings" on buildings;
create policy "owner write buildings" on buildings for all to authenticated
  using ((select project_role_rank(buildings.project_id)) >= 1)
  with check ((select project_role_rank(buildings.project_id)) >= 1);

drop policy if exists "owner write amenities" on amenities;
create policy "owner write amenities" on amenities for all to authenticated
  using ((select project_role_rank(amenities.project_id)) >= 1)
  with check ((select project_role_rank(amenities.project_id)) >= 1);

drop policy if exists "owner write points_of_interest" on points_of_interest;
create policy "owner write points_of_interest" on points_of_interest for all to authenticated
  using ((select project_role_rank(points_of_interest.project_id)) >= 1)
  with check ((select project_role_rank(points_of_interest.project_id)) >= 1);

drop policy if exists "owner write aerial_slides" on aerial_slides;
create policy "owner write aerial_slides" on aerial_slides for all to authenticated
  using ((select project_role_rank(aerial_slides.project_id)) >= 1)
  with check ((select project_role_rank(aerial_slides.project_id)) >= 1);

drop policy if exists "owner write calculator_settings" on calculator_settings;
create policy "owner write calculator_settings" on calculator_settings for all to authenticated
  using ((select project_role_rank(calculator_settings.project_id)) >= 1)
  with check ((select project_role_rank(calculator_settings.project_id)) >= 1);

-- Las anidadas resuelven el project_id subiendo por las claves foráneas,
-- igual que las políticas que reemplazan.
drop policy if exists "owner write floors" on floors;
create policy "owner write floors" on floors for all to authenticated
  using ((select project_role_rank(
    (select buildings.project_id from buildings where buildings.id = floors.building_id)
  )) >= 1)
  with check ((select project_role_rank(
    (select buildings.project_id from buildings where buildings.id = floors.building_id)
  )) >= 1);

drop policy if exists "owner write units" on units;
create policy "owner write units" on units for all to authenticated
  using ((select project_role_rank(
    (select buildings.project_id
     from floors join buildings on buildings.id = floors.building_id
     where floors.id = units.floor_id)
  )) >= 1)
  with check ((select project_role_rank(
    (select buildings.project_id
     from floors join buildings on buildings.id = floors.building_id
     where floors.id = units.floor_id)
  )) >= 1);

drop policy if exists "owner write aerial_hotspots" on aerial_hotspots;
create policy "owner write aerial_hotspots" on aerial_hotspots for all to authenticated
  using ((select project_role_rank(
    (select aerial_slides.project_id from aerial_slides where aerial_slides.id = aerial_hotspots.slide_id)
  )) >= 1)
  with check ((select project_role_rank(
    (select aerial_slides.project_id from aerial_slides where aerial_slides.id = aerial_hotspots.slide_id)
  )) >= 1);

-- ─── RLS: BIM (rango >= 1, editor en adelante) ──────────────────────
-- Las piezas BIM son contenido del proyecto: las carga cualquier miembro
-- desde editor. La lectura de un miembro va por "project owner read
-- bim_models" (piezas sin publicar o de un borrador); "public read
-- bim_models" no cambia. Las tablas puente suben a bim_models para
-- encontrar el proyecto.
drop policy if exists "project owner read bim_models" on bim_models;
create policy "project owner read bim_models" on bim_models for select to authenticated
  using ((select project_role_rank(bim_models.project_id)) >= 1);

drop policy if exists "project owner write bim_models" on bim_models;
create policy "project owner write bim_models" on bim_models for all to authenticated
  using ((select project_role_rank(bim_models.project_id)) >= 1)
  with check ((select project_role_rank(bim_models.project_id)) >= 1);

drop policy if exists "project owner all bim_model_floors" on bim_model_floors;
create policy "project owner all bim_model_floors" on bim_model_floors for all to authenticated
  using ((select project_role_rank(
    (select bim_models.project_id from bim_models where bim_models.id = bim_model_floors.bim_model_id)
  )) >= 1)
  with check ((select project_role_rank(
    (select bim_models.project_id from bim_models where bim_models.id = bim_model_floors.bim_model_id)
  )) >= 1);

drop policy if exists "project owner all bim_model_units" on bim_model_units;
create policy "project owner all bim_model_units" on bim_model_units for all to authenticated
  using ((select project_role_rank(
    (select bim_models.project_id from bim_models where bim_models.id = bim_model_units.bim_model_id)
  )) >= 1)
  with check ((select project_role_rank(
    (select bim_models.project_id from bim_models where bim_models.id = bim_model_units.bim_model_id)
  )) >= 1);

-- ─── RLS: leads (rango >= 2, gestor en adelante) ────────────────────
-- Son datos personales de compradores: un editor no los ve. El insert
-- público ("public insert leads") no cambia.
drop policy if exists "owner read leads" on leads;
create policy "owner read leads" on leads for select to authenticated
  using ((select project_role_rank(leads.project_id)) >= 2);

drop policy if exists "owner update leads" on leads;
create policy "owner update leads" on leads for update to authenticated
  using ((select project_role_rank(leads.project_id)) >= 2)
  with check ((select project_role_rank(leads.project_id)) >= 2);

drop policy if exists "owner delete leads" on leads;
create policy "owner delete leads" on leads for delete to authenticated
  using ((select project_role_rank(leads.project_id)) >= 2);

-- ─── RLS: créditos y moderación (rango >= 3, administrador en adelante)
-- Las políticas de lectura pública y de respuesta del acreditado de
-- project_collaborators siguen igual.
drop policy if exists "owner manage collaborators" on project_collaborators;
create policy "owner manage collaborators" on project_collaborators for all to authenticated
  using ((select project_role_rank(project_collaborators.project_id)) >= 3)
  with check ((select project_role_rank(project_collaborators.project_id)) >= 3);

drop policy if exists "owner delete project comments" on project_comments;
create policy "owner delete project comments" on project_comments for delete to authenticated
  using ((select project_role_rank(project_comments.project_id)) >= 3);

-- ─── Notificaciones de roles y transferencias ───────────────────────
-- Mismo motivo que el bloque de notificaciones de más arriba: en una base
-- que ya tenía la tabla, hay que ampliar el check a mano. Va repetido acá
-- para que este bloque se pueda pegar solo.
alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check
  check (type in ('follow', 'like', 'comment', 'collaboration_invite', 'collaboration_accepted', 'message', 'mention',
                  'project_invite', 'project_invite_accepted', 'ownership_transfer', 'ownership_transfer_accepted'));

-- ═══════════════════════════════════════════════════════════════════
-- WhatsApp bot por proyecto
-- ═══════════════════════════════════════════════════════════════════
-- Un bot de WhatsApp (puente Baileys/whatsapp-web.js corriendo fuera de
-- Next) por proyecto. El puente escribe con la service_role key; el equipo
-- del proyecto lee/controla desde el panel con su sesión (RLS por rango:
-- va después del bloque "Roles de proyecto" porque usa project_role_rank).
-- Spec: docs/superpowers/specs/2026-11-20-bot-whatsapp-por-proyecto-design.md

create table if not exists wa_bots (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null unique references projects(id) on delete cascade,
  estado            text not null default 'desconectado'
                      check (estado in ('desconectado','esperando_qr','conectado','error')),
  numero            text,
  qr                text,
  qr_at             timestamptz,
  vinculado_at      timestamptz,
  heartbeat_at      timestamptz,
  puente_host       text,
  puente_hasta      timestamptz,
  -- null = nadie puede tomar el bot. Solo lo cambia la service_role (ver
  -- trigger wa_bots_guard_host_permitido más abajo).
  host_permitido    text,
  ultimo_error      text,
  pedido            text check (pedido is null or pedido in ('conectar','desconectar','reiniciar')),
  pedido_at         timestamptz,
  activo            boolean not null default false,
  nombre_bot        text,
  vendedor_nombre   text,
  vendedor_whatsapp text,
  vendedor_user_id  uuid references auth.users(id),
  conocimiento      text,
  criterio_aviso    text,
  mensajes_hoy      int not null default 0,
  mensajes_hoy_fecha date,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists wa_conversaciones (
  id                  uuid primary key default gen_random_uuid(),
  bot_id              uuid not null references wa_bots(id) on delete cascade,
  project_id          uuid not null references projects(id) on delete cascade,
  contacto_numero     text not null,
  -- id serializado de WhatsApp para responder (incluye @lid / @c.us).
  contacto_wid        text,
  contacto_nombre     text,
  creada_post_vinculo boolean not null,
  modo                text not null default 'bot' check (modo in ('bot','humano')),
  humano_hasta        timestamptz,
  avisado_at          timestamptz,
  lead_id             uuid references leads(id) on delete set null,
  resumen             text,
  ultimo_mensaje      text,
  ultimo_mensaje_at   timestamptz,
  ultimo_entrante_at  timestamptz,
  no_leidos           int not null default 0,
  ia_pausada_motivo   text,
  created_at          timestamptz not null default now(),
  unique (bot_id, contacto_numero)
);

-- Calificación que arma la IA del bot al avisar (temperatura, presupuesto,
-- ambientes, plazo, propósito, financiación). La escribe el puente.
alter table leads add column if not exists calificacion jsonb;
-- leads existe desde antes; se enlaza recién ahora que wa_conversaciones existe.
alter table leads add column if not exists wa_conversacion_id uuid
  references wa_conversaciones(id) on delete set null;

create table if not exists wa_mensajes (
  id              uuid primary key default gen_random_uuid(),
  conversacion_id uuid not null references wa_conversaciones(id) on delete cascade,
  wa_id           text unique,
  direccion       text not null check (direccion in ('entrante','saliente')),
  autor           text not null check (autor in ('cliente','bot','vendedor','telefono')),
  tipo            text not null default 'texto'
                    check (tipo in ('texto','imagen','audio','documento','otro')),
  cuerpo          text,
  media_path      text,
  enviado_at      timestamptz not null,
  ack             int,
  created_at      timestamptz not null default now()
);
create index if not exists idx_wa_mensajes_conv on wa_mensajes(conversacion_id, enviado_at);
-- Seguimiento automático: el bot le escribe una vez a quien charló y dejó de
-- responder (configurable por bot; seguimiento_at lo escribe solo el puente).
alter table wa_bots add column if not exists seguimiento_activo boolean not null default false;
alter table wa_bots add column if not exists seguimiento_horas int not null default 72;
do $$ begin
  alter table wa_bots add constraint wa_bots_seguimiento_horas_check check (seguimiento_horas between 24 and 336);
exception when duplicate_object then null; end $$;
alter table wa_conversaciones add column if not exists seguimiento_at timestamptz;

-- Texto de los audios del cliente (lo transcribe el puente si hay servicio configurado).
alter table wa_mensajes add column if not exists transcripcion text;

create table if not exists wa_salida (
  id                uuid primary key default gen_random_uuid(),
  bot_id            uuid not null references wa_bots(id) on delete cascade,
  conversacion_id   uuid references wa_conversaciones(id) on delete cascade,
  destino           text not null,
  cuerpo            text,
  adjunto_url       text,
  origen            text not null check (origen in ('bot','vendedor','aviso')),
  autor_id          uuid,
  estado            text not null default 'pendiente'
                      check (estado in ('pendiente','enviando','enviado','error')),
  intentos          int not null default 0,
  proximo_intento_at timestamptz default now(),
  tomado_at         timestamptz,
  error             text,
  wa_id             text,
  created_at        timestamptz not null default now(),
  enviado_at        timestamptz
);
create index if not exists idx_wa_salida_cola on wa_salida(bot_id, proximo_intento_at)
  where estado in ('pendiente','enviando');

-- Orden lógico en el historial que ve la IA (null = usar enviado_at). Una
-- respuesta del bot lleva el enviado_at del último mensaje del cliente que vio
-- ese turno + 1 ms: así un mensaje del cliente que llegó mientras la IA
-- respondía queda después de la respuesta y dispara un turno más.
alter table wa_mensajes add column if not exists orden_at timestamptz;
alter table wa_salida add column if not exists orden_at timestamptz;

-- Salida de la cola que originó el mensaje (null = entrante o escrito desde el
-- teléfono). Permite deduplicar el historial y no reenviar un ítem 'enviando'
-- colgado que en realidad ya se mandó y se registró.
alter table wa_mensajes add column if not exists salida_id uuid
  references wa_salida(id) on delete set null;
create index if not exists idx_wa_mensajes_salida on wa_mensajes(salida_id)
  where salida_id is not null;

-- Hasta qué mensaje del cliente (su enviado_at) ya evaluó un turno de la IA.
-- La detección de contestadores mira solo lo posterior: un mensaje que ya
-- calló un turno no vuelve a callar los siguientes.
alter table wa_conversaciones add column if not exists ia_visto_hasta timestamptz;

create index if not exists idx_wa_conversaciones_project on wa_conversaciones(project_id, ultimo_mensaje_at desc);
create index if not exists idx_leads_wa_conversacion on leads(wa_conversacion_id);

-- ─── RLS ─────────────────────────────────────────────────────────────
-- El puente usa la service_role key (se saltea RLS). Desde el panel, con la
-- sesión, se usa el mismo rango que el resto del proyecto (project_role_rank,
-- bloque "Roles de proyecto" de más arriba):
--   - conversaciones, mensajes y envíos del vendedor: gestor en adelante
--     (rango >= 2), igual que leads;
--   - configuración del bot, vincular el número y ver el QR (wa_bots):
--     administrador en adelante (rango >= 3).
-- anon no ve nada.
alter table wa_bots enable row level security;
alter table wa_conversaciones enable row level security;
alter table wa_mensajes enable row level security;
alter table wa_salida enable row level security;

-- Proyecto de un bot, sin pasar por la RLS de wa_bots: un gestor no lee
-- wa_bots (es de administrador), pero las políticas de wa_conversaciones y
-- wa_salida necesitan saber a qué proyecto pertenece el bot de la fila.
-- security definer por el mismo motivo que project_role_rank.
-- Solo responde a quien tiene rango de gestor o más en ese proyecto (null para
-- el resto): así no sirve para averiguar el proyecto de un bot ajeno.
create or replace function wa_bot_project_id(p_bot_id uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select project_id from wa_bots
  where id = p_bot_id and project_role_rank(project_id) >= 2
$$;

revoke execute on function wa_bot_project_id(uuid) from public, anon;
grant execute on function wa_bot_project_id(uuid) to authenticated;

drop policy if exists "owner read wa_bots" on wa_bots;
create policy "owner read wa_bots" on wa_bots for select to authenticated
  using ((select project_role_rank(wa_bots.project_id)) >= 3);

-- La API crea el bot con la sesión de un administrador; host_permitido solo
-- puede nacer en null (nadie toma el bot hasta que lo habilite la service_role).
drop policy if exists "owner insert wa_bots" on wa_bots;
create policy "owner insert wa_bots" on wa_bots for insert to authenticated
  with check (
    host_permitido is null
    and (select project_role_rank(wa_bots.project_id)) >= 3
  );

drop policy if exists "owner update wa_bots" on wa_bots;
create policy "owner update wa_bots" on wa_bots for update to authenticated
  using ((select project_role_rank(wa_bots.project_id)) >= 3)
  with check ((select project_role_rank(wa_bots.project_id)) >= 3);

-- host_permitido no es editable desde el panel: solo la service_role (o un
-- rol de admin de la base, p. ej. el SQL Editor) puede cambiarlo.
-- No se usa auth.role(): en versiones nuevas de Supabase puede no estar
-- disponible; se lee el claim "role" del JWT desde los dos GUC posibles
-- (request.jwt.claim.role, formato viejo, y request.jwt.claims, JSON).
create or replace function wa_bots_guard_host_permitido() returns trigger
language plpgsql as $$
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
     ) is distinct from 'service_role'
     and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    -- Estado del vínculo y del puente: solo lo escribe el puente (service_role).
    -- pedido/pedido_at y la configuración siguen siendo editables por el dueño.
    if tg_op = 'UPDATE' then
      new.host_permitido := old.host_permitido;
      new.estado := old.estado;
      new.numero := old.numero;
      new.qr := old.qr;
      new.qr_at := old.qr_at;
      new.vinculado_at := old.vinculado_at;
      new.heartbeat_at := old.heartbeat_at;
      new.puente_host := old.puente_host;
      new.puente_hasta := old.puente_hasta;
      new.mensajes_hoy := old.mensajes_hoy;
      new.mensajes_hoy_fecha := old.mensajes_hoy_fecha;
      new.ultimo_error := old.ultimo_error;
    else
      new.host_permitido := null;
      new.estado := 'desconectado';
      new.numero := null;
      new.qr := null;
      new.qr_at := null;
      new.vinculado_at := null;
      new.heartbeat_at := null;
      new.puente_host := null;
      new.puente_hasta := null;
      new.mensajes_hoy := 0;
      new.mensajes_hoy_fecha := null;
      new.ultimo_error := null;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists wa_bots_guard_host_permitido on wa_bots;
create trigger wa_bots_guard_host_permitido
  before insert or update on wa_bots
  for each row execute function wa_bots_guard_host_permitido();

drop policy if exists "owner read wa_conversaciones" on wa_conversaciones;
create policy "owner read wa_conversaciones" on wa_conversaciones for select to authenticated
  using ((select project_role_rank(wa_conversaciones.project_id)) >= 2);

-- El bot y el lead de la conversación tienen que ser del mismo proyecto que
-- la conversación (un gestor no puede colgarla de otro bot ni de otro lead).
drop policy if exists "owner update wa_conversaciones" on wa_conversaciones;
create policy "owner update wa_conversaciones" on wa_conversaciones for update to authenticated
  using ((select project_role_rank(wa_conversaciones.project_id)) >= 2)
  with check (
    (select project_role_rank(wa_conversaciones.project_id)) >= 2
    and wa_bot_project_id(wa_conversaciones.bot_id) = wa_conversaciones.project_id
    and (lead_id is null or exists (select 1 from leads l where l.id = wa_conversaciones.lead_id and l.project_id = wa_conversaciones.project_id))
  );

-- La política de update deja escribir la fila entera, pero desde el panel
-- solo se toma o devuelve el chat (modo, humano_hasta) y se marca leído
-- (no_leidos). Sin esto un gestor, por PostgREST directo, podría cambiar
-- contacto_wid/contacto_numero y la política de insert de wa_salida le
-- dejaría escribirle desde el número del proyecto a cualquiera. Para todo
-- rol que no sea la service_role (el puente), cualquier otra columna vuelve
-- a su valor anterior — también las que se agreguen más adelante: la lista
-- es de lo permitido, no de lo prohibido. Misma detección de rol que
-- wa_bots_guard_host_permitido.
create or replace function wa_conversaciones_guard_panel() returns trigger
language plpgsql as $$
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
     ) is distinct from 'service_role'
     and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    new := jsonb_populate_record(old, jsonb_build_object(
      'modo', new.modo,
      'humano_hasta', new.humano_hasta,
      'no_leidos', new.no_leidos
    ));
  end if;
  return new;
end $$;

drop trigger if exists wa_conversaciones_guard_panel on wa_conversaciones;
create trigger wa_conversaciones_guard_panel
  before update on wa_conversaciones
  for each row execute function wa_conversaciones_guard_panel();

drop policy if exists "owner read wa_mensajes" on wa_mensajes;
create policy "owner read wa_mensajes" on wa_mensajes for select to authenticated
  using ((select project_role_rank(
    (select c.project_id from wa_conversaciones c where c.id = wa_mensajes.conversacion_id)
  )) >= 2);

drop policy if exists "owner read wa_salida" on wa_salida;
create policy "owner read wa_salida" on wa_salida for select to authenticated
  using ((select project_role_rank(wa_bot_project_id(wa_salida.bot_id))) >= 2);

-- Desde el panel solo se pueden encolar mensajes escritos por uno mismo
-- ('vendedor'), dentro de una conversación existente y al contacto de esa
-- conversación: el bot nunca le escribe primero a nadie. Los del bot y los
-- avisos los encola el servidor con la service_role.
drop policy if exists "owner insert wa_salida" on wa_salida;
create policy "owner insert wa_salida" on wa_salida for insert to authenticated
  with check (
    origen = 'vendedor'
    and autor_id = auth.uid()
    and adjunto_url is null
    and char_length(cuerpo) between 1 and 4000
    and conversacion_id is not null
    and exists (
      select 1 from wa_conversaciones c
      where c.id = wa_salida.conversacion_id
        and c.bot_id = wa_salida.bot_id
        and wa_salida.destino = coalesce(c.contacto_wid, c.contacto_numero)
    )
    and (select project_role_rank(wa_bot_project_id(wa_salida.bot_id))) >= 2
  );

-- ─── Bucket de medios (privado, URL firmada; mismo patrón que message-attachments) ───
insert into storage.buckets (id, name, public)
values ('wa-medios', 'wa-medios', false)
on conflict (id) do nothing;

-- ─── Realtime ────────────────────────────────────────────────────────
-- Mismo patrón que messages/conversations/notifications: alter publication
-- no admite "if not exists", así que se guarda contra pg_publication_tables.
-- Realtime aplica a cada suscriptor las políticas de select de arriba, así
-- que los eventos le llegan a cualquier miembro con rango suficiente
-- (gestores incluidos para conversaciones y mensajes), no solo al dueño.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wa_bots'
  ) then
    alter publication supabase_realtime add table wa_bots;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wa_conversaciones'
  ) then
    alter publication supabase_realtime add table wa_conversaciones;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wa_mensajes'
  ) then
    alter publication supabase_realtime add table wa_mensajes;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wa_salida'
  ) then
    alter publication supabase_realtime add table wa_salida;
  end if;
end $$;

-- ─── Número público de WhatsApp del proyecto ─────────────────────────
-- Solo devuelve el número si el bot está conectado y el proyecto publicado,
-- así el sitio público puede mostrar el botón sin leer wa_bots (RLS).
create or replace function public_project_whatsapp(p_project_id uuid) returns text
language sql security definer stable
set search_path = public
as $$
  select b.numero
  from wa_bots b
  join projects p on p.id = b.project_id
  where b.project_id = p_project_id
    and b.estado = 'conectado'
    and p.published
$$;
grant execute on function public_project_whatsapp(uuid) to anon, authenticated;

-- ─── Preguntas que el bot no supo responder ──────────────────────────
-- Cuando la IA le dice al cliente "lo consulto con el equipo", anota la
-- pregunta agrupada por tema (tema_clave = tema normalizado). El panel las
-- responde; las respondidas entran a la ficha del bot como preguntas
-- frecuentes. Las escribe el puente (service_role); desde el panel un
-- administrador solo puede responder, cambiar el estado o borrar.
create table if not exists wa_preguntas (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references projects(id) on delete cascade,
  tema             text not null check (char_length(tema) between 1 and 120),
  tema_clave       text not null,
  pregunta         text not null check (char_length(pregunta) between 1 and 1000),
  veces            int not null default 1,
  estado           text not null default 'pendiente'
                     check (estado in ('pendiente','respondida','descartada')),
  respuesta        text check (respuesta is null or char_length(respuesta) <= 2000),
  conversacion_id  uuid references wa_conversaciones(id) on delete set null,
  created_at       timestamptz not null default now(),
  ultima_at        timestamptz not null default now(),
  respondida_at    timestamptz,
  constraint wa_preguntas_respondida_con_texto
    check (estado <> 'respondida' or char_length(btrim(coalesce(respuesta, ''))) > 0)
);
create unique index if not exists idx_wa_preguntas_tema on wa_preguntas(project_id, tema_clave);

alter table wa_preguntas enable row level security;

drop policy if exists "owner read wa_preguntas" on wa_preguntas;
create policy "owner read wa_preguntas" on wa_preguntas for select to authenticated
  using ((select project_role_rank(wa_preguntas.project_id)) >= 3);

drop policy if exists "owner update wa_preguntas" on wa_preguntas;
create policy "owner update wa_preguntas" on wa_preguntas for update to authenticated
  using ((select project_role_rank(wa_preguntas.project_id)) >= 3)
  with check ((select project_role_rank(wa_preguntas.project_id)) >= 3);

drop policy if exists "owner delete wa_preguntas" on wa_preguntas;
create policy "owner delete wa_preguntas" on wa_preguntas for delete to authenticated
  using ((select project_role_rank(wa_preguntas.project_id)) >= 3);

-- Desde el panel solo cambian estado, respuesta y respondida_at (lista de lo
-- permitido, como wa_conversaciones_guard_panel).
create or replace function wa_preguntas_guard_panel() returns trigger
language plpgsql as $$
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
     ) is distinct from 'service_role'
     and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    new := jsonb_populate_record(old, jsonb_build_object(
      'estado', new.estado,
      'respuesta', new.respuesta,
      'respondida_at', new.respondida_at
    ));
  end if;
  return new;
end $$;

drop trigger if exists wa_preguntas_guard_panel on wa_preguntas;
create trigger wa_preguntas_guard_panel
  before update on wa_preguntas
  for each row execute function wa_preguntas_guard_panel();

-- ─── Visitas agendadas por el bot ────────────────────────────────────
-- wa_bots.visitas: la agenda del vendedor (franjas por día, duración,
-- anticipación, lugar; ver lib/whatsapp-bot/visitas.ts). El bot ofrece turnos
-- libres y agenda; el índice único evita dos visitas en el mismo turno. Las
-- crea el puente (service_role); desde el panel un gestor en adelante las ve y
-- cambia el estado o las notas, y un administrador las puede borrar.
alter table wa_bots add column if not exists visitas jsonb;

create table if not exists wa_visitas (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references projects(id) on delete cascade,
  bot_id           uuid references wa_bots(id) on delete set null,
  conversacion_id  uuid references wa_conversaciones(id) on delete set null,
  lead_id          uuid references leads(id) on delete set null,
  inicio           timestamptz not null,
  fin              timestamptz not null,
  nombre           text check (nombre is null or char_length(nombre) <= 120),
  telefono         text,
  notas            text check (notas is null or char_length(notas) <= 2000),
  estado           text not null default 'agendada'
                     check (estado in ('agendada','confirmada','cancelada','realizada','no_vino')),
  created_at       timestamptz not null default now(),
  constraint wa_visitas_rango check (fin > inicio)
);
create unique index if not exists idx_wa_visitas_turno on wa_visitas(project_id, inicio)
  where estado in ('agendada','confirmada');
create index if not exists idx_wa_visitas_proyecto on wa_visitas(project_id, inicio);
create index if not exists idx_wa_visitas_conv on wa_visitas(conversacion_id) where conversacion_id is not null;

alter table wa_visitas enable row level security;

drop policy if exists "team read wa_visitas" on wa_visitas;
create policy "team read wa_visitas" on wa_visitas for select to authenticated
  using ((select project_role_rank(wa_visitas.project_id)) >= 2);

drop policy if exists "team update wa_visitas" on wa_visitas;
create policy "team update wa_visitas" on wa_visitas for update to authenticated
  using ((select project_role_rank(wa_visitas.project_id)) >= 2)
  with check ((select project_role_rank(wa_visitas.project_id)) >= 2);

drop policy if exists "owner delete wa_visitas" on wa_visitas;
create policy "owner delete wa_visitas" on wa_visitas for delete to authenticated
  using ((select project_role_rank(wa_visitas.project_id)) >= 3);

-- Desde el panel solo cambian estado y notas (lista de lo permitido).
create or replace function wa_visitas_guard_panel() returns trigger
language plpgsql as $$
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
     ) is distinct from 'service_role'
     and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    new := jsonb_populate_record(old, jsonb_build_object(
      'estado', new.estado,
      'notas', new.notas
    ));
  end if;
  return new;
end $$;

drop trigger if exists wa_visitas_guard_panel on wa_visitas;
create trigger wa_visitas_guard_panel
  before update on wa_visitas
  for each row execute function wa_visitas_guard_panel();
-- ─── Novedades de obra: compartir al feed y avisar por correo ──────────
-- Una entrada del avance de obra (projects.construction_progress.updates[].id)
-- compartida en el feed. Es un id dentro del JSON, no una FK: la tarjeta lo
-- resuelve del blob al leer el feed.
alter table posts add column if not exists shared_progress_update_id text;
alter table posts drop constraint if exists posts_shared_project_kind_check;
alter table posts add constraint posts_shared_project_kind_check check (shared_project_kind is null or shared_project_kind in ('project', 'tour', 'progress'));

-- Opt-in a recibir por correo las novedades de la obra (casilla apagada por
-- defecto en el formulario) y baja con un clic desde el correo. Los lee y
-- escribe solo el servidor con service-role: leads no tiene policy de INSERT
-- ni de UPDATE para usuarios.
alter table leads add column if not exists wants_updates boolean not null default false;
alter table leads add column if not exists updates_unsubscribed_at timestamptz;

-- ─── Leads: índices para el panel y el bot ───────────────────────────────
-- El panel lista los leads de un proyecto del más nuevo al más viejo y el
-- contador del menú cuenta los posteriores a una fecha: los dos filtran por
-- proyecto y ordenan o comparan por created_at.
create index if not exists idx_leads_project_created on leads(project_id, created_at desc);

-- Últimos 6 dígitos del teléfono, sin separadores: siempre caen dentro del
-- número del abonado, se haya cargado como "+54 9 351…", "0351 15…" o
-- "351…". El bot busca por acá los leads que pueden ser del mismo contacto y
-- después compara el teléfono normalizado en el código (ver phoneTail en
-- lib/lead-columns.ts y candidatosPorTelefono en lib/whatsapp-bot/repo.ts).
-- Antes bajaba todos los leads del proyecto en cada aviso.
alter table leads add column if not exists phone_tail text
  generated always as (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 6)) stored;
create index if not exists idx_leads_project_phone_tail on leads(project_id, phone_tail);

-- historial() lee los mensajes salientes de una conversación en cada turno del
-- bot, y la FK con on delete cascade también lo necesita al borrar una.
create index if not exists idx_wa_salida_conversacion on wa_salida(conversacion_id);

-- ─── Uso de la IA del bot ────────────────────────────────────────────────
-- Una fila por turno de la IA (respuesta, seguimiento o prueba del
-- simulador) con los tokens de todas sus llamadas a la API, para saber cuánto
-- cuesta el bot por conversación y si la caché del prompt rinde. La escribe
-- solo el servidor (puente y ruta del simulador, con service-role); la lee la
-- pestaña Métricas, de administrador en adelante, igual que el resto del bot.
create table if not exists wa_uso_ia (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  bot_id uuid references wa_bots(id) on delete set null,
  conversacion_id uuid references wa_conversaciones(id) on delete set null,
  origen text not null check (origen in ('respuesta', 'seguimiento', 'simulador', 'web')),
  modelo text,
  llamadas int not null default 0,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  motivo_sin_respuesta text,
  created_at timestamptz not null default now()
);
create index if not exists idx_wa_uso_ia_project_created on wa_uso_ia(project_id, created_at desc);

alter table wa_uso_ia enable row level security;

drop policy if exists "admin read wa_uso_ia" on wa_uso_ia;
create policy "admin read wa_uso_ia" on wa_uso_ia for select to authenticated
  using ((select project_role_rank(wa_uso_ia.project_id)) >= 3);

-- ═══ Analítica de visitas y canales (2026-11-24) ═══════════════════════
-- Spec: docs/superpowers/specs/2026-11-24-analitica-y-links-de-broker-design.md
-- El sitio público manda eventos a POST /api/track (service-role); el panel
-- los lee con las funciones de abajo (security definer con control de rol propio).
-- El canal se cruza por TEXTO (site_events.ref / leads.ref = project_channels.slug):
-- registrar un link "sin registrar" le asigna solo todo lo pasado.

-- ─── Inmobiliarias y campañas de un proyecto ────────────────────────────
create table if not exists project_channels (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  name text not null,
  slug text not null check (slug = lower(slug) and length(slug) between 1 and 60),
  kind text not null default 'inmobiliaria' check (kind in ('inmobiliaria', 'campaña')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, slug)
);

alter table project_channels enable row level security;

drop policy if exists "gestor read project_channels" on project_channels;
create policy "gestor read project_channels" on project_channels for select to authenticated
  using ((select project_role_rank(project_channels.project_id)) >= 2);

drop policy if exists "gestor insert project_channels" on project_channels;
create policy "gestor insert project_channels" on project_channels for insert to authenticated
  with check ((select project_role_rank(project_channels.project_id)) >= 2);

drop policy if exists "gestor update project_channels" on project_channels;
create policy "gestor update project_channels" on project_channels for update to authenticated
  using ((select project_role_rank(project_channels.project_id)) >= 2)
  with check ((select project_role_rank(project_channels.project_id)) >= 2);

-- ─── Eventos del sitio público ──────────────────────────────────────────
-- Sin IP ni datos personales: visitor_id es un uuid aleatorio del navegador.
-- ref = canal ATRIBUIDO al visitante (first-touch, 90 días), no el link de
-- esa llegada puntual.
create table if not exists site_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  visitor_id uuid not null,
  session_id uuid not null,
  type text not null check (type in ('page', 'unit', 'tour', 'brief', 'whatsapp', 'ficha', 'chat')),
  path text,
  unit_id uuid references units(id) on delete set null,
  ref text,
  referrer_host text,
  device text not null default 'desktop' check (device in ('mobile', 'desktop')),
  duration_seconds int check (duration_seconds is null or duration_seconds between 0 and 1800),
  created_at timestamptz not null default now()
);
create index if not exists idx_site_events_project_created on site_events(project_id, created_at);
create index if not exists idx_site_events_project_unit on site_events(project_id, unit_id);
create index if not exists idx_site_events_project_ref on site_events(project_id, ref);

-- Sin policies de insert/update: escribe solo /api/track con service-role.
alter table site_events enable row level security;

drop policy if exists "gestor read site_events" on site_events;
create policy "gestor read site_events" on site_events for select to authenticated
  using ((select project_role_rank(site_events.project_id)) >= 2);

-- ─── Leads: canal y visitante ──────────────────────────────────────────
alter table leads add column if not exists ref text;
alter table leads add column if not exists visitor_id uuid;
create index if not exists idx_leads_project_ref on leads(project_id, ref);

-- ─── Agregados para el panel ────────────────────────────────────────────
-- security definer + UN control explícito de permiso (gestor en adelante):
-- con security invoker la policy de site_events evaluaba project_role_rank
-- en cada fila escaneada y las métricas de un proyecto con muchos eventos se
-- acercaban al timeout. "(select …)" hace que el control corra una sola vez.
-- Sin permiso, las funciones devuelven vacío / ceros.
-- p_since: desde cuándo ('-infinity' = todo). "Consulta web" = lead con
-- visitor_id (formulario del sitio) o clic en WhatsApp; los leads sin
-- visitor_id (bot, cargados a mano, anteriores a esto) van a other_leads.
create or replace function site_metrics_summary(p_project_id uuid, p_since timestamptz)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with ev as (
    select e.visitor_id, e.session_id, e.type, e.device
    from site_events e
    where e.project_id = p_project_id and e.created_at >= p_since
      and (select project_role_rank(p_project_id)) >= 2
  ),
  ld as (
    select l.visitor_id
    from leads l
    where l.project_id = p_project_id and l.created_at >= p_since
      and (select project_role_rank(p_project_id)) >= 2
  ),
  conv as (
    select ev.visitor_id from ev where ev.type = 'whatsapp'
    union
    select ld.visitor_id from ld where ld.visitor_id is not null
  )
  select jsonb_build_object(
    'visitors',          (select count(distinct ev.visitor_id) from ev),
    'sessions',          (select count(distinct ev.session_id) from ev),
    'unit_viewers',      (select count(distinct ev.visitor_id) from ev where ev.type = 'unit'),
    'tour_viewers',      (select count(distinct ev.visitor_id) from ev where ev.type = 'tour'),
    'web_converters',    (select count(*) from conv),
    'web_leads',         (select count(*) from ld where ld.visitor_id is not null),
    'whatsapp_clickers', (select count(distinct ev.visitor_id) from ev where ev.type = 'whatsapp'),
    'other_leads',       (select count(*) from ld where ld.visitor_id is null),
    'mobile_visitors',   (select count(distinct ev.visitor_id) from ev where ev.device = 'mobile'),
    'desktop_visitors',  (select count(distinct ev.visitor_id) from ev where ev.device = 'desktop'),
    'ficha_downloads',   (select count(*) from ev where ev.type = 'ficha')
  )
$$;

-- ─── Ficha PDF por unidad (2026-11-24) ───────────────────────────────────
-- Bases creadas antes: el check de site_events.type no tenía 'ficha'
-- (botón "Descargar ficha" de la unidad). La función de arriba ya suma
-- 'ficha_downloads'; en producción se corre este bloque más el
-- create or replace de site_metrics_summary.
alter table site_events drop constraint if exists site_events_type_check;
alter table site_events add constraint site_events_type_check
  check (type in ('page', 'unit', 'tour', 'brief', 'whatsapp', 'ficha'));

-- Una fila por unidad con al menos una vista o un lead en el período.
create or replace function site_unit_ranking(p_project_id uuid, p_since timestamptz)
returns table(unit_id uuid, code text, building_name text, floor_number int, status text,
              views bigint, viewers bigint, avg_seconds numeric, tours bigint, leads bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  with pu as (
    select u.id, u.code, b.name as building_name, f.number as floor_number, u.status
    from units u
    join floors f on f.id = u.floor_id
    join buildings b on b.id = f.building_id
    where b.project_id = p_project_id
      and (select project_role_rank(p_project_id)) >= 2
  ),
  v as (
    select e.unit_id as uid,
           count(*) filter (where e.type = 'unit') as views,
           count(distinct e.visitor_id) filter (where e.type = 'unit') as viewers,
           round(avg(e.duration_seconds) filter (where e.type = 'unit' and e.duration_seconds is not null)) as avg_seconds,
           count(*) filter (where e.type = 'tour') as tours
    from site_events e
    where e.project_id = p_project_id and e.created_at >= p_since and e.unit_id is not null
    group by e.unit_id
  ),
  l as (
    select ld.unit_id as uid, count(*) as leads
    from leads ld
    where ld.project_id = p_project_id and ld.created_at >= p_since and ld.unit_id is not null
    group by ld.unit_id
  )
  select pu.id, pu.code, pu.building_name, pu.floor_number, pu.status,
         coalesce(v.views, 0), coalesce(v.viewers, 0), v.avg_seconds,
         coalesce(v.tours, 0), coalesce(l.leads, 0)
  from pu
  left join v on v.uid = pu.id
  left join l on l.uid = pu.id
  where v.uid is not null or l.uid is not null
$$;

-- Visitantes del período agrupados por canal atribuido y sitio de origen
-- (el primero no vacío de cada visitante), con cuántos consultaron.
create or replace function site_traffic_sources(p_project_id uuid, p_since timestamptz)
returns table(ref text, referrer_host text, visitors bigint, converters bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  with per_visitor as (
    select e.visitor_id,
           (array_agg(e.ref order by e.created_at) filter (where e.ref is not null))[1] as ref,
           (array_agg(e.referrer_host order by e.created_at) filter (where e.referrer_host is not null))[1] as referrer_host
    from site_events e
    where e.project_id = p_project_id and e.created_at >= p_since
      and (select project_role_rank(p_project_id)) >= 2
    group by e.visitor_id
  ),
  conv as (
    select e.visitor_id from site_events e
    where e.project_id = p_project_id and e.created_at >= p_since and e.type = 'whatsapp'
    union
    select ld.visitor_id from leads ld
    where ld.project_id = p_project_id and ld.created_at >= p_since and ld.visitor_id is not null
  )
  select pv.ref, pv.referrer_host, count(*), count(c.visitor_id)
  from per_visitor pv
  left join conv c on c.visitor_id = pv.visitor_id
  group by pv.ref, pv.referrer_host
$$;

-- Refs con al menos un evento o lead: el slug de esos canales queda bloqueado
-- (cambiarlo rompería links ya repartidos) y "Registrar" sabe si había tráfico.
create or replace function channel_refs_with_traffic(p_project_id uuid)
returns setof text
language sql stable security definer set search_path = public, pg_temp as $$
  select distinct e.ref from site_events e where e.project_id = p_project_id and e.ref is not null
    and (select project_role_rank(p_project_id)) >= 2
  union
  select distinct l.ref from leads l where l.project_id = p_project_id and l.ref is not null
    and (select project_role_rank(p_project_id)) >= 2
$$;

revoke execute on function channel_refs_with_traffic(uuid) from public, anon;
grant execute on function channel_refs_with_traffic(uuid) to authenticated;

revoke execute on function site_metrics_summary(uuid, timestamptz) from public, anon;
revoke execute on function site_unit_ranking(uuid, timestamptz) from public, anon;
revoke execute on function site_traffic_sources(uuid, timestamptz) from public, anon;
grant execute on function site_metrics_summary(uuid, timestamptz) to authenticated;
grant execute on function site_unit_ranking(uuid, timestamptz) to authenticated;
grant execute on function site_traffic_sources(uuid, timestamptz) to authenticated;

-- ─── Backfill: unidad de los leads viejos ───────────────────────────────
-- Antes el formulario guardaba solo el código (unit_name). Se completa
-- unit_id cuando el código coincide con UNA sola unidad del proyecto; los
-- ambiguos (mismo código en dos pisos/edificios) quedan sin unidad.
update leads l
set unit_id = m.unit_id
from (
  select l2.id as lead_id, (array_agg(u.id))[1] as unit_id
  from leads l2
  join buildings b on b.project_id = l2.project_id
  join floors f on f.building_id = b.id
  join units u on u.floor_id = f.id and u.code = l2.unit_name
  where l2.unit_id is null and l2.unit_name is not null
  group by l2.id
  having count(*) = 1
) m
where l.id = m.lead_id;

-- ═══ Planes de pago en pozo (2026-11-24) ════════════════════════════════
-- Spec: docs/superpowers/specs/2026-11-24-calculadora-pozo-design.md
-- Lista de planes que carga la desarrolladora (anticipo + cuotas + refuerzos
-- + saldo a la posesión), validada por /api/settings (lib/financing.ts).
-- Hereda las políticas de calculator_settings: lectura pública, escritura
-- de editor en adelante. Con planes cargados, el sitio los muestra en vez
-- del simulador hipotecario.
alter table calculator_settings add column if not exists financing_plans jsonb not null default '[]'::jsonb;

-- ═══ Simulador de cuotas configurable (2026-12-17) ══════════════════════
-- Spec: docs/superpowers/specs/2026-12-17-cotizador-configurable-design.md
-- Por proyecto: moneda (null = la de cada unidad), tipo de tasa (TNA o TEA),
-- cuotas máximas (reemplaza a max_years, que queda al día para lo que
-- todavía la lea) y anticipo mínimo en % del precio o en monto fijo.
-- /api/settings y el bot leen con select('*'): sin estas columnas siguen
-- andando con los valores de antes.
alter table calculator_settings
  add column if not exists currency text check (currency in ('USD', 'ARS')),
  add column if not exists rate_type text not null default 'TNA' check (rate_type in ('TNA', 'TEA')),
  add column if not exists max_installments int check (max_installments between 1 and 600),
  add column if not exists down_payment_mode text not null default 'pct' check (down_payment_mode in ('pct', 'amount')),
  add column if not exists min_down_payment_amount numeric not null default 0 check (min_down_payment_amount >= 0);
update calculator_settings set max_installments = least(greatest(max_years, 1) * 12, 600) where max_installments is null;

-- ═══ Chat en el sitio (2026-11-24) ══════════════════════════════════════
-- Spec: docs/superpowers/specs/2026-11-24-chat-web-design.md
-- El cerebro del bot de WhatsApp atiende un chat en el sitio público. Las
-- charlas web son filas de wa_conversaciones con canal 'web' y un token
-- secreto; las escribe solo la ruta /api/chat (service-role). El puente de
-- WhatsApp nunca las toca. El interruptor es wa_bots.chat_web.
alter table wa_bots add column if not exists chat_web boolean not null default false;
alter table wa_conversaciones add column if not exists canal text not null default 'whatsapp';
alter table wa_conversaciones drop constraint if exists wa_conversaciones_canal_check;
alter table wa_conversaciones add constraint wa_conversaciones_canal_check check (canal in ('whatsapp', 'web'));
alter table wa_conversaciones add column if not exists web_token uuid unique;
alter table wa_conversaciones alter column contacto_numero drop not null;
-- Sin número solo las charlas web: una de WhatsApp sin número sería un error del puente.
alter table wa_conversaciones drop constraint if exists wa_conversaciones_numero_check;
alter table wa_conversaciones add constraint wa_conversaciones_numero_check
  check (canal = 'web' or contacto_numero is not null);
-- web_token guarda la huella (sha-256) del token del navegador, no el token:
-- leer la tabla (panel, Realtime) no permite escribir como el comprador.
alter table wa_uso_ia drop constraint if exists wa_uso_ia_origen_check;
alter table wa_uso_ia add constraint wa_uso_ia_origen_check
  check (origen in ('respuesta', 'seguimiento', 'simulador', 'web'));
alter table site_events drop constraint if exists site_events_type_check;
alter table site_events add constraint site_events_type_check
  check (type in ('page', 'unit', 'tour', 'brief', 'whatsapp', 'ficha', 'chat'));

-- El sitio pregunta si muestra la burbuja sin leer wa_bots (RLS). No mira
-- el estado del WhatsApp: el chat web funciona sin el teléfono vinculado.
create or replace function public_project_chat(p_project_id uuid) returns jsonb
language sql security definer stable
set search_path = public
as $$
  select jsonb_build_object('nombre_bot', b.nombre_bot)
  from wa_bots b
  join projects p on p.id = b.project_id
  where b.project_id = p_project_id
    and b.chat_web
    and p.published
$$;
grant execute on function public_project_chat(uuid) to anon, authenticated;

-- ═══ Sitio en varios idiomas (2026-11-25) ═══════════════════════════════
-- Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md
-- Idiomas activos del sitio público: castellano siempre; 'en' lo activa un
-- administrador ("Sitio en inglés"). Sin 'en', /en da 404.
alter table projects add column if not exists locales text[] not null default '{es}';
alter table projects drop constraint if exists projects_locales_check;
alter table projects add constraint projects_locales_check
  check (locales <@ array['es','en']::text[] and 'es' = any(locales));

-- ═══ Traducciones del contenido (2026-11-30) ═══════════════════════════
-- Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)
-- El texto que carga la desarrolladora, traducido con IA. Una fila por campo
-- (clave estable, ver lib/i18n/contenido/campos.ts) con la huella del
-- castellano del que salió: si el castellano cambia, la traducción deja de
-- aplicarse hasta que se vuelve a traducir. El sitio la lee con la anon key
-- (solo proyectos publicados); corregir es de editor en adelante; la IA
-- escribe con service-role.
create table if not exists content_translations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  locale text not null check (locale in ('en')),
  clave text not null,
  fuente text not null,
  fuente_hash text not null,
  texto text not null,
  editada boolean not null default false,
  revisar boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (project_id, locale, clave)
);
create index if not exists idx_content_translations_project on content_translations(project_id);

alter table content_translations enable row level security;

-- Dos policies de lectura, como projects: anon no puede ejecutar
-- project_role_rank (revocado), y una policy "to anon" que la nombre falla
-- entera para el visitante, aunque el OR no llegue a evaluarla.
drop policy if exists "public read content_translations" on content_translations;
create policy "public read content_translations" on content_translations for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = content_translations.project_id and (p.published or p.owner_id = auth.uid())
  ));

drop policy if exists "members read content_translations" on content_translations;
create policy "members read content_translations" on content_translations for select to authenticated
  using ((select project_role_rank(content_translations.project_id)) >= 1);

drop policy if exists "editor insert content_translations" on content_translations;
create policy "editor insert content_translations" on content_translations for insert to authenticated
  with check ((select project_role_rank(content_translations.project_id)) >= 1);

drop policy if exists "editor update content_translations" on content_translations;
create policy "editor update content_translations" on content_translations for update to authenticated
  using ((select project_role_rank(content_translations.project_id)) >= 1)
  with check ((select project_role_rank(content_translations.project_id)) >= 1);

drop policy if exists "editor delete content_translations" on content_translations;
create policy "editor delete content_translations" on content_translations for delete to authenticated
  using ((select project_role_rank(content_translations.project_id)) >= 1);

-- Candado de las corridas de traducción: una a la vez por proyecto, y una
-- corrida automática que falló no se repite en cada visita (retry_after).
-- Sin policies: solo el servidor (service-role).
create table if not exists content_translation_runs (
  project_id uuid primary key references projects(id) on delete cascade,
  running_until timestamptz not null default now(),
  retry_after timestamptz not null default now(),
  last_error text,
  updated_at timestamptz not null default now()
);
alter table content_translation_runs enable row level security;

-- El uso de la IA al traducir se registra aparte del bot (origen 'traduccion').
alter table wa_uso_ia drop constraint if exists wa_uso_ia_origen_check;
alter table wa_uso_ia add constraint wa_uso_ia_origen_check
  check (origen in ('respuesta', 'seguimiento', 'simulador', 'web', 'traduccion'));

-- Botón de consulta del sitio (Configuración): los botones "Consultar" abren
-- el formulario o WhatsApp directo, al número del bot o a uno cargado a mano.
-- Spec: docs/superpowers/specs/2026-12-02-boton-consulta-whatsapp-design.md
alter table projects add column if not exists contacto_modo text not null default 'formulario';
alter table projects add column if not exists contacto_whatsapp_origen text not null default 'bot';
alter table projects add column if not exists contacto_whatsapp_manual text;
alter table projects drop constraint if exists projects_contacto_modo_check;
alter table projects add constraint projects_contacto_modo_check
  check (contacto_modo in ('formulario', 'whatsapp'));
alter table projects drop constraint if exists projects_contacto_whatsapp_origen_check;
alter table projects add constraint projects_contacto_whatsapp_origen_check
  check (contacto_whatsapp_origen in ('bot', 'manual'));

-- ─── Pines del plano siguen al código de la unidad (2026-12-03) ─────
-- floors.unit_dots guarda cada pin con el CÓDIGO de la unidad ({unitId:
-- code, x, y}). Renombrar una unidad (ficha o asistente guiado) dejaba el
-- pin apuntando al código viejo: el plano público perdía la etiqueta.
-- Este trigger lo mueve al código nuevo en el mismo UPDATE. Si ya había un
-- pin con el código nuevo, era un pin huérfano (el código es único por
-- piso, ninguna unidad lo tenía): se descarta para no duplicar la etiqueta.
-- security definer: el UPDATE de la unidad ya pasó RLS y el trigger solo
-- toca el piso de esa misma unidad.
create or replace function units_rename_floor_dots() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update floors f
     set unit_dots = (
       select coalesce(jsonb_agg(
                case when e.d->>'unitId' = old.code
                     then jsonb_set(e.d, '{unitId}', to_jsonb(new.code))
                     else e.d end
                order by e.ord), '[]'::jsonb)
         from jsonb_array_elements(f.unit_dots) with ordinality as e(d, ord)
        where e.d->>'unitId' is distinct from new.code
     )
   where f.id = new.floor_id
     and f.unit_dots @> jsonb_build_array(jsonb_build_object('unitId', old.code));
  return new;
end;
$$;

drop trigger if exists units_rename_floor_dots on units;
create trigger units_rename_floor_dots
  after update of code on units
  for each row when (old.code is distinct from new.code)
  execute function units_rename_floor_dots();

-- ═══ Empresas y cupo (2026-12-09) ═══════════════════════════════════════
-- Spec: docs/superpowers/specs/2026-12-09-empresas-y-panel-global-design.md
-- Los proyectos pasan a ser de una empresa (companies), no de una persona.
-- Quien entra pide acceso para su empresa; el admin global la aprueba y le
-- fija un cupo de proyectos (max_projects). Cada persona está en una sola
-- empresa (company_members.user_id es único) con un rol que vale para
-- todos los proyectos de la empresa:
--   administrador → 4 (lo que antes era "dueño"), gestor → 2, editor → 1.
-- El rango 3 ya no lo da nadie. Con la empresa "pending" o "blocked" nadie
-- de la empresa tiene rango: el bloqueo se cumple en la base, no solo en
-- la app. Los sitios publicados, los leads y el dominio siguen andando
-- (no dependen del rango); el chat del sitio se apaga (public_project_chat).
--
-- project_role_rank() se reescribe acá y todas las políticas por rango de
-- los bloques anteriores pasan a leer el rol de empresa sin tocarlas una
-- por una. Deja de leer project_members: los miembros por proyecto y las
-- transferencias quedan en su lugar, apagados (FEATURES.perProjectMembers).
-- owner_id queda como "quién lo creó" (portfolio) y deja de dar permisos,
-- salvo en un proyecto sin company_id (base todavía sin migrar, ver
-- supabase/empresas-migracion.sql): ahí el dueño vale 4 y nadie más.
--
-- Las tablas de empresa no tienen ninguna política de escritura: pedir
-- acceso, aprobar, invitar, aceptar, cambiar roles y el cupo los escriben
-- rutas del servidor con service role, después de validar.
--
-- Como el bloque corre último, las políticas y funciones que redefine
-- (mismos nombres que más arriba) quedan con esta versión al volver a
-- pegar el archivo entero.
-- ═══════════════════════════════════════════════════════════════════

-- ─── Empresas ────────────────────────────────────────────────────────
create table if not exists companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'blocked')),
  max_projects int not null default 0 check (max_projects >= 0),
  requested_by uuid references auth.users(id),
  request_note text,
  approved_at timestamptz,
  approved_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists companies_set_updated_at on companies;
create trigger companies_set_updated_at before update on companies
  for each row execute function set_updated_at();

-- Una persona, una empresa: user_id es único en toda la tabla.
create table if not exists company_members (
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  role text not null check (role in ('administrador', 'gestor', 'editor')),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

-- Se invita por mail (el invitado puede no tener cuenta todavía), siempre
-- guardado en minúsculas. Como mucho una invitación pendiente por mail y
-- empresa (índice único parcial).
create table if not exists company_invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  email text not null check (email = lower(email)),
  role text not null check (role in ('administrador', 'gestor', 'editor')),
  invited_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  created_at timestamptz not null default now()
);

create unique index if not exists company_invitations_one_pending
  on company_invitations(company_id, email) where status = 'pending';
create index if not exists idx_company_invitations_email
  on company_invitations(email, status);

-- Personas que al migrar perdieron acceso a proyectos de otra empresa (una
-- persona, una empresa). Solo lectura desde el panel global (service role).
create table if not exists company_migration_conflicts (
  user_id uuid not null,
  project_id uuid not null,
  company_id uuid,
  previous_role text,
  created_at timestamptz not null default now(),
  primary key (user_id, project_id)
);

-- Nullable para poder migrar: el `not null` de projects.company_id lo pone
-- supabase/empresas-migracion.sql cuando todos los proyectos tienen empresa.
-- on delete restrict: una empresa con proyectos no se borra por accidente.
alter table projects add column if not exists company_id uuid references companies(id) on delete restrict;
create index if not exists idx_projects_company on projects(company_id);

-- Fuentes y temas guardados pasan a ser de la empresa (los usa toda la
-- empresa). Los viejos (sin company_id) siguen siendo de su owner_id.
alter table fonts add column if not exists company_id uuid references companies(id) on delete restrict;
create index if not exists idx_fonts_company on fonts(company_id);
alter table saved_themes add column if not exists company_id uuid references companies(id) on delete restrict;
create index if not exists idx_saved_themes_company on saved_themes(company_id);

-- ─── Empresa de la cuenta logueada ───────────────────────────────────
-- security definer: las usan políticas de las propias tablas de empresa
-- (sin esto, leer company_members desde una política de company_members
-- sería recursivo). auth.uid() lee el JWT de la sesión, no el rol de
-- Postgres, así que adentro da lo mismo. Sin sesión devuelven null.
create or replace function my_company_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select company_id from company_members where user_id = auth.uid()
$$;

create or replace function my_company_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from company_members where user_id = auth.uid()
$$;

revoke execute on function my_company_id() from public, anon;
grant execute on function my_company_id() to authenticated;
revoke execute on function my_company_role() from public, anon;
grant execute on function my_company_role() to authenticated;

-- "approved" y nada más. Una empresa inexistente (o null: proyecto sin
-- migrar) no está activa. anon la puede ejecutar: solo dice si un uuid de
-- empresa está aprobado.
create or replace function company_is_active(p_company_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select status = 'approved' from companies where id = p_company_id), false)
$$;

revoke execute on function company_is_active(uuid) from public, anon;
grant execute on function company_is_active(uuid) to anon, authenticated;

-- Lo que el proxy necesita para decidir qué pantalla mostrar:
-- { "state": "approved"|"pending"|"blocked"|"none", "company_id", "role" }.
-- "none" = sin fila en company_members (sin empresa todavía).
create or replace function my_access_state() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select jsonb_build_object('state', c.status, 'company_id', c.id, 'role', m.role)
       from company_members m
       join companies c on c.id = m.company_id
      where m.user_id = auth.uid()),
    jsonb_build_object('state', 'none', 'company_id', null, 'role', null)
  )
$$;

revoke execute on function my_access_state() from public, anon;
grant execute on function my_access_state() to authenticated;

-- ─── Modo soporte del admin global (2026-12-10) ──────────────────────
-- Una sesión de soporte le da al admin global rango 4 en los proyectos de
-- UNA empresa mientras no esté cerrada ni vencida (2 h). La escriben y
-- leen solo las rutas /api/admin/plataforma/soporte con service role (RLS
-- prendida y sin políticas). Queda como registro de quién entró y cuándo.
-- Spec: docs/superpowers/specs/2026-12-10-modo-soporte-design.md
create table if not exists platform_support_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz
);
-- Una sola sesión abierta por persona: dos "Entrar" a la vez no dejan
-- acceso en dos empresas (la ruta cierra la anterior antes de abrir).
drop index if exists idx_support_sessions_open;
create unique index if not exists idx_support_sessions_one_open
  on platform_support_sessions(user_id) where ended_at is null;
alter table platform_support_sessions enable row level security;
-- Además de RLS sin políticas, sin permisos para el navegador.
revoke all on platform_support_sessions from anon, authenticated;
-- Motivo opcional de la sesión (el admin lo escribe al entrar; la ruta lo sanea a 200).
alter table platform_support_sessions add column if not exists reason text;

-- ─── Rango en un proyecto (reescrita) ────────────────────────────────
-- 4 administrador, 2 gestor, 1 editor, 0 nada; solo si la empresa del
-- proyecto está aprobada. Proyecto sin company_id (base sin migrar): el
-- dueño vale 4 y nadie más. Ya no lee project_members. Sigue siendo
-- security definer por lo mismo que antes ("members read projects" la
-- llama desde una política de projects y la función lee projects).
-- Antes que todo, una sesión de soporte abierta para la empresa del
-- proyecto vale 4, aunque la empresa esté pendiente o bloqueada.
create or replace function project_role_rank(p_project_id uuid) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when p.company_id is not null and exists (
        select 1 from platform_support_sessions s
        where s.user_id = auth.uid() and s.company_id = p.company_id
          and s.ended_at is null and s.expires_at > now()
      ) then 4
      when p.company_id is null then
        case when p.owner_id = auth.uid() then 4 else 0 end
      when not company_is_active(p.company_id) then 0
      else coalesce((
        select case m.role when 'administrador' then 4 when 'gestor' then 2 when 'editor' then 1 end
        from company_members m
        where m.company_id = p.company_id and m.user_id = auth.uid()
      ), 0)
    end
    from projects p
    where p.id = p_project_id
  ), 0)
$$;

revoke execute on function project_role_rank(uuid) from public, anon;
grant execute on function project_role_rank(uuid) to authenticated;

-- ─── Pedidos de cupo y notas internas (2026-12-10) ───────────────────
-- Dos tablas del panel de plataforma y del panel de empresa. Las leen y
-- escriben solo las rutas /api/admin con service role (RLS prendida, sin
-- políticas y sin permisos para el navegador), igual que las sesiones de
-- soporte.
-- company_quota_requests: una empresa pide más cupo de proyectos; a lo
-- sumo un pedido pendiente por empresa. company_admin_notes: ficha
-- interna de contacto y notas que solo ve el admin global.
-- Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md
create table if not exists company_quota_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  requested_by uuid references auth.users(id) on delete set null,
  requested_max int not null check (requested_max >= 1),
  note text check (note is null or char_length(note) <= 1000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists idx_company_quota_requests_one_pending
  on company_quota_requests(company_id) where status = 'pending';
alter table company_quota_requests enable row level security;
revoke all on company_quota_requests from anon, authenticated;

create table if not exists company_admin_notes (
  company_id uuid primary key references companies(id) on delete cascade,
  contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  contact_email text check (contact_email is null or char_length(contact_email) <= 200),
  contact_phone text check (contact_phone is null or char_length(contact_phone) <= 50),
  notes text check (notes is null or char_length(notes) <= 4000),
  updated_at timestamptz not null default now()
);
alter table company_admin_notes enable row level security;
revoke all on company_admin_notes from anon, authenticated;

-- ─── Trigger: aprobación y cupo al crear un proyecto ─────────────────
-- Vale para crear y para duplicar (los dos son un insert en projects), y
-- también para inserts con service role: nadie crea proyectos en una
-- empresa sin aprobar o sin cupo. El cupo cuenta todos los proyectos de
-- la empresa, publicados y borradores; bajarlo no borra nada, solo no deja
-- crear más.
--
-- Sin company_id, toma la empresa de quien inserta (la app no lo manda).
-- Corre antes del WITH CHECK de RLS (los BEFORE triggers van primero), así
-- que la política de insert ya ve el company_id completado. Si sigue sin
-- empresa (cuenta sin empresa, o service role sin company_id), se rechaza.
-- Con sesión, un company_id ajeno se rechaza acá mismo (RLS también lo
-- haría): así no se puede usar el trigger para averiguar el estado o el
-- cupo de otra empresa, ni bloquearle la fila.
--
-- Dos creaciones a la vez con una sola plaza libre: el select … for update
-- bloquea la fila de la empresa, así que la segunda espera a que la
-- primera termine y recién ahí cuenta (en read committed cada sentencia
-- del trigger toma una foto nueva y ya ve el proyecto de la primera).
--
-- security definer: el for update y el count no pueden depender de RLS
-- (authenticated no tiene política de update en companies, y el conteo
-- tiene que ver todos los proyectos de la empresa).
-- errcode P0001 (raise_exception, el de por defecto): las rutas mapean
-- EMPRESA_NO_APROBADA y CUPO_AGOTADO a 403 con texto en castellano.
create or replace function enforce_company_project_quota() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status text;
  v_max int;
  v_count int;
begin
  if new.company_id is null then
    new.company_id := my_company_id();
  end if;

  if new.company_id is null then
    raise exception 'EMPRESA_NO_APROBADA';
  end if;

  if auth.uid() is not null and new.company_id is distinct from my_company_id() then
    raise exception 'No podés crear proyectos para otra empresa'
      using errcode = '42501';
  end if;

  select status, max_projects into v_status, v_max
  from companies
  where id = new.company_id
  for update;

  if not found or v_status <> 'approved' then
    raise exception 'EMPRESA_NO_APROBADA';
  end if;

  select count(*) into v_count from projects where company_id = new.company_id;
  if v_count >= v_max then
    raise exception 'CUPO_AGOTADO';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_company_project_quota on projects;
create trigger enforce_company_project_quota
  before insert on projects
  for each row execute function enforce_company_project_quota();

-- ─── Trigger: campos protegidos de projects (reescrito) ─────────────
-- Igual que antes, con dos cambios:
--   - show_in_portfolio lo cambian los administradores de la empresa
--     (rango 4), no solo quien lo creó;
--   - company_id no cambia con una sesión de usuario: si un miembro
--     pudiera mover el proyecto a otra empresa, se saltearía el cupo (la
--     política de update por rango mira el proyecto antes del cambio). La
--     migración y el service role (auth.uid() nulo) sí pueden.
create or replace function guard_project_owner_fields() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_transfer boolean := coalesce(current_setting('app.ownership_transfer', true), '') = 'on';
begin
  if new.owner_id is distinct from old.owner_id and not v_transfer then
    raise exception 'El dueño de un proyecto solo cambia aceptando una transferencia de propiedad'
      using errcode = '42501';
  end if;

  if new.company_id is distinct from old.company_id and auth.uid() is not null then
    raise exception 'Un proyecto no se puede pasar a otra empresa'
      using errcode = '42501';
  end if;

  -- if anidado: project_role_rank solo se evalúa con un usuario logueado
  -- (anon no tiene execute sobre ella).
  if new.show_in_portfolio is distinct from old.show_in_portfolio
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 4 then
      raise exception 'Solo un administrador de la empresa puede mostrar u ocultar el proyecto en el portfolio'
        using errcode = '42501';
    end if;
  end if;

  if (new.published is distinct from old.published or new.slug is distinct from old.slug)
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 3 then
      raise exception 'Solo un administrador puede publicar, despublicar o cambiar la dirección del proyecto'
        using errcode = '42501';
    end if;
  end if;

  -- Botón de consulta (a dónde van las consultas del sitio): administrador.
  -- Sin esto un editor podría mandarse los leads a su número escribiendo
  -- directo con su sesión, salteando el chequeo de la API.
  if (new.contacto_modo is distinct from old.contacto_modo
      or new.contacto_whatsapp_origen is distinct from old.contacto_whatsapp_origen
      or new.contacto_whatsapp_manual is distinct from old.contacto_whatsapp_manual)
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 3 then
      raise exception 'Solo un administrador puede cambiar el botón de consulta'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_project_owner_fields on projects;
create trigger guard_project_owner_fields
  before update on projects
  for each row execute function guard_project_owner_fields();

-- ─── Chat del sitio: se apaga con la empresa pendiente o bloqueada ───
-- Gasta IA: con la empresa sin aprobar el sitio lo esconde, como si el
-- proyecto no lo tuviera. Un proyecto sin company_id (sin migrar) tampoco
-- lo muestra hasta que la migración le asigne empresa.
create or replace function public_project_chat(p_project_id uuid) returns jsonb
language sql security definer stable
set search_path = public, pg_temp
as $$
  select jsonb_build_object('nombre_bot', b.nombre_bot)
  from wa_bots b
  join projects p on p.id = b.project_id
  where b.project_id = p_project_id
    and b.chat_web
    and p.published
    and company_is_active(p.company_id)
$$;
revoke execute on function public_project_chat(uuid) from public;
grant execute on function public_project_chat(uuid) to anon, authenticated;

-- ─── RLS: tablas de empresa (solo lectura) ───────────────────────────
alter table companies enable row level security;
alter table company_members enable row level security;
alter table company_invitations enable row level security;
-- Sin políticas: solo service role (panel global).
alter table company_migration_conflicts enable row level security;

drop policy if exists "members read companies" on companies;
create policy "members read companies" on companies for select to authenticated
  using (id = (select my_company_id()));

drop policy if exists "members read company_members" on company_members;
create policy "members read company_members" on company_members for select to authenticated
  using (company_id = (select my_company_id()));

-- Los administradores ven las invitaciones de su empresa; cualquiera ve
-- las que son para su propio mail (pantalla "Te invitaron a …"). El mail
-- se compara en minúsculas: Google puede devolverlo con mayúsculas.
drop policy if exists "read company_invitations" on company_invitations;
create policy "read company_invitations" on company_invitations for select to authenticated
  using (
    (company_id = (select my_company_id()) and (select my_company_role()) = 'administrador')
    or email = lower((select auth.jwt()) ->> 'email')
  );

-- ─── RLS: projects ───────────────────────────────────────────────────
-- Crear: solo un administrador de su propia empresa y a su nombre. El
-- company_id lo completa el trigger de cupo antes de este chequeo.
drop policy if exists "owner insert projects" on projects;
create policy "owner insert projects" on projects for insert to authenticated
  with check (
    company_id = (select my_company_id())
    and (select my_company_role()) = 'administrador'
    and owner_id = auth.uid()
  );

drop policy if exists "owner delete projects" on projects;
create policy "owner delete projects" on projects for delete to authenticated
  using ((select project_role_rank(projects.id)) >= 4);

-- Leer el proyecto: lo mismo que rango >= 1 (todo rol de empresa vale al
-- menos 1), pero la parte de empresa se compara contra las columnas de la
-- fila. Hace falta para crear: un insert … returning (la app hace
-- .insert().select()) tiene que pasar también las políticas de select con
-- la fila nueva, y project_role_rank no la ve (busca el proyecto en la
-- tabla, y la fila todavía no está). Antes lo cubría el "or owner_id =
-- auth.uid()" de "public read projects", que ya no está.
drop policy if exists "members read projects" on projects;
create policy "members read projects" on projects for select to authenticated
  using (
    (company_id = (select my_company_id()) and company_is_active(company_id))
    or (select project_role_rank(projects.id)) >= 1
  );

-- ─── RLS: lectura pública (solo lo publicado) ────────────────────────
-- Pierden el "or owner_id = auth.uid()": los borradores los leen los
-- miembros por las políticas por rango del bloque de roles ("members read
-- projects", las "owner write …" for all, "members read
-- content_translations"). Siguen sin nombrar funciones: anon no puede
-- ejecutar project_role_rank.
drop policy if exists "public read projects" on projects;
create policy "public read projects" on projects for select to anon, authenticated
  using (published);

drop policy if exists "public read buildings" on buildings;
create policy "public read buildings" on buildings for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = buildings.project_id and p.published
  ));

drop policy if exists "public read floors" on floors;
create policy "public read floors" on floors for select to anon, authenticated
  using (exists (
    select 1 from buildings b join projects p on p.id = b.project_id
    where b.id = floors.building_id and p.published
  ));

drop policy if exists "public read units" on units;
create policy "public read units" on units for select to anon, authenticated
  using (exists (
    select 1 from floors f
      join buildings b on b.id = f.building_id
      join projects p on p.id = b.project_id
    where f.id = units.floor_id and p.published
  ));

drop policy if exists "public read aerial_slides" on aerial_slides;
create policy "public read aerial_slides" on aerial_slides for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = aerial_slides.project_id and p.published
  ));

drop policy if exists "public read aerial_hotspots" on aerial_hotspots;
create policy "public read aerial_hotspots" on aerial_hotspots for select to anon, authenticated
  using (exists (
    select 1 from aerial_slides s join projects p on p.id = s.project_id
    where s.id = aerial_hotspots.slide_id and p.published
  ));

drop policy if exists "public read amenities" on amenities;
create policy "public read amenities" on amenities for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = amenities.project_id and p.published
  ));

drop policy if exists "public read points_of_interest" on points_of_interest;
create policy "public read points_of_interest" on points_of_interest for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = points_of_interest.project_id and p.published
  ));

drop policy if exists "public read content_translations" on content_translations;
create policy "public read content_translations" on content_translations for select to anon, authenticated
  using (exists (
    select 1 from projects p
    where p.id = content_translations.project_id and p.published
  ));

-- ─── RLS: dominio propio (administrador) ─────────────────────────────
drop policy if exists "owner read project_domains" on project_domains;
create policy "owner read project_domains" on project_domains for select to authenticated
  using ((select project_role_rank(project_domains.project_id)) >= 3);

-- ─── RLS: transferencias de propiedad (apagadas) ─────────────────────
-- Las transferencias quedan apagadas (FEATURES.perProjectMembers), pero la
-- política vieja dejaba crearlas por REST con solo ser owner_id del
-- proyecto. owner_id ya no da permisos: crear una exige rango 4
-- (administrador de la empresa del proyecto).
drop policy if exists "owner create ownership transfers" on project_ownership_transfers;
create policy "owner create ownership transfers" on project_ownership_transfers for insert to authenticated
  with check (
    from_user = auth.uid()
    and status = 'pending'
    and (select project_role_rank(project_ownership_transfers.project_id)) >= 4
  );

-- ─── RLS: fuentes y temas guardados (de la empresa) ──────────────────
-- Con company_id: toda la empresa. Sin company_id (de antes de migrar):
-- solo su owner_id, como hasta ahora.
drop policy if exists "owner manage fonts" on fonts;
create policy "owner manage fonts" on fonts for all to authenticated
  using ((company_id is not null and company_id = (select my_company_id())) or (company_id is null and owner_id = auth.uid()))
  with check ((company_id is not null and company_id = (select my_company_id())) or (company_id is null and owner_id = auth.uid()));

drop policy if exists "owner manage saved_themes" on saved_themes;
create policy "owner manage saved_themes" on saved_themes for all to authenticated
  using ((company_id is not null and company_id = (select my_company_id())) or (company_id is null and owner_id = auth.uid()))
  with check ((company_id is not null and company_id = (select my_company_id())) or (company_id is null and owner_id = auth.uid()));

-- ═══════════════════════════════════════════════════════════════════
-- Seguimiento de consultas: responsable, próximo paso, descarte e historial
-- Spec: docs/superpowers/specs/2026-12-10-rediseno-panel-admin-design.md
--
-- leads suma responsable (assigned_to), próximo paso con fecha, y
-- discarded_at (descartar no borra: la consulta sale de los conteos y se
-- puede recuperar). lead_events es el historial: lo escribe solo el
-- service role desde las rutas, después de sus propios chequeos de rol;
-- el equipo (gestor en adelante, rango 2) solo lo lee.
-- ═══════════════════════════════════════════════════════════════════
alter table leads add column if not exists assigned_to uuid references auth.users(id) on delete set null;
alter table leads add column if not exists next_step text;
alter table leads add column if not exists next_step_at date;
alter table leads add column if not exists discarded_at timestamptz;

create index if not exists idx_leads_project_next_step on leads(project_id, next_step_at);

alter table wa_visitas add column if not exists assigned_to uuid;

create table if not exists lead_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  project_id uuid not null,
  user_id uuid,
  kind text not null check (kind in ('nota', 'etapa', 'responsable', 'proximo_paso', 'visita', 'descartada', 'recuperada', 'contacto', 'unidad')),
  body text,
  created_at timestamptz not null default now()
);

create index if not exists idx_lead_events_lead on lead_events(lead_id, created_at desc);

alter table lead_events enable row level security;
revoke all on lead_events from anon, authenticated;
grant select on lead_events to authenticated;

drop policy if exists "team read lead_events" on lead_events;
create policy "team read lead_events" on lead_events for select to authenticated
  using ((select project_role_rank(lead_events.project_id)) >= 2);

-- ═══════════════════════════════════════════════════════════════════
-- Reparto automático de consultas (por turno)
-- ───────────────────────────────────────────────────────────────────
-- Opcional por empresa, apagado por defecto (companies.reparto_activo).
-- Prendido, cada consulta nueva que llega SIN responsable se le asigna a
-- quien recibe consultas (company_members.recibe_consultas, administrador o
-- gestor) y hace más tiempo que no recibe una (ultima_consulta_at): por
-- turno. Corre en la base para valer igual en todas las entradas
-- (formulario del sitio, bot, chat, carga a mano) y nunca pisa un
-- responsable que ya venga puesto.
--
-- Dos consultas a la vez: el select … for update sobre la empresa hace que
-- la segunda espere a que la primera termine; recién ahí elige, y en read
-- committed ya ve la ultima_consulta_at que dejó la primera (le toca a otro).
-- security definer: quien inserta (service role, anon por el formulario) no
-- tiene por qué poder leer ni tocar company_members.
-- ═══════════════════════════════════════════════════════════════════
alter table companies add column if not exists reparto_activo boolean not null default false;
alter table company_members add column if not exists recibe_consultas boolean not null default false;
alter table company_members add column if not exists ultima_consulta_at timestamptz;

create or replace function asignar_consulta_por_turno() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company uuid;
  v_user uuid;
begin
  if new.assigned_to is not null then
    return new;
  end if;

  select c.id into v_company
  from projects p
  join companies c on c.id = p.company_id
  where p.id = new.project_id and c.reparto_activo
  for update of c;

  if v_company is null then
    return new;
  end if;

  select user_id into v_user
  from company_members
  where company_id = v_company and recibe_consultas and role in ('administrador', 'gestor')
  order by ultima_consulta_at asc nulls first, created_at asc, user_id asc
  limit 1;

  if v_user is null then
    return new;
  end if;

  update company_members set ultima_consulta_at = now()
  where company_id = v_company and user_id = v_user;

  new.assigned_to := v_user;
  return new;
end;
$$;

drop trigger if exists leads_asignar_por_turno on leads;
create trigger leads_asignar_por_turno before insert on leads
  for each row execute function asignar_consulta_por_turno();

-- ─── Cuentas de los miembros de una empresa ──────────────────────────
-- Mail y último ingreso viven en auth.users: en vez de pedir cada usuario a
-- la API de Auth (una ida y vuelta por miembro), una sola lectura. Solo el
-- service role la puede ejecutar; el código filtra por la empresa de quien pide.
create or replace function company_member_accounts(p_company uuid)
returns table (user_id uuid, email text, last_sign_in_at timestamptz)
language sql stable security definer set search_path = public, auth, pg_temp as $$
  select m.user_id, u.email::text, u.last_sign_in_at
  from company_members m
  join auth.users u on u.id = m.user_id
  where m.company_id = p_company
$$;

revoke all on function company_member_accounts(uuid) from public, anon, authenticated;
grant execute on function company_member_accounts(uuid) to service_role;

-- ─── Última edición de cada proyecto ─────────────────────────────────
-- projects.updated_at solo cambia cuando cambia la fila del proyecto: cargar
-- unidades, amenities, imágenes aéreas o puntos de interés no lo movía, y la
-- tarjeta decía "Editado hace 3 meses" de un proyecto que se trabajó ayer.
-- Cada alta, cambio o baja en lo que cuelga del proyecto anota acá la hora
-- (una tabla aparte: tocar projects dispararía sus triggers y trabaría la fila).
-- Sin clave foránea a projects a propósito: al borrar un proyecto, el borrado
-- en cascada de sus edificios dispara esto y no tiene que fallar.
create table if not exists project_activity (
  project_id uuid primary key,
  edited_at timestamptz not null default now()
);

alter table project_activity enable row level security;
revoke all on table project_activity from anon, authenticated;

create or replace function touch_project_activity() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  fila record;
  pid uuid;
begin
  if tg_op = 'DELETE' then fila := old; else fila := new; end if;
  if tg_table_name = 'units' then
    select b.project_id into pid from floors f join buildings b on b.id = f.building_id where f.id = fila.floor_id;
  elsif tg_table_name in ('floors', 'aerial_hotspots') then
    select b.project_id into pid from buildings b where b.id = fila.building_id;
  else
    pid := fila.project_id;
  end if;
  -- now() es la hora de la transacción: en una carga masiva escribe la primera
  -- fila y las demás no tocan nada (el where da falso).
  if pid is not null and exists (select 1 from projects p where p.id = pid) then
    insert into project_activity as a (project_id, edited_at) values (pid, now())
    on conflict (project_id) do update set edited_at = excluded.edited_at
      where a.edited_at < excluded.edited_at;
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['buildings', 'floors', 'units', 'aerial_slides', 'aerial_hotspots', 'amenities',
                           'points_of_interest', 'project_collaborators', 'calculator_settings', 'bim_models'] loop
    execute format('drop trigger if exists %I on %I', t || '_touch_project', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function touch_project_activity()',
                   t || '_touch_project', t);
  end loop;
end $$;

-- Lo que ya estaba cargado: la última fecha que se conoce de cada proyecto
-- (las unidades guardan su último cambio; el resto, cuándo se creó).
insert into project_activity (project_id, edited_at)
select project_id, max(t) from (
  select b.project_id, u.updated_at as t from units u join floors f on f.id = u.floor_id join buildings b on b.id = f.building_id
  union all select b.project_id, f.created_at from floors f join buildings b on b.id = f.building_id
  union all select project_id, created_at from buildings
  union all select project_id, created_at from amenities
  union all select project_id, created_at from points_of_interest
  union all select project_id, updated_at from project_collaborators
  union all select project_id, updated_at from bim_models
) x
where exists (select 1 from projects p where p.id = x.project_id)
group by project_id
on conflict (project_id) do update set edited_at = excluded.edited_at
  where project_activity.edited_at < excluded.edited_at;

-- ─── Conteos de las tarjetas de "Mis proyectos" ───────────────────────
-- Unidades, consultas nuevas y si cada proyecto tiene amenities, imágenes
-- aéreas, puntos de interés con foto y colaboradores, contados en la base: la
-- página bajaba todas esas filas (las unidades de a 1000) solo para contarlas.
-- Las consultas se cuentan solo en p_lead_project_ids (gestor en adelante):
-- las nuevas y las que tienen el próximo paso vencido (antes de p_today, la
-- fecha de hoy en Argentina; como el filtro "Paso vencido" de Consultas:
-- cualquier etapa sin descartar). edited_at: la última edición de lo que
-- cuelga del proyecto (project_activity; el código la compara con updated_at).
-- Solo el service role la puede ejecutar; el código le pasa los proyectos que
-- la sesión ya leyó de su empresa. Cambió la firma (p_today): se borra la de antes.
drop function if exists company_project_stats(uuid[], uuid[]);
create or replace function company_project_stats(p_project_ids uuid[], p_lead_project_ids uuid[], p_today date)
returns table (
  project_id uuid,
  units bigint,
  new_leads bigint,
  overdue_leads bigint,
  has_amenities boolean,
  has_aerial boolean,
  has_poi_image boolean,
  has_collaborators boolean,
  edited_at timestamptz
)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    p.id,
    (select count(*) from units u join floors f on f.id = u.floor_id join buildings b on b.id = f.building_id where b.project_id = p.id),
    case when p.id = any(p_lead_project_ids)
      then (select count(*) from leads l where l.project_id = p.id and l.status = 'nuevo' and l.discarded_at is null)
      else 0 end,
    case when p.id = any(p_lead_project_ids)
      then (select count(*) from leads l where l.project_id = p.id and l.next_step_at < p_today and l.discarded_at is null)
      else 0 end,
    exists (select 1 from amenities a where a.project_id = p.id),
    exists (select 1 from aerial_slides s where s.project_id = p.id),
    exists (select 1 from points_of_interest poi where poi.project_id = p.id and poi.image is not null and poi.image <> ''),
    exists (select 1 from project_collaborators c where c.project_id = p.id and c.status = 'accepted'),
    (select a.edited_at from project_activity a where a.project_id = p.id)
  from unnest(p_project_ids) as p(id)
$$;

revoke all on function company_project_stats(uuid[], uuid[], date) from public, anon, authenticated;
grant execute on function company_project_stats(uuid[], uuid[], date) to service_role;

-- ─── Conteos de la bandeja de Consultas ──────────────────────────────
-- Las pestañas (todas, cada etapa y descartadas), los accesos rápidos (próximo
-- paso vencido / para hoy) y el título (sin responder de toda la empresa), en
-- una sola lectura: antes eran 6 a 7 head counts por cada filtro o búsqueda.
-- p_project_ids: los proyectos de la bandeja (uno, si se filtró por proyecto);
-- p_company_project_ids: todos los de la empresa (para el título). p_q ya viene
-- escapado para ILIKE (\ % _), como lo usa la lista; p_phone_tail, los últimos
-- 6 dígitos si lo buscado es un teléfono. p_responsable: null, 'sin' o el id.
-- p_paso: null, 'vencido' o 'hoy' (con p_today, la fecha de hoy en Argentina).
-- Los pasos se cuentan sin etapa ni paso; el resto, con todo menos la etapa.
-- Solo el service role la puede ejecutar; el código le pasa los proyectos que
-- ya leyó de la empresa de quien pide.
create or replace function company_lead_counts(
  p_project_ids uuid[],
  p_company_project_ids uuid[],
  p_q text,
  p_phone_tail text,
  p_responsable text,
  p_paso text,
  p_today date
)
returns table (
  total bigint,
  nuevo bigint,
  contactado bigint,
  negociacion bigint,
  cerrado bigint,
  descartadas bigint,
  vencidos bigint,
  para_hoy bigint,
  sin_responder bigint
)
language sql stable security definer set search_path = public, pg_temp as $$
  with f as (
    select
      l.status,
      l.discarded_at is not null as descartada,
      l.next_step_at,
      coalesce(
        p_paso is null
        or (p_paso = 'vencido' and l.next_step_at < p_today)
        or (p_paso = 'hoy' and l.next_step_at = p_today),
        false
      ) as en_paso
    from leads l
    where l.project_id = any(p_project_ids)
      and (
        p_q is null
        or l.name ilike '%' || p_q || '%'
        or l.email ilike '%' || p_q || '%'
        or l.phone ilike '%' || p_q || '%'
        or (p_phone_tail is not null and l.phone_tail = p_phone_tail)
      )
      and (
        p_responsable is null
        or (p_responsable = 'sin' and l.assigned_to is null)
        or l.assigned_to::text = p_responsable
      )
  )
  select
    count(*) filter (where not descartada and en_paso),
    count(*) filter (where not descartada and en_paso and status = 'nuevo'),
    count(*) filter (where not descartada and en_paso and status = 'contactado'),
    count(*) filter (where not descartada and en_paso and status = 'negociacion'),
    count(*) filter (where not descartada and en_paso and status = 'cerrado'),
    count(*) filter (where descartada and en_paso),
    count(*) filter (where not descartada and next_step_at < p_today),
    count(*) filter (where not descartada and next_step_at = p_today),
    (select count(*) from leads s
      where s.project_id = any(p_company_project_ids) and s.discarded_at is null and s.status = 'nuevo')
  from f
$$;

revoke all on function company_lead_counts(uuid[], uuid[], text, text, text, text, date) from public, anon, authenticated;
grant execute on function company_lead_counts(uuid[], uuid[], text, text, text, text, date) to service_role;

-- ─── Consultas de cada persona del equipo ────────────────────────────
-- La columna Consultas de Equipo: por responsable, las abiertas (ni cerradas
-- ni descartadas), cuántas de ellas siguen en Nuevo y cuántas tienen el
-- próximo paso vencido (antes de p_today, la fecha de hoy en Argentina; como
-- el filtro "Paso vencido" de Consultas: cualquier etapa sin descartar). Antes
-- se bajaban todas las filas abiertas para contarlas. Solo quien tiene alguna.
-- Solo el service role la puede ejecutar; el código le pasa los proyectos de
-- la empresa de quien pide.
create or replace function company_member_loads(p_project_ids uuid[], p_today date)
returns table (assigned_to uuid, abiertas bigint, sin_responder bigint, vencidas bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    l.assigned_to,
    count(*) filter (where l.status <> 'cerrado'),
    count(*) filter (where l.status = 'nuevo'),
    count(*) filter (where l.next_step_at < p_today)
  from leads l
  where l.project_id = any(p_project_ids)
    and l.discarded_at is null
    and l.assigned_to is not null
    and (l.status <> 'cerrado' or l.next_step_at < p_today)
  group by l.assigned_to
$$;

revoke all on function company_member_loads(uuid[], date) from public, anon, authenticated;
grant execute on function company_member_loads(uuid[], date) to service_role;

-- ─── Último reenvío de una invitación ────────────────────────────────
-- Equipo muestra "Reenviada hace X" en vez de "Enviada hace X".
alter table company_invitations add column if not exists last_sent_at timestamptz;

-- ─── Conteos del Tablero ─────────────────────────────────────────────
-- El Tablero bajaba todas las filas para contarlas: las consultas del período
-- (con "Todo", todas), las sin responder, las visitas próximas, las unidades y
-- los cambios de etapa; y los visitantes salían de la función de métricas
-- completa de cada proyecto, una llamada por proyecto. Ahora tres funciones
-- cuentan en la base. Solo el service role las puede ejecutar; el código les
-- pasa los proyectos que ya leyó de la empresa de quien pide.

-- Visitantes distintos de cada proyecto desde p_since (solo los que tienen).
create or replace function company_site_visitors(p_project_ids uuid[], p_since timestamptz)
returns table (project_id uuid, visitors bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select e.project_id, count(distinct e.visitor_id)
  from site_events e
  where e.project_id = any(p_project_ids) and e.created_at >= p_since
  group by e.project_id
$$;

revoke all on function company_site_visitors(uuid[], timestamptz) from public, anon, authenticated;
grant execute on function company_site_visitors(uuid[], timestamptz) to service_role;

-- Una fila por cosa contada (kind), por proyecto:
--   consulta:      las del período sin descartar; k1 = etapa, k2 = origen
--   sin_responder: en Nuevo sin descartar, de cualquier fecha; k1 = responsable
--   visita:        agendadas o confirmadas que no terminaron (fin >= p_now)
--   unidad:        k1 = estado
--   cierre:        ventas cerradas en el período (cambio de etapa a Cerrado:
--                  lib/lead-events.ts escribe "Etapa: X → Cerrado")
create or replace function company_tablero_counts(p_project_ids uuid[], p_since timestamptz, p_now timestamptz)
returns table (kind text, project_id uuid, k1 text, k2 text, n bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'consulta', l.project_id, l.status, l.source, count(*)
  from leads l
  where l.project_id = any(p_project_ids) and l.discarded_at is null and l.created_at >= p_since
  group by l.project_id, l.status, l.source
  union all
  select 'sin_responder', l.project_id, l.assigned_to::text, null, count(*)
  from leads l
  where l.project_id = any(p_project_ids) and l.discarded_at is null and l.status = 'nuevo'
  group by l.project_id, l.assigned_to
  union all
  select 'visita', v.project_id, null, null, count(*)
  from wa_visitas v
  where v.project_id = any(p_project_ids) and v.estado in ('agendada', 'confirmada') and v.fin >= p_now
  group by v.project_id
  union all
  select 'unidad', b.project_id, u.status, null, count(*)
  from units u join floors f on f.id = u.floor_id join buildings b on b.id = f.building_id
  where b.project_id = any(p_project_ids)
  group by b.project_id, u.status
  union all
  select 'cierre', e.project_id, null, null, count(*)
  from lead_events e
  where e.project_id = any(p_project_ids) and e.kind = 'etapa' and e.body like '%→ Cerrado'
    and e.created_at >= p_since and e.created_at < p_now
  group by e.project_id
$$;

revoke all on function company_tablero_counts(uuid[], timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function company_tablero_counts(uuid[], timestamptz, timestamptz) to service_role;

-- Tiempo de respuesta de las consultas del período (sin descartar): la respuesta
-- es el primer cambio de etapa, y se le cuenta a quien lo hizo (lib/response-times.ts
-- hace lo mismo con las filas). Una fila por persona (user_id null: el bot o
-- alguien que ya no está) y una con el total (total = true). mediana_ms es la
-- mediana en milisegundos; en_el_dia, las respondidas en 24 h o menos.
create or replace function company_response_times(p_project_ids uuid[], p_since timestamptz)
returns table (user_id uuid, total boolean, respondidas bigint, mediana_ms double precision, en_el_dia bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  with primero as (
    select distinct on (e.lead_id)
      e.user_id,
      greatest(0, extract(epoch from (e.created_at - l.created_at)) * 1000)::double precision as ms
    from leads l
    join lead_events e on e.lead_id = l.id and e.kind = 'etapa'
    where l.project_id = any(p_project_ids) and l.discarded_at is null and l.created_at >= p_since
    order by e.lead_id, e.created_at
  )
  select
    p.user_id,
    grouping(p.user_id) = 1,
    count(*),
    percentile_cont(0.5) within group (order by p.ms),
    count(*) filter (where p.ms <= 86400000)
  from primero p
  group by grouping sets ((p.user_id), ())
$$;

revoke all on function company_response_times(uuid[], timestamptz) from public, anon, authenticated;
grant execute on function company_response_times(uuid[], timestamptz) to service_role;

-- ═══ Prueba de 30 días (2026-12-12) ═════════════════════════════════════
-- Spec: docs/superpowers/specs/2026-12-12-prueba-30-dias-design.md
-- Quien entra sin empresa puede empezar una prueba de 30 días sin pasar por
-- aprobación: deja el nombre de su empresa, recibe un código de 6 dígitos y
-- lo manda por WhatsApp al número de Atrium. El puente (service role) llama
-- a start_trial_from_whatsapp, que crea la empresa en estado 'trial' con 1
-- proyecto de cupo. Una prueba por número de WhatsApp (verified_phone, o
-- verified_wid si WhatsApp no da el número).
--
-- "Empresa activa" se parte en dos:
--   - company_can_edit: aprobada o en prueba, vencida o no. Da rango en el
--     panel (project_role_rank, "members read projects"): con la prueba
--     vencida se sigue entrando y editando mientras se habla con ventas.
--   - company_is_live: aprobada o prueba vigente. Sitio público, chat del
--     sitio y crear proyectos. company_is_active queda como alias de esta
--     (la usan public_project_chat y /api/chat/[slug]).
-- Vencer es leer la fecha: no hay un job que cambie el estado.
--
-- Re-ejecutable: alter … if not exists, create or replace, drop … if exists.
-- Corre después del bloque "Empresas y cupo", así que las funciones que
-- redefine (mismos nombres) quedan con esta versión al pegar el archivo entero.
-- ═══════════════════════════════════════════════════════════════════

-- ─── Empresas: estado 'trial' y columnas de la prueba ────────────────
-- El check de status vino en línea con la tabla (companies_status_check),
-- pero se busca por columna por si en alguna base quedó con otro nombre:
-- un check viejo que siga ahí rechazaría 'trial'.
do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any(con.conkey)
    where con.conrelid = 'public.companies'::regclass
      and con.contype = 'c'
      and a.attname = 'status'
  loop
    execute format('alter table companies drop constraint %I', r.conname);
  end loop;
end $$;
alter table companies add constraint companies_status_check
  check (status in ('pending', 'approved', 'blocked', 'trial'));

-- trial_ends_at: fin de la prueba (se conserva como historial al pasar a
-- cliente). verified_phone / verified_wid: el WhatsApp con el que se
-- verificó; únicos para que cada número use la prueba una sola vez.
-- contact_name: nombre de la persona (saludo del bot y ventas).
-- onboarding_hidden_at: tocó "Ocultar" en la tarjeta de primeros pasos.
alter table companies add column if not exists trial_ends_at timestamptz;
alter table companies add column if not exists verified_phone text;
alter table companies add column if not exists verified_wid text;
alter table companies add column if not exists contact_name text;
alter table companies add column if not exists onboarding_hidden_at timestamptz;

create unique index if not exists idx_companies_verified_phone
  on companies(verified_phone) where verified_phone is not null;
create unique index if not exists idx_companies_verified_wid
  on companies(verified_wid) where verified_wid is not null;

-- ─── Códigos de verificación ─────────────────────────────────────────
-- Uno por cuenta: la API borra los códigos sin usar de la persona antes de
-- crear uno nuevo, y el cron diario borra los vencidos sin usar. Entre los
-- vigentes (sin usar) el código es único: así el mensaje de WhatsApp, que
-- solo trae el código, apunta a una sola cuenta. result queda como
-- registro de qué pasó al usarlo.
-- Solo service role (RLS sin políticas y sin permisos para el navegador).
create table if not exists trial_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  company_name text not null,
  contact_name text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  result text check (result in ('started', 'numero_usado', 'ya_tiene_empresa'))
);
create unique index if not exists idx_trial_codes_code_unused
  on trial_codes(code) where used_at is null;
create index if not exists idx_trial_codes_user on trial_codes(user_id);
alter table trial_codes enable row level security;
revoke all on trial_codes from anon, authenticated;

-- Intentos con un código que no existe o venció, por número (o wid si el
-- número está oculto): con 5 en la última hora se dejan de mirar. El cron
-- diario borra los viejos.
create table if not exists trial_code_attempts (
  numero text not null,
  at timestamptz not null default now()
);
create index if not exists idx_trial_code_attempts_numero_at
  on trial_code_attempts(numero, at);
alter table trial_code_attempts enable row level security;
revoke all on trial_code_attempts from anon, authenticated;

-- Avisos de vencimiento ya mandados (7 días, 1 día, vencida): uno por
-- empresa y tipo, así el cron no repite.
create table if not exists trial_notices (
  company_id uuid not null references companies(id) on delete cascade,
  kind text not null check (kind in ('7d', '1d', 'vencida')),
  sent_at timestamptz not null default now(),
  primary key (company_id, kind)
);
alter table trial_notices enable row level security;
revoke all on trial_notices from anon, authenticated;

-- ─── Pedidos: cupo o pasar a cliente ─────────────────────────────────
-- "Quiero seguir" de una empresa en prueba es un pedido de tipo
-- pasar_a_cliente; los que ya había son de cupo.
alter table company_quota_requests add column if not exists tipo text not null default 'cupo'
  check (tipo in ('cupo', 'pasar_a_cliente'));

-- ─── El bot que verifica las pruebas ─────────────────────────────────
-- El número de Atrium es el bot de un proyecto interno. Esta marca le dice
-- al puente que en ese bot, antes de la IA, mire si el mensaje trae un
-- código de prueba. Un solo bot la puede tener (índice único parcial) y
-- solo la cambia el service role (trigger de abajo).
alter table wa_bots add column if not exists verifica_pruebas boolean not null default false;
create unique index if not exists idx_wa_bots_one_verifica_pruebas
  on wa_bots(verifica_pruebas) where verifica_pruebas;

-- Igual que la versión de arriba, más verifica_pruebas: con una sesión del
-- panel vuelve a su valor anterior (update) o a false (insert).
create or replace function wa_bots_guard_host_permitido() returns trigger
language plpgsql as $$
begin
  if coalesce(
       nullif(current_setting('request.jwt.claim.role', true), ''),
       (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
     ) is distinct from 'service_role'
     and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    -- Estado del vínculo y del puente: solo lo escribe el puente (service_role).
    -- pedido/pedido_at y la configuración siguen siendo editables por el dueño.
    if tg_op = 'UPDATE' then
      new.host_permitido := old.host_permitido;
      new.estado := old.estado;
      new.numero := old.numero;
      new.qr := old.qr;
      new.qr_at := old.qr_at;
      new.vinculado_at := old.vinculado_at;
      new.heartbeat_at := old.heartbeat_at;
      new.puente_host := old.puente_host;
      new.puente_hasta := old.puente_hasta;
      new.mensajes_hoy := old.mensajes_hoy;
      new.mensajes_hoy_fecha := old.mensajes_hoy_fecha;
      new.ultimo_error := old.ultimo_error;
      new.verifica_pruebas := old.verifica_pruebas;
    else
      new.host_permitido := null;
      new.estado := 'desconectado';
      new.numero := null;
      new.qr := null;
      new.qr_at := null;
      new.vinculado_at := null;
      new.heartbeat_at := null;
      new.puente_host := null;
      new.puente_hasta := null;
      new.mensajes_hoy := 0;
      new.mensajes_hoy_fecha := null;
      new.ultimo_error := null;
      new.verifica_pruebas := false;
    end if;
  end if;
  return new;
end $$;

-- ─── Puede editar / está en línea ────────────────────────────────────
-- Las dos como company_is_active: security definer (las usan políticas y
-- funciones que leen companies sin permiso del que llama) y una empresa
-- inexistente (o null: proyecto sin migrar) no cuenta. Una prueba sin
-- fecha de fin no está en línea (no debería existir: la crea
-- start_trial_from_whatsapp con fecha).
create or replace function company_can_edit(p_company_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select status in ('approved', 'trial') from companies where id = p_company_id), false)
$$;

revoke execute on function company_can_edit(uuid) from public, anon;
grant execute on function company_can_edit(uuid) to authenticated;

-- anon la puede ejecutar (como company_is_active): solo dice si un uuid de
-- empresa está en línea.
create or replace function company_is_live(p_company_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select status = 'approved' or (status = 'trial' and trial_ends_at > now())
    from companies where id = p_company_id
  ), false)
$$;

revoke execute on function company_is_live(uuid) from public, anon;
grant execute on function company_is_live(uuid) to anon, authenticated;

-- Alias de company_is_live para lo que ya la llama (public_project_chat,
-- /api/chat/[slug]): lo público se apaga cuando vence la prueba.
create or replace function company_is_active(p_company_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select company_is_live(p_company_id)
$$;

revoke execute on function company_is_active(uuid) from public, anon;
grant execute on function company_is_active(uuid) to anon, authenticated;

-- ─── Rango en un proyecto: edita la prueba, vigente o vencida ────────
-- Igual que en "Empresas y cupo", con company_can_edit en lugar de
-- company_is_active: una prueba vencida conserva el rango (la publicación y
-- crear proyectos los cortan el trigger de cupo y las rutas).
create or replace function project_role_rank(p_project_id uuid) returns int
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when p.company_id is not null and exists (
        select 1 from platform_support_sessions s
        where s.user_id = auth.uid() and s.company_id = p.company_id
          and s.ended_at is null and s.expires_at > now()
      ) then 4
      when p.company_id is null then
        case when p.owner_id = auth.uid() then 4 else 0 end
      when not company_can_edit(p.company_id) then 0
      else coalesce((
        select case m.role when 'administrador' then 4 when 'gestor' then 2 when 'editor' then 1 end
        from company_members m
        where m.company_id = p.company_id and m.user_id = auth.uid()
      ), 0)
    end
    from projects p
    where p.id = p_project_id
  ), 0)
$$;

revoke execute on function project_role_rank(uuid) from public, anon;
grant execute on function project_role_rank(uuid) to authenticated;

drop policy if exists "members read projects" on projects;
create policy "members read projects" on projects for select to authenticated
  using (
    (company_id = (select my_company_id()) and company_can_edit(company_id))
    or (select project_role_rank(projects.id)) >= 1
  );

-- ─── Trigger de cupo: acepta la prueba vigente ───────────────────────
-- Igual que en "Empresas y cupo", salvo el estado: 'approved' o 'trial'
-- con trial_ends_at en el futuro. La prueba vencida (o sin fecha) da
-- PRUEBA_VENCIDA, para que la app diga "tu prueba terminó" y no "tu
-- empresa no está aprobada"; cualquier otro estado, EMPRESA_NO_APROBADA.
create or replace function enforce_company_project_quota() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status text;
  v_max int;
  v_trial_ends timestamptz;
  v_count int;
begin
  if new.company_id is null then
    new.company_id := my_company_id();
  end if;

  if new.company_id is null then
    raise exception 'EMPRESA_NO_APROBADA';
  end if;

  if auth.uid() is not null and new.company_id is distinct from my_company_id() then
    raise exception 'No podés crear proyectos para otra empresa'
      using errcode = '42501';
  end if;

  select status, max_projects, trial_ends_at into v_status, v_max, v_trial_ends
  from companies
  where id = new.company_id
  for update;

  if not found then
    raise exception 'EMPRESA_NO_APROBADA';
  end if;

  if v_status = 'trial' then
    if v_trial_ends is null or v_trial_ends <= now() then
      raise exception 'PRUEBA_VENCIDA';
    end if;
  elsif v_status <> 'approved' then
    raise exception 'EMPRESA_NO_APROBADA';
  end if;

  select count(*) into v_count from projects where company_id = new.company_id;
  if v_count >= v_max then
    raise exception 'CUPO_AGOTADO';
  end if;

  return new;
end;
$$;

-- ─── Campos protegidos de projects: la prueba vencida no publica ─────
-- Copia de la versión de "Empresas y cupo" más una regla: con la prueba
-- vencida el administrador conserva el rango 4 (para seguir editando), así
-- que sin esto podría volver a publicar escribiendo directo con su sesión
-- (PostgREST), salteando las rutas, y "public read projects" (solo mira
-- published) volvería a poner el sitio en línea, deshaciendo el despublicar
-- del cron. Pasar de no publicado a publicado exige una empresa en línea
-- (company_is_live). Despublicar sigue permitido. Un proyecto sin
-- company_id (base sin migrar) sigue como antes. El service role
-- (auth.uid() nulo) no pasa por esta regla.
create or replace function guard_project_owner_fields() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_transfer boolean := coalesce(current_setting('app.ownership_transfer', true), '') = 'on';
begin
  if new.owner_id is distinct from old.owner_id and not v_transfer then
    raise exception 'El dueño de un proyecto solo cambia aceptando una transferencia de propiedad'
      using errcode = '42501';
  end if;

  if new.company_id is distinct from old.company_id and auth.uid() is not null then
    raise exception 'Un proyecto no se puede pasar a otra empresa'
      using errcode = '42501';
  end if;

  -- if anidado: project_role_rank solo se evalúa con un usuario logueado
  -- (anon no tiene execute sobre ella).
  if new.show_in_portfolio is distinct from old.show_in_portfolio
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 4 then
      raise exception 'Solo un administrador de la empresa puede mostrar u ocultar el proyecto en el portfolio'
        using errcode = '42501';
    end if;
  end if;

  if (new.published is distinct from old.published or new.slug is distinct from old.slug)
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 3 then
      raise exception 'Solo un administrador puede publicar, despublicar o cambiar la dirección del proyecto'
        using errcode = '42501';
    end if;
  end if;

  -- Prueba vencida: no vuelve a publicar (ver arriba).
  if new.published is true
     and old.published is not true
     and auth.uid() is not null
     and not v_transfer
     and old.company_id is not null then
    if not company_is_live(old.company_id) then
      raise exception 'PRUEBA_VENCIDA'
        using errcode = '42501';
    end if;
  end if;

  -- Botón de consulta (a dónde van las consultas del sitio): administrador.
  -- Sin esto un editor podría mandarse los leads a su número escribiendo
  -- directo con su sesión, salteando el chequeo de la API.
  if (new.contacto_modo is distinct from old.contacto_modo
      or new.contacto_whatsapp_origen is distinct from old.contacto_whatsapp_origen
      or new.contacto_whatsapp_manual is distinct from old.contacto_whatsapp_manual)
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 3 then
      raise exception 'Solo un administrador puede cambiar el botón de consulta'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

-- ─── Estado de acceso: prueba y prueba vencida ───────────────────────
-- { "state", "company_id", "role", "trial_ends_at" }. state vale
-- "trial_expired" cuando la prueba ya venció (o no tiene fecha, igual que
-- company_is_live); si no, el status de la empresa. "none" = sin empresa.
create or replace function my_access_state() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select jsonb_build_object(
         'state', case
                    when c.status = 'trial' and coalesce(c.trial_ends_at <= now(), true) then 'trial_expired'
                    else c.status
                  end,
         'company_id', c.id,
         'role', m.role,
         'trial_ends_at', c.trial_ends_at)
       from company_members m
       join companies c on c.id = m.company_id
      where m.user_id = auth.uid()),
    jsonb_build_object('state', 'none', 'company_id', null, 'role', null, 'trial_ends_at', null)
  )
$$;

revoke execute on function my_access_state() from public, anon;
grant execute on function my_access_state() to authenticated;

-- ─── ¿El proyecto es de una empresa en prueba? ───────────────────────
-- Para el "Hecho con Atrium" del pie del sitio público: anon no lee
-- companies. Solo dice si un uuid de proyecto es de una empresa en prueba.
create or replace function public_project_trial(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select c.status = 'trial'
    from projects p
    join companies c on c.id = p.company_id
    where p.id = p_project_id
  ), false)
$$;

revoke execute on function public_project_trial(uuid) from public;
grant execute on function public_project_trial(uuid) to anon, authenticated;

-- ─── Empezar la prueba desde WhatsApp ────────────────────────────────
-- La llama el puente (service role) cuando el bot con verifica_pruebas
-- recibe "código de Atrium NNNNNN". p_numero: el número del contacto tal
-- como lo guarda el puente (null si WhatsApp lo oculta); p_wid: el id de
-- WhatsApp del contacto. p_numero tiene que llegar en la forma canónica
-- del puente (normalizarTelefono de lib/whatsapp-bot/reglas.ts): la
-- unicidad de verified_phone compara textos, así que "+54 9 351…" y
-- "549351…" serían dos números distintos. p_lead_project_id: el proyecto interno del bot,
-- donde queda la consulta para ventas (null = no la anota).
--
-- Devuelve { result, company_id?, company_name?, contact_name? }:
--   demasiados_intentos  5 o más códigos equivocados del número en la
--                        última hora (no se mira el código);
--   sin_codigo           el código no existe, ya se usó o venció (se anota
--                        el intento; el mensaje sigue al flujo normal);
--   numero_usado         el número o el wid ya verificó otra empresa;
--   ya_tiene_empresa     la cuenta del código ya está en una empresa;
--   started              se creó la empresa en prueba con la persona como
--                        administradora.
-- Con código válido (los tres últimos) se marca el código como usado y se
-- anota una consulta con source 'prueba' en p_lead_project_id.
--
-- Dos mensajes a la vez con el mismo código: el for update hace esperar al
-- segundo; cuando el primero confirma, el código ya tiene used_at y el
-- segundo da sin_codigo. Dos cuentas distintas con el mismo número a la
-- vez: el índice único de verified_phone/verified_wid frena a la segunda
-- (numero_usado); la misma cuenta en dos empresas, el unique de
-- company_members.user_id (ya_tiene_empresa). Todo en una transacción: si
-- algo falla no queda nada a medias.
create or replace function start_trial_from_whatsapp(
  p_code text,
  p_numero text,
  p_wid text,
  p_lead_project_id uuid
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_numero text := nullif(btrim(p_numero), '');
  v_wid text := nullif(btrim(p_wid), '');
  v_identidad text := coalesce(nullif(btrim(p_numero), ''), nullif(btrim(p_wid), ''));
  v_code trial_codes%rowtype;
  v_result text;
  v_company uuid;
  v_message text;
begin
  if v_identidad is null then
    return jsonb_build_object('result', 'sin_codigo');
  end if;

  if (select count(*) from trial_code_attempts a
      where a.numero = v_identidad and a.at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('result', 'demasiados_intentos');
  end if;

  select * into v_code
  from trial_codes
  where code = btrim(p_code) and used_at is null and expires_at > now()
  for update;

  if not found then
    insert into trial_code_attempts (numero) values (v_identidad);
    return jsonb_build_object('result', 'sin_codigo');
  end if;

  if exists (
    select 1 from companies
    where (v_numero is not null and verified_phone = v_numero)
       or (v_wid is not null and verified_wid = v_wid)
  ) then
    v_result := 'numero_usado';
  elsif exists (select 1 from company_members where user_id = v_code.user_id) then
    v_result := 'ya_tiene_empresa';
  else
    begin
      insert into companies (name, status, max_projects, trial_ends_at, requested_by, contact_name, verified_phone, verified_wid)
      values (v_code.company_name, 'trial', 1, now() + interval '30 days', v_code.user_id, v_code.contact_name, v_numero, v_wid)
      returning id into v_company;

      insert into company_members (company_id, user_id, role)
      values (v_company, v_code.user_id, 'administrador');

      v_result := 'started';
    exception
      when unique_violation then
        -- Otra transacción ganó la carrera: se deshace lo de este bloque.
        v_company := null;
        if exists (
          select 1 from companies
          where (v_numero is not null and verified_phone = v_numero)
             or (v_wid is not null and verified_wid = v_wid)
        ) then
          v_result := 'numero_usado';
        else
          v_result := 'ya_tiene_empresa';
        end if;
    end;
  end if;

  update trial_codes set used_at = now(), result = v_result where id = v_code.id;

  if p_lead_project_id is not null then
    v_message := case v_result
      when 'started' then 'Empezó la prueba: ' || v_code.company_name
      when 'numero_usado' then 'Intentó con un número ya usado (' || v_code.company_name || ')'
      else 'Intentó empezar la prueba con una cuenta que ya tiene empresa (' || v_code.company_name || ')'
    end;
    insert into leads (project_id, name, phone, method, message, source)
    values (p_lead_project_id, v_code.contact_name, v_numero, 'whatsapp', v_message, 'prueba');
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'result', v_result,
    'company_id', v_company,
    'company_name', v_code.company_name,
    'contact_name', v_code.contact_name
  ));
end;
$$;

revoke all on function start_trial_from_whatsapp(text, text, text, uuid) from public, anon, authenticated;
grant execute on function start_trial_from_whatsapp(text, text, text, uuid) to service_role;

-- ═══ Idioma del lead (2026-12-13) ═════════════════════════════════════
-- Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 3)
-- Idioma del comprador que dejó el contacto. Las filas viejas quedan en 'es'.
alter table leads add column if not exists locale text not null default 'es' check (locale in ('es', 'en'));

-- ─── Correo de avisos de consultas por proyecto (2026-12-14) ─────────
-- Además del equipo, a este correo le llega el mail de cada consulta del
-- proyecto (formulario, chat del sitio, bot). Lo carga un administrador en
-- Configuración → Botón de consulta. Ver lib/lead-recipients.ts (consultasEmailDe).
-- Como el resto del botón de consulta, solo lo cambia un administrador o más
-- (la guarda de abajo es la última versión de guard_project_owner_fields,
-- igual a la anterior más consultas_email). Correr después del alter.
alter table projects add column if not exists consultas_email text;
-- Interruptor: apagado no manda el aviso, pero el correo queda guardado.
alter table projects add column if not exists consultas_email_activo boolean not null default true;

create or replace function guard_project_owner_fields() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_transfer boolean := coalesce(current_setting('app.ownership_transfer', true), '') = 'on';
begin
  if new.owner_id is distinct from old.owner_id and not v_transfer then
    raise exception 'El dueño de un proyecto solo cambia aceptando una transferencia de propiedad'
      using errcode = '42501';
  end if;

  if new.company_id is distinct from old.company_id and auth.uid() is not null then
    raise exception 'Un proyecto no se puede pasar a otra empresa'
      using errcode = '42501';
  end if;

  -- if anidado: project_role_rank solo se evalúa con un usuario logueado
  -- (anon no tiene execute sobre ella).
  if new.show_in_portfolio is distinct from old.show_in_portfolio
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 4 then
      raise exception 'Solo un administrador de la empresa puede mostrar u ocultar el proyecto en el portfolio'
        using errcode = '42501';
    end if;
  end if;

  if (new.published is distinct from old.published or new.slug is distinct from old.slug)
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 3 then
      raise exception 'Solo un administrador puede publicar, despublicar o cambiar la dirección del proyecto'
        using errcode = '42501';
    end if;
  end if;

  -- Prueba vencida: no vuelve a publicar (ver arriba).
  if new.published is true
     and old.published is not true
     and auth.uid() is not null
     and not v_transfer
     and old.company_id is not null then
    if not company_is_live(old.company_id) then
      raise exception 'PRUEBA_VENCIDA'
        using errcode = '42501';
    end if;
  end if;

  -- Botón de consulta (a dónde van las consultas del sitio): administrador.
  -- Sin esto un editor podría mandarse los leads a su número escribiendo
  -- directo con su sesión, salteando el chequeo de la API.
  if (new.contacto_modo is distinct from old.contacto_modo
      or new.contacto_whatsapp_origen is distinct from old.contacto_whatsapp_origen
      or new.contacto_whatsapp_manual is distinct from old.contacto_whatsapp_manual
      or new.consultas_email is distinct from old.consultas_email
      or new.consultas_email_activo is distinct from old.consultas_email_activo)
     and auth.uid() is not null
     and not v_transfer then
    if project_role_rank(old.id) < 3 then
      raise exception 'Solo un administrador puede cambiar el botón de consulta'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;
