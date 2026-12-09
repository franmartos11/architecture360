import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import type { DirectoryProfile, Profile, PortfolioProjectSummary } from '@/types';
import type { ProfileRow, ProjectRow } from '@/types/database';


const SUPABASE_CONFIGURED =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export interface PortfolioCollaboration extends PortfolioProjectSummary {
  contribution: string;
}

export interface PortfolioTeamMember {
  handle: string;
  displayName: string;
  avatarImage?: string;
  projectCount: number;
}

export interface Portfolio extends Profile {
  /** profiles.id (= auth.uid() de esa cuenta) — para que la página pueda saber si el visitante es el dueño. */
  id: string;
  /** profiles.created_at — para mostrar "Miembro desde <año>" en el header del perfil. */
  createdAt: string;
  projects: PortfolioProjectSummary[];
  /** Proyectos ajenos donde esta cuenta tiene un crédito confirmado. */
  collaborations: PortfolioCollaboration[];
  /** Solo para account_type='company' — gente con crédito confirmado en sus proyectos. */
  team?: PortfolioTeamMember[];

}

interface CollaborationJoinRow {
  contribution: string;
  project: Pick<ProjectRow, 'id' | 'slug' | 'name' | 'description' | 'masterplan_image' | 'project_type' | 'academic_year'> | null;
}

interface TeamJoinRow {
  profile: { handle: string; display_name: string; avatar_image: string | null } | null;
}

/**
 * Empresa actual de una persona (null = sin empresa). Un proyecto solo cuenta
 * en el portfolio de quien lo creó mientras siga en la empresa del proyecto.
 * `sb` se mantiene por la firma del plan, pero la lectura va con service role:
 * la RLS de company_members solo deja leer a miembros de la misma empresa y el
 * portfolio público lo ve gente anónima. Solo devuelve el company_id.
 */
export async function currentCompanyIdOf(_sb: SupabaseClient, userId: string): Promise<string | null> {
  const { data } = await createAdminClient()
    .from('company_members')
    .select('company_id')
    .eq('user_id', userId)
    .maybeSingle();
  return (data as { company_id: string } | null)?.company_id ?? null;
}

