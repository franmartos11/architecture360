-- Recorrido 360° completo del proyecto: ajustes del admin (capítulos ocultos,
-- unidad que se muestra por tipología). null = todo automático.
alter table public.projects add column if not exists project_tour_settings jsonb;
