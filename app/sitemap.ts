import { FEATURES } from '@/lib/features';
import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { getPublicProjectBySlug } from '@/data/project-repository';
import { getIndexableProfileHandles } from '@/data/profile-repository';
import { resolveProjectSlugForHost } from '@/lib/project-host';
import { DEFAULT_PROJECT_SLUG } from '@/lib/constants';
import type { Project } from '@/types';
import { projectHasContent } from '@/lib/project-content';
import { resolveSiteDisplay } from '@/lib/site-display';
import { siteUrl } from '@/lib/site-url';

const SITE_URL = siteUrl();

/**
 * Hay un sitemap por origin, no uno solo.
 *
 * Con NEXT_PUBLIC_ROOT_DOMAIN activo, el proyecto de cada cliente vive en su
 * propio subdominio, que para un buscador es otro sitio. Un sitemap central
 * no puede listarlos: las URLs de otro origin se ignoran. Antes esto devolvía
 * siempre el del dominio raíz, así que de todos los proyectos se indexaba uno
 * solo (DEFAULT_PROJECT_SLUG) y el resto quedaba afuera salvo que un buscador
 * los encontrara por su cuenta.
 *
 * Ahora mira el Host: si el visitante vino por el subdominio de un proyecto,
 * devuelve el de ESE proyecto (mismo criterio que getProjectBasePath usa para
 * los links); si vino por el dominio raíz, el de siempre. El proxy deja pasar
 * /sitemap.xml sin reescribir, así que acá llega el host real.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const host = (await headers()).get('host');
  const slugDeSubdominio = host ? await resolveProjectSlugForHost(host) : null;

  if (slugDeSubdominio) {
    const project = await getPublicProjectBySlug(slugDeSubdominio);
    // Sin proyecto, o sin publicar: no hay nada que ofrecerle a un buscador.
    if (!project) return [];
    return rutasDelProyecto(project, `${protocoloDe(host!)}://${host}`);
  }

  return sitemapDelDominioRaiz();
}

const protocoloDe = (host: string) => (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');

/**
 * Las rutas públicas de un proyecto colgadas del origin que se le pase: su
 * subdominio propio, o el dominio raíz con el prefijo /proyecto/[slug].
 */
function rutasDelProyecto(project: Project, base: string): MetadataRoute.Sitemap {
  // Con otros idiomas activados, las mismas páginas con su prefijo (/en).
  const otros = (project.locales ?? ['es']).filter((l) => l !== 'es');
  const enCastellano = rutasEnUnIdioma(project, base);
  return [...enCastellano, ...otros.flatMap((l) => rutasEnUnIdioma(project, `${base}/${l}`))];
}

function rutasEnUnIdioma(project: Project, base: string): MetadataRoute.Sitemap {
  // Solo las secciones con contenido: las vacías dan 404 (ver
  // lib/project-content.ts, la misma regla que usa la barra).
  const content = projectHasContent(project);
  const rutas: MetadataRoute.Sitemap = [{ url: base, changeFrequency: 'weekly', priority: 0.9 }];
  if (content.facade) rutas.push({ url: `${base}/masterplan`, changeFrequency: 'weekly', priority: 0.8 });
  // Con el listado apagado /unidades redirige: no se ofrece a los buscadores.
  if (content.units && resolveSiteDisplay(project).unitsList) rutas.push({ url: `${base}/unidades`, changeFrequency: 'weekly', priority: 0.8 });
  if (content.tour) rutas.push({ url: `${base}/recorrido`, changeFrequency: 'monthly', priority: 0.6 });
  if (content.amenities) rutas.push({ url: `${base}/amenities`, changeFrequency: 'monthly', priority: 0.6 });
  if (content.location) rutas.push({ url: `${base}/ubicacion`, changeFrequency: 'monthly', priority: 0.6 });
  // Con el plano conjunto todos los edificios muestran la misma página: solo se lista una.
  const display = resolveSiteDisplay(project);
  const edificios = display.combinedPlan
    ? project.buildings.filter(b => b.id === display.plansBuildingId)
    : project.buildings;
  for (const building of edificios) {
    rutas.push({ url: `${base}/edificio/${building.id}`, changeFrequency: 'weekly', priority: 0.7 });
  }

  return rutas;
}

async function sitemapDelDominioRaiz(): Promise<MetadataRoute.Sitemap> {
  // Filtra is_public y is_indexed en la base: quien apagó "Aparecer en
  // buscadores" sigue listado en /directorio pero no acá.
  const handles = await getIndexableProfileHandles();
  const profileRoutes: MetadataRoute.Sitemap = [
    ...(FEATURES.social ? [{ url: `${SITE_URL}/directorio`, changeFrequency: 'daily' as const, priority: 0.5 }] : []),
    ...handles.map(handle => ({
      url: `${SITE_URL}/portfolio/${handle}`,
      changeFrequency: 'weekly' as const,
      priority: 0.4,
    })),
  ];

  const project = await getPublicProjectBySlug(DEFAULT_PROJECT_SLUG);
  if (!project) return [{ url: SITE_URL, lastModified: new Date() }, ...profileRoutes];

  return [
    { url: SITE_URL, changeFrequency: 'monthly', priority: 1 },
    ...rutasDelProyecto(project, `${SITE_URL}/proyecto/${project.slug}`),
    ...profileRoutes,
  ];
}