// Página pública de portfolio (/portfolio/[handle]) — perfil + los
// proyectos que su dueño marcó explícitamente como "mostrar en mi
// portfolio" (ver show_in_portfolio en supabase/schema.sql). Sin mock
// de fallback como getProjectBySlug: los perfiles son opt-in, así que
// mientras no haya Supabase configurado, ninguno existe.
export const getPortfolioByHandle = cache(async (handle: string): Promise<Portfolio | undefined> => {
  if (!SUPABASE_CONFIGURED) return undefined;

  const supabase = await createClient();

  const { data: profile } = await supabase.from('profiles').select('*').eq('handle', handle).maybeSingle();
  if (!profile) return undefined;
  const row = profile as ProfileRow;

  // Sin empresa actual no hay proyectos para mostrar.
  const companyId = await currentCompanyIdOf(supabase, row.id);

  const { data: projectRows } = companyId
    ? await supabase
        .from('projects')
        .select('id, slug, name, description, masterplan_image, project_type, academic_year, created_at')
        .eq('owner_id', row.id)
        .eq('company_id', companyId)
        .eq('show_in_portfolio', true)
        .eq('published', true)
        .order('created_at', { ascending: false })
    : { data: [] };

  const projects: PortfolioProjectSummary[] = ((projectRows ?? []) as Pick<ProjectRow,
    'id' | 'slug' | 'name' | 'description' | 'masterplan_image' | 'project_type' | 'academic_year'
  >[]).map(p => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description ?? '',
    masterplanImage: p.masterplan_image ?? '',
    projectType: p.project_type,
    academicYear: p.academic_year ?? undefined,
  }));

  // Proyectos ajenos donde esta cuenta tiene un crédito CONFIRMADO — la
  // policy "public read accepted collaborators" ya filtra por status en
  // la base, pero se repite acá para no depender solo de RLS.
  const { data: collaborationRows } = await supabase
    .from('project_collaborators')
    .select('contribution, project:projects(id, slug, name, description, masterplan_image, project_type, academic_year)')
    .eq('profile_id', row.id)
    .eq('status', 'accepted');

  const collaborations: PortfolioCollaboration[] = ((collaborationRows ?? []) as unknown as CollaborationJoinRow[])
    .filter(c => c.project)
    .map(c => ({
      id: c.project!.id,
      slug: c.project!.slug,
      name: c.project!.name,
      description: c.project!.description ?? '',
      masterplanImage: c.project!.masterplan_image ?? '',
      projectType: c.project!.project_type,
      academicYear: c.project!.academic_year ?? undefined,
      contribution: c.contribution,
    }));

  // "Equipo" de una empresa: no es una tabla propia — es la gente con
  // crédito confirmado en ALGUNO de sus proyectos, deduplicada acá.
  let team: PortfolioTeamMember[] | undefined;
  if (row.account_type === 'company') {
    const { data: teamRows } = companyId
      ? await supabase
          .from('project_collaborators')
          .select('profile:profiles(handle, display_name, avatar_image), project:projects!inner(owner_id, company_id)')
          .eq('project.owner_id', row.id)
          .eq('project.company_id', companyId)
          .eq('status', 'accepted')
      : { data: [] };

    const countByHandle = new Map<string, PortfolioTeamMember>();
    for (const r of ((teamRows ?? []) as unknown as TeamJoinRow[])) {
      if (!r.profile) continue;
      const existing = countByHandle.get(r.profile.handle);
      if (existing) {
        existing.projectCount += 1;
      } else {
        countByHandle.set(r.profile.handle, {
          handle: r.profile.handle,
          displayName: r.profile.display_name,
          avatarImage: r.profile.avatar_image ?? undefined,
          projectCount: 1,
        });
      }
    }
    team = Array.from(countByHandle.values()).sort((a, b) => b.projectCount - a.projectCount);
  }



  return {
    id: row.id,
    createdAt: row.created_at,
    handle: row.handle,
    displayName: row.display_name,
    accountType: row.account_type,
    headline: row.headline ?? null,
    license: row.license ?? null,
    availability: row.availability,
    bio: row.bio ?? null,
    avatarImage: row.avatar_image ?? null,
    bannerImage: row.banner_image ?? null,
    location: row.location ?? null,
    contactEmail: row.contact_email ?? undefined,
    whatsapp: row.whatsapp ?? undefined,
    linkedinUrl: row.linkedin_url ?? undefined,
    instagramUrl: row.instagram_url ?? undefined,
    websiteUrl: row.website_url ?? undefined,
    specialties: row.specialties?.length ? row.specialties : undefined,
    languages: row.languages?.length ? row.languages : undefined,
    skills: row.skills?.length ? row.skills : undefined,
    experiences: row.experiences?.length ? row.experiences : undefined,
    education: row.education?.length ? row.education : undefined,
    certifications: row.certifications?.length ? row.certifications : undefined,
    awards: row.awards?.length ? row.awards : undefined,
    isPublic: row.is_public,
    showContact: row.show_contact,
    isIndexed: row.is_indexed,
    featuredProjectId: row.featured_project_id,
    projects,
    collaborations,
    team,

  };
});

