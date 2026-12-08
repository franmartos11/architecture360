import { alternatesFor } from '@/lib/i18n/alternates';
import { getLocale, getT } from '@/lib/i18n/server';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getSiteProjectBySlug } from '@/data/project-repository';
import { getProjectTypeConfig } from '@/lib/project-types';
import { getProjectBasePath } from '@/lib/project-base-path';

interface PageProps {
  params: Promise<{ slug: string; buildingId: string }>;
  searchParams: Promise<{ focus?: string; embed?: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug, buildingId } = await params;
  const locale = await getLocale();
  const project = await getSiteProjectBySlug(slug);
  const t = await getT();
  if (!project) return { title: t('sitio.paginas.proyectoNoEncontrado') };
  const typeConfig = getProjectTypeConfig(project.projectType, project.saleMode, locale);
  const building = project.buildings.find(b => b.id === buildingId);
  if (!building) {
    return { title: t(typeConfig.buildingLabelGender === 'f' ? 'sitio.paginas.edificioNoEncontrada' : 'sitio.paginas.edificioNoEncontrado', { edificio: typeConfig.buildingLabel }) };
  }
  return {
    alternates: await alternatesFor(slug, `/edificio/${buildingId}/recorrido`, project.locales, locale),
    title: t('sitio.paginas.titulo', { nombre: building.name, seccion: t('sitio.paginas.amenities360') }),
    description: t('sitio.paginas.edificioRecorridoDescripcion', { nombre: building.name }),
  };
}

// El recorrido de amenities de cada torre ahora es un capítulo del recorrido
// del proyecto: este link (botones viejos, iframes, Google) lleva ahí.
export default async function BuildingTourPage({ params, searchParams }: PageProps) {
  const { slug, buildingId } = await params;
  const { focus, embed } = await searchParams;
  const project = await getSiteProjectBySlug(slug);
  const building = project?.buildings.find(b => b.id === buildingId);
  if (!building || !building.amenitiesTour?.nodes.length) notFound();

  const basePath = await getProjectBasePath(slug);
  const query = new URLSearchParams({ capitulo: `amenities-${buildingId}` });
  if (focus) query.set('escena', focus);
  if (embed === 'true') query.set('embed', 'true');
  redirect(`${basePath}/recorrido?${query.toString()}`);
}
