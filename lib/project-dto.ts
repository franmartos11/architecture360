import type { Project } from '@/types';

// Lo que cada vista cliente de una subpágina usa del proyecto. Antes las
// páginas les pasaban el `project` entero y viajaba completo en el HTML
// (payload RSC) de cada visita: FAQ, calidades, avance de obra, tour,
// descripción, traducciones… Con Pick, si una vista empieza a usar un campo
// que no está en su lista, TypeScript lo marca.
export const AERIAL_FIELDS = ['aerialSlides', 'amenities', 'buildings', 'location', 'masterplanImage', 'name', 'pointsOfInterest', 'projectType', 'saleMode', 'units'] as const;
export const LOCATION_FIELDS = ['latitude', 'location', 'longitude', 'name', 'pointsOfInterest', 'projectType', 'saleMode', 'slug'] as const;
export const UNITS_LIST_FIELDS = ['aerialSlides', 'buildings', 'name', 'projectType', 'saleMode', 'slug', 'units'] as const;
export const AMENITIES_FIELDS = ['amenities', 'buildings', 'projectType', 'saleMode', 'slug'] as const;

export type AerialProject = Pick<Project, (typeof AERIAL_FIELDS)[number]>;
export type LocationProject = Pick<Project, (typeof LOCATION_FIELDS)[number]>;
export type UnitsListProject = Pick<Project, (typeof UNITS_LIST_FIELDS)[number]>;
export type AmenitiesProject = Pick<Project, (typeof AMENITIES_FIELDS)[number]>;

export function pickProject<K extends keyof Project>(project: Project, keys: readonly K[]): Pick<Project, K> {
  const out = {} as Pick<Project, K>;
  for (const k of keys) out[k] = project[k];
  return out;
}