// /directorio — todos los perfiles públicos, para descubrir gente más
// allá de un link directo. Se cuenta solo lo que cada uno publicó en su
// portfolio (show_in_portfolio=true), no colaboraciones ajenas — es la
// señal de "cuánto trabajo propio tiene mostrado", no de actividad total.
// Filtra is_public=true (ver "Visibilidad" en el editor de perfil) — un
// perfil privado no aparece acá ni, por lo tanto, en sitemap.ts (que
// reusa esta misma función y además filtra isIndexed).
export const getPortfolioDirectory = cache(async (): Promise<DirectoryProfile[]> => {
  if (!SUPABASE_CONFIGURED) return [];

  const supabase = await createClient();

  const { data: profileRows } = await supabase
    .from('profiles')
    .select('id, handle, display_name, account_type, avatar_image, bio, location, is_indexed')
    .eq('is_public', true)
    .order('display_name');
  const profiles = (profileRows ?? []) as Pick<ProfileRow, 'id' | 'handle' | 'display_name' | 'account_type' | 'avatar_image' | 'bio' | 'location' | 'is_indexed'>[];
  if (profiles.length === 0) return [];

  const { data: projectRows } = await supabase
    .from('projects')
    .select('owner_id')
    .eq('show_in_portfolio', true)
    .eq('published', true)
    .in('owner_id', profiles.map(p => p.id));

  const countByOwner = new Map<string, number>();
  for (const p of (projectRows ?? [])) {
    countByOwner.set(p.owner_id, (countByOwner.get(p.owner_id) ?? 0) + 1);
  }

  return profiles.map(p => ({
    id: p.id,
    handle: p.handle,
    displayName: p.display_name,
    accountType: p.account_type,
    avatarImage: p.avatar_image ?? undefined,
    bio: p.bio ?? undefined,
    location: p.location ?? undefined,
    projectCount: countByOwner.get(p.id) ?? 0,
    isIndexed: p.is_indexed,
  }));
});

/** Cuántos perfiles trae el directorio de una. Uno más para saber si hay cola. */
export const DIRECTORY_PAGE_SIZE = 48;

export interface DirectorySearch {
  query?: string;
  accountType?: 'person' | 'company';
}

export interface DirectoryPage {
  profiles: DirectoryProfile[];
  /** true si la búsqueda da más de los que se devuelven: la UI avisa que hay que afinar. */
  hayMas: boolean;
}

/**
 * El directorio, buscado y acotado en la base.
 *
 * getPortfolioDirectory() trae TODOS los perfiles públicos sin límite y el
 * navegador filtra en memoria. Con pocos usuarios va bien y la búsqueda sale
 * instantánea; cuando sean miles, cada visita al directorio se baja la lista
 * entera para mostrar 48.
 *
 * Acá el filtro baja a Postgres (ilike sobre nombre, handle y ubicación) y se
 * pide una página. El cliente sigue filtrando al instante lo que ya tiene —
 * eso no se toca, porque es lo que hace que escribir se sienta inmediato—,
 * pero deja de ser la única barrera.
 */
export const searchPortfolioDirectory = cache(async (
  { query, accountType }: DirectorySearch = {}
): Promise<DirectoryPage> => {
  if (!SUPABASE_CONFIGURED) return { profiles: [], hayMas: false };

  const supabase = await createClient();

  let q = supabase
    .from('profiles')
    .select('id, handle, display_name, account_type, avatar_image, bio, location, is_indexed')
    .eq('is_public', true);

  if (accountType) q = q.eq('account_type', accountType);

  const termino = query?.trim();
  if (termino) {
    // Escapar los comodines de LIKE: sin esto un "%" tipeado por el usuario
    // matchea todo y una búsqueda cualquiera devuelve el directorio entero.
    const t = termino.replace(/[%_\\]/g, c => `\\${c}`);
    q = q.or(`display_name.ilike.%${t}%,handle.ilike.%${t}%,location.ilike.%${t}%`);
  }

  const { data } = await q.order('display_name').limit(DIRECTORY_PAGE_SIZE + 1);
  const filas = (data ?? []) as Pick<ProfileRow, 'id' | 'handle' | 'display_name' | 'account_type' | 'avatar_image' | 'bio' | 'location' | 'is_indexed'>[];

  const hayMas = filas.length > DIRECTORY_PAGE_SIZE;
  const visibles = hayMas ? filas.slice(0, DIRECTORY_PAGE_SIZE) : filas;
  if (visibles.length === 0) return { profiles: [], hayMas: false };

  const conteos = await contarProyectosPorDuenio(supabase, visibles.map(p => p.id));

  return {
    profiles: visibles.map(p => ({
      id: p.id,
      handle: p.handle,
      displayName: p.display_name,
      accountType: p.account_type,
      avatarImage: p.avatar_image ?? undefined,
      bio: p.bio ?? undefined,
      location: p.location ?? undefined,
      projectCount: conteos.get(p.id) ?? 0,
      isIndexed: p.is_indexed,
    })),
    hayMas,
  };
});

