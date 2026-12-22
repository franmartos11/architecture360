import { canonicalProjectType, getProjectTypeConfig } from '@/lib/project-types';
import { buildProjectTour, type ProjectTourSource } from '@/lib/project-tour';
import { unitPathSegment } from '@/lib/site-unit';
import type { CombinedPlan, Project, Unit } from '@/types';

/** Lo que hace falta del proyecto para resolver qué muestra el sitio. */
export type SiteDisplaySource = Pick<Project, 'projectType' | 'saleMode' | 'siteDisplay' | 'units' | 'buildings'>;

export interface ResolvedSiteDisplay {
  projectTour: boolean;
  /** null = el sitio muestra una imagen por edificio. */
  combinedPlan: CombinedPlan | null;
  unitsList: boolean;
  /** Edificio al que lleva "Plano de unidades" / "Unidades" sin listado; null si no hay plano. */
  plansBuildingId: string | null;
  /** Apagado, el visor 360 cambia de vista con un fundido simple, sin vuelo. */
  tourTransitions: boolean;
  /** Prendido, el Asistente IA también muestra sus botones en el celular. */
  chatMobile: boolean;
}

/** ¿Se ofrece un plano conjunto? Solo en proyectos sin pisos y con unidades propias (dúplex, no casas) con más de un edificio. */
function offered(p: SiteDisplaySource): boolean {
  const cfg = getProjectTypeConfig(p.projectType, p.saleMode);
  return !cfg.hasFloorStep && cfg.hasUnitStep && p.buildings.length > 1;
}

/** Unidades sin entrada en el plano conjunto. Las claves sobrantes (unidades borradas) no importan. */
function unplacedUnits(p: SiteDisplaySource): Unit[] {
  const placed = p.siteDisplay?.combinedPlan?.units ?? {};
  return p.units.filter(u => !placed[u.dbId]);
}

export function combinedPlanStatus(p: SiteDisplaySource): { offered: boolean; missingImage: boolean; unplaced: Unit[] } {
  return {
    offered: offered(p),
    missingImage: !p.siteDisplay?.combinedPlan?.imageUrl,
    unplaced: unplacedUnits(p),
  };
}

export function resolveSiteDisplay(p: SiteDisplaySource): ResolvedSiteDisplay {
  const saved = p.siteDisplay ?? null;
  const typeConfig = getProjectTypeConfig(p.projectType, p.saleMode);

  const projectTour = saved?.projectTour ?? canonicalProjectType(p.projectType) !== 'duplex';

  const plan = saved?.combinedPlan;
  const combinedPlan =
    plan && offered(p) && saved?.unitsPlan === 'combined' && plan.imageUrl && unplacedUnits(p).length === 0
      ? plan
      : null;

  // Una casa no tiene plano propio (su edificio redirige a la ficha).
  const plansBuildingId = !typeConfig.hasUnitStep
    ? null
    : combinedPlan
      ? (p.buildings[0]?.id ?? null)
      : (p.buildings.find(b => b.floors.some(f => f.planImage))?.id ?? null);

  // Sin ningún plano al que llevar, el listado no se puede apagar.
  const unitsList = (saved?.unitsList ?? true) || plansBuildingId === null;

  const tourTransitions = saved?.tourTransitions ?? true;
  const chatMobile = saved?.chatMobile ?? false;

  return { projectTour, combinedPlan, unitsList, plansBuildingId, tourTransitions, chatMobile };
}

/** Adónde lleva "Unidades": el listado, o el plano de unidades si el listado está apagado. */
export function unitsPageHref(p: SiteDisplaySource, basePath: string): string {
  const r = resolveSiteDisplay(p);
  return r.unitsList ? `${basePath}/unidades` : `${basePath}/edificio/${r.plansBuildingId}`;
}

/**
 * Ficha de la unidad representativa en ?tab=tour360 si hay una sola tipología con 360
 * (por nombre de modelo, juntando dúplex); unitsPageHref si hay varias; null si ninguna
 * unidad tiene 360. Ignora capítulos ocultos y el interruptor del recorrido.
 */
export function unitTourHref(p: SiteDisplaySource & ProjectTourSource, basePath: string): string | null {
  const typologies = buildProjectTour(p).filter(c => c.kind === 'typology' && c.typology);
  if (typologies.length === 0) return null;
  // Mismo criterio que project-tour: el modelo se compara sin mayúsculas ni espacios de más.
  const models = new Set(typologies.map(c => c.typology!.modelName.trim().toLowerCase()));
  if (models.size > 1) return unitsPageHref(p, basePath);
  const unit = typologies[0].typology!.unit;
  return `${basePath}/edificio/${unit.buildingId}/unidad/${encodeURIComponent(unitPathSegment(unit, p.units))}?tab=tour360`;
}
