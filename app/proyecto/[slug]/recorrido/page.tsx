import { alternatesFor } from '@/lib/i18n/alternates';
import { getLocale, getT } from '@/lib/i18n/server';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import ProjectTourWrapper from '@/components/tour/ProjectTourWrapper';
import { getSiteProjectBySlug } from '@/data/project-repository';
import { getSunAzimuths } from '@/lib/sun-position';
import { getProjectTypeConfig } from '@/lib/project-types';
import { getProjectBasePath } from '@/lib/project-base-path';
import { resolveSiteDisplay, unitTourHref, unitsPageHref } from '@/lib/site-display';
import { buildProjectTour, findTourTarget, resolveTourEntry, toChapterView } from '@/lib/project-tour';

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ capitulo?: string; escena?: string; focus?: string; embed?: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const locale = await getLocale();
  const project = await getSiteProjectBySlug(slug);
  const t = await getT();
  if (!project) return { title: t('sitio.paginas.proyectoNoEncontrado') };
  return {
    alternates: await alternatesFor(slug, '/recorrido', project.locales, locale),
    title: t('sitio.paginas.titulo', { nombre: project.name, seccion: t('sitio.paginas.recorridoTitulo') }),
    description: t('sitio.paginas.recorridoDescripcion', { nombre: project.name }),
  };
}

// El recorrido 360° de todo el proyecto, en capítulos: espacios comunes,
// amenities de cada torre y una unidad por tipología (ver lib/project-tour).
// Links: ?capitulo=&escena= (lo que escribe el visor al moverse), ?focus=
// (viejo, busca en espacios comunes) y ?embed=true (un capítulo suelto, para
// el iframe de AmenitiesTab).
export default async function RecorridoPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const query = await searchParams;
  const project = await getSiteProjectBySlug(slug);
  if (!project) notFound();

  const t = await getT();
  const all = buildProjectTour(project, { common: t('sitio.recorrido.espaciosComunes'), amenities: t('sitio.recorrido.amenities') });

  // Recorrido del proyecto apagado: los links viejos no dan 404, van al 360° de la
  // unidad (o al listado). ?embed=true sigue sirviendo el capítulo suelto, y un link a
  // una amenity (desde su ficha) se sirve como capítulo suelto con el chrome normal.
  let entryQuery = query;
  if (!resolveSiteDisplay(project).projectTour && query.embed !== 'true') {
    if (findTourTarget(all, query)?.kind === 'amenities') {
      entryQuery = { ...query, embed: 'true' };
    } else {
      const base = await getProjectBasePath(slug);
      redirect(unitTourHref(project, base) ?? unitsPageHref(project, base));
    }
  }

  const entry = resolveTourEntry(all, entryQuery);
  if (!entry) notFound();

  const basePath = await getProjectBasePath(slug);
  const typeConfig = getProjectTypeConfig(project.projectType, project.saleMode);
  const miniMapLabels = { base: t('resto.tour.minimapa.plantaBaja'), baseShort: t('resto.tour.minimapa.pb') };
  // Con el listado apagado, "Ver unidades" de cada tipología va al plano de unidades.
  const unitsListHref = resolveSiteDisplay(project).unitsList ? undefined : unitsPageHref(project, basePath);
  const chapters = entry.chapters.map(c => toChapterView(c, { project, basePath, miniMapLabels, unitsListHref }));
  const sunAzimuths = project.latitude != null ? getSunAzimuths(project.latitude) : null;

  return (
    <ProjectTourWrapper
      projectSlug={slug}
      mode={entry.mode}
      chapters={chapters}
      initialChapterId={entry.chapterId}
      initialNodeId={entry.nodeId}
      sunAzimuths={sunAzimuths}
      showLeads={typeConfig.showLeads}
      showStatus={typeConfig.showStatus}
      embed={query.embed === 'true'}
      look={project.projectTourSettings?.look === 'theme' ? 'theme' : 'glass'}
    />
  );
}