async function contarProyectosPorDuenio(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ownerIds: string[]
): Promise<Map<string, number>> {
  const { data } = await supabase
    .from('projects')
    .select('owner_id')
    .eq('show_in_portfolio', true)
    .eq('published', true)
    .in('owner_id', ownerIds);

  const conteos = new Map<string, number>();
  for (const p of (data ?? [])) {
    conteos.set(p.owner_id, (conteos.get(p.owner_id) ?? 0) + 1);
  }
  return conteos;
}

/**
 * Sólo los handles que van al sitemap.
 *
 * getPortfolioDirectory() trae el perfil entero (bio, avatar, ubicación) y
 * encima cuenta los proyectos de cada uno con una segunda consulta, para que
 * el sitemap termine usando nada más que el handle. Acá se pide lo que se
 * usa y se filtra is_indexed en la base en vez de en memoria.
 */
export const getIndexableProfileHandles = cache(async (): Promise<string[]> => {
  if (!SUPABASE_CONFIGURED) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from('profiles')
    .select('handle')
    .eq('is_public', true)
    .eq('is_indexed', true)
    .order('handle');
  return (data ?? []).map(p => p.handle as string);
});

type ProfileJoinRow = Pick<ProfileRow, 'id' | 'handle' | 'display_name' | 'account_type' | 'avatar_image' | 'bio' | 'location'>;

async function toDirectoryProfiles(profiles: ProfileJoinRow[]): Promise<DirectoryProfile[]> {
  if (profiles.length === 0) return [];
  const supabase = await createClient();
  const { data: projectRows } = await supabase
    .from('projects')
    .select('owner_id')
    .eq('show_in_portfolio', true)
    .eq('published', true)
    .in('owner_id', profiles.map(p => p.id));

  const countByOwner = new Map<string, number>();
  for (const p of (projectRows ?? [])) {
    countByOwner.set(p.owner_id, (countByOwner.get(p.owner_id) ?? 0) + 1);
  }

  return profiles.map(p => ({
    id: p.id,
    handle: p.handle,
    displayName: p.display_name,
    accountType: p.account_type,
    avatarImage: p.avatar_image ?? undefined,
    bio: p.bio ?? undefined,
    location: p.location ?? undefined,
    projectCount: countByOwner.get(p.id) ?? 0,
  }));
}

// A quién sigue el visitante logueado — para pintar el estado inicial
// correcto de FollowButton en listas (directorio, seguidores, siguiendo)
// sin que cada card tenga que pedirlo por separado.
export async function getFollowingSet(viewerId: string): Promise<Set<string>> {
  const supabase = await createClient();
  const { data: rows } = await supabase.from('follows').select('following_id').eq('follower_id', viewerId);
  return new Set((rows ?? []).map(r => r.following_id));
}

// /portfolio/[handle]/seguidores y /siguiendo — listas clickeables en vez
// de solo el contador plano que había antes en el hero del perfil.
export const getFollowers = cache(async (profileId: string): Promise<DirectoryProfile[]> => {
  if (!SUPABASE_CONFIGURED) return [];
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from('follows')
    .select('follower:profiles!follows_follower_id_fkey(id, handle, display_name, account_type, avatar_image, bio, location)')
    .eq('following_id', profileId);
  const profiles = ((rows ?? []) as unknown as { follower: ProfileJoinRow | null }[])
    .map(r => r.follower).filter((p): p is ProfileJoinRow => !!p);
  return toDirectoryProfiles(profiles);
});

export const getFollowing = cache(async (profileId: string): Promise<DirectoryProfile[]> => {
  if (!SUPABASE_CONFIGURED) return [];
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from('follows')
    .select('following:profiles!follows_following_id_fkey(id, handle, display_name, account_type, avatar_image, bio, location)')
    .eq('follower_id', profileId);
  const profiles = ((rows ?? []) as unknown as { following: ProfileJoinRow | null }[])
    .map(r => r.following).filter((p): p is ProfileJoinRow => !!p);
  return toDirectoryProfiles(profiles);
});
