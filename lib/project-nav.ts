import { crearT } from '@/lib/i18n/t';
import type { Locale } from '@/lib/i18n/locales';
// Navegación del sitio público de un proyecto — una sola fuente para los
// links de la barra global (components/ui/Navbar.tsx) y del menú único
// (components/ui/ProjectMenu.tsx).

export interface ProjectNavInfo {
  projectName: string;
  hasTour: boolean;
  /** Tipo "casa": una sola unidad — el link va directo a ella y se llama como la casa. */
  singleUnit?: { buildingId: string; unitId: string; label: string };
  /** Plural de unitLabel ("Unidades", "Lotes"…) para el link cuando no hay singleUnit. */
  unitsLabel: string;
  projectSlug: string;
  /** Ciudad bajo la marca ("SALTA") — la primera parte de project.location. */
  projectLocation?: string;
  /** El propósito del proyecto captura leads — si no, no hay "Contactar". */
  showLeads: boolean;
  /** El sitio tiene el chat con el asistente — en la ficha del celular reemplaza al botón de WhatsApp. */
  hasChat?: boolean;
  /** Los botones del asistente también van en el celular (site_display.chatMobile). */
  chatMobile?: boolean;
  /** PDF del brief del proyecto — si hay, el menú ofrece "Descargar brief". */
  briefUrl?: string;
  /** Unidades disponibles — solo cuando el proyecto muestra estado de venta. */
  unitsAvailable?: number;
  /** Cantidad real de amenities — para "N espacios comunes" en las migas. */
  amenitiesCount: number;
  // has*: la barra y el menú ofrecen la sección. Es "tiene contenido" (ver
  // lib/project-content.ts), salvo en la vista previa del borrador, donde
  // van todas: el dueño entra a las vacías y ve su mensaje de "Todavía no hay…".
  hasAmenities: boolean;
  /** Mapa o puntos de interés. */
  hasLocation: boolean;
  hasUnits: boolean;
  /** El sitio ofrece el listado /unidades; apagado, "Unidades" sale de la barra y sus links llevan al plano. */
  unitsList: boolean;
  /** Nombre de cada edificio por id — para "Plantas · Torre A" en la barra. */
  buildingNames: Record<string, string>;
  /** Tarjetas de "Explorar 3D" del menú. plans: el primer edificio con plano. */
  explore: {
    /** Vista aérea o imagen de masterplan (o borrador) — si no, no hay tarjeta "Fachada". */
    hasFacade: boolean;
    facadeImage?: string;
    /** "4 ángulos" — bajada de la tarjeta en el selector de las migas. */
    facadeDetail?: string;
    plans?: { buildingId: string; image?: string; label: string; detail?: string };
    tourImage?: string;
    tourDetail?: string;
  };
}

export function projectNavHrefs(
  basePath: string,
  singleUnit?: ProjectNavInfo['singleUnit'],
  plansBuildingId?: string,
  unitsList = true,
) {
  return {
    // Con el fallback a "/" solo el inicio: el resto concatena sobre el
    // basePath crudo ('' en subdominio, "/proyecto/slug" en el dominio raíz).
    home: basePath || '/',
    masterplan: `${basePath}/masterplan`,
    tour: `${basePath}/recorrido`,
    units: singleUnit
      ? `${basePath}/edificio/${singleUnit.buildingId}/unidad/${singleUnit.unitId}`
      : !unitsList && plansBuildingId
        ? `${basePath}/edificio/${plansBuildingId}`
        : `${basePath}/unidades`,
    amenities: `${basePath}/amenities`,
    location: `${basePath}/ubicacion`,
    calculator: `${basePath}#cotizador`,
    // Sobre el inicio y no sobre el basePath crudo: en subdominio quedaría
    // "#avance" a secas y desde /unidades llevaría a /unidades#avance.
    progress: `${basePath || '/'}#avance`,
    plans: plansBuildingId ? `${basePath}/edificio/${plansBuildingId}` : undefined,
  };
}

// Dónde está el usuario, para la barra mínima: "Explorar 3D / Plantas" o
// "Unidades · 21 disponibles". null fuera de las secciones conocidas.
/** Grupo de las vistas de Explorar 3D en las migas. */
export const EXPLORE_GROUP = 'Explorar 3D';

export function exploreGroup(locale: Locale = 'es'): string {
  return crearT(locale)('nav.explorar3d');
}

export function projectSectionFor(
  pathname: string,
  basePath: string,
  info: ProjectNavInfo,
  locale: Locale = 'es',
): { group?: string; label: string; detail?: string } | null {
  const t = crearT(locale);
  const group = exploreGroup(locale);
  const rel = (basePath && pathname.startsWith(basePath) ? pathname.slice(basePath.length) : pathname).replace(/\/+$/, '');
  if (rel === '') return { label: t('nav.proyecto') };
  if (rel === '/unidades') {
    return {
      label: info.unitsLabel,
      detail: info.unitsAvailable != null ? t('unidades.disponibles', { count: info.unitsAvailable }) : undefined,
    };
  }
  if (rel === '/amenities') {
    return {
      label: t('nav.amenities'),
      detail: info.amenitiesCount ? t('nav.espaciosComunes', { count: info.amenitiesCount }) : undefined,
    };
  }
  if (rel === '/ubicacion') return { label: t('nav.ubicacion') };
  if (rel === '/masterplan') return { group, label: t('nav.fachada') };
  if (rel === '/recorrido') return { group, label: t('nav.recorrido360') };
  const buildingTour = rel.match(/^\/edificio\/([^/]+)\/recorrido$/);
  if (buildingTour) {
    return { group, label: t('nav.recorrido360'), detail: buildingDetail(info, buildingTour[1]) };
  }
  const building = rel.match(/^\/edificio\/([^/]+)$/);
  if (building) {
    return { group, label: info.explore.plans?.label ?? t('nav.plantas'), detail: buildingDetail(info, building[1]) };
  }
  // Ficha de una unidad: "Unidades / 101". En una casa (una sola unidad)
  // la unidad ES la sección.
  const unit = rel.match(/^\/edificio\/[^/]+\/unidad\/([^/]+)$/);
  if (unit) {
    if (info.singleUnit) return { label: info.singleUnit.label };
    return { group: info.unitsLabel, label: decodeURIComponent(unit[1]) };
  }
  return null;
}

// Con una sola torre su nombre suele ser el del proyecto: repetirlo en las
// migas no dice nada.
function buildingDetail(info: ProjectNavInfo, buildingId: string): string | undefined {
  return Object.keys(info.buildingNames).length > 1 ? info.buildingNames[buildingId] : undefined;
}
