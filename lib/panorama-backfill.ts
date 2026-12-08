import type { TourData, TourNode } from '@/types';

// Partes puras del script que completa la versión liviana de las panorámicas
// ya subidas (scripts/backfill-panorama-previews.ts). Regla de la casa: solo
// se completa lo que falta, nunca se pisa algo cargado.

export function nodesMissingPreview(tour: TourData | null | undefined): TourNode[] {
  if (!tour || !Array.isArray(tour.nodes)) return [];
  return tour.nodes.filter(n => !n.previewUrl && !!n.imageUrl);
}

/** `previews`: URL completa → URL liviana. */
export function fillPreviews(tour: TourData, previews: Record<string, string>): TourData {
  return {
    ...tour,
    nodes: tour.nodes.map(n => (!n.previewUrl && previews[n.imageUrl] ? { ...n, previewUrl: previews[n.imageUrl] } : n)),
  };
}

export function previewPathFor(path: string): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  const base = dot > slash ? path.slice(0, dot) : path;
  return `${base}-preview.jpg`;
}

/** Path dentro del bucket de una URL pública de Supabase Storage, o null si la imagen está en otro lado. */
export function storagePathFromPublicUrl(url: string, bucket: string): string | null {
  const marker = `/storage/v1/object/public/${bucket}/`;
  const at = url.indexOf(marker);
  return at < 0 ? null : decodeURIComponent(url.slice(at + marker.length).split('?')[0]);
}

/**
 * Todas las filas de una consulta, de a páginas: PostgREST corta cada
 * respuesta (1000 filas por defecto) sin avisar. `fetchPage` recibe el rango
 * inclusivo, como `.range(from, to)`; conviene que ordene por id.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    all.push(...page);
    if (page.length < pageSize) return all;
  }
}
