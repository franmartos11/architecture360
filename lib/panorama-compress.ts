import type { TourData } from '@/types';
import { REENCODE_MAX_RATIO } from './panorama.ts';
import { fillPreviews } from './panorama-backfill.ts';

// Partes puras del script que pasa las panorámicas ya subidas a JPEG liviana
// (scripts/compress-panoramas.ts). Las PNG de D5 pesan ~11 MB; en JPEG 90 a
// la misma resolución, ~0,7 MB sin diferencia visible.

export type MigrationAction = 'reencode' | 'copy' | 'skip';

const YEARLY = 'max-age=31536000';
const MIGRATED_SUFFIX = '-opt.jpg';

/**
 * Qué hacer con una panorámica: re-encodearla (lo que no es JPEG, o una JPEG
 * que achica a ≤ 70 %), copiarla tal cual a una ruta con caché de un año (si
 * hoy no la tiene), o dejarla. `encodedBytes` null = corrida de prueba, sin
 * bajar nada: una JPEG cuenta como "probaría re-encodear".
 */
export function migrationAction(
  info: { contentType: string; bytes: number; cacheControl: string | null },
  encodedBytes: number | null,
): MigrationAction {
  if (info.contentType !== 'image/jpeg') return 'reencode';
  if (encodedBytes == null || encodedBytes <= info.bytes * REENCODE_MAX_RATIO) return 'reencode';
  return info.cacheControl?.includes(YEARLY) ? 'skip' : 'copy';
}

export function migratedPathFor(path: string): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  const base = dot > slash ? path.slice(0, dot) : path;
  return `${base}${MIGRATED_SUFFIX}`;
}

export function isMigratedPath(path: string): boolean {
  return path.endsWith(MIGRATED_SUFFIX);
}

/** Cambia cada imageUrl según `urlMap` y completa la liviana que falte (por la URL nueva); nunca pisa una liviana cargada. */
export function rewriteTour(tour: TourData, urlMap: Record<string, string>, previews: Record<string, string>): TourData {
  const moved = {
    ...tour,
    nodes: tour.nodes.map(n => (urlMap[n.imageUrl] ? { ...n, imageUrl: urlMap[n.imageUrl] } : n)),
  };
  return fillPreviews(moved, previews);
}

export function rewriteUrl(value: string | null, urlMap: Record<string, string>): string | null {
  return value != null && urlMap[value] ? urlMap[value] : value;
}

/** ¿Aparece la URL en alguna fila (cada una como JSON)? Busca tal cual y como queda escapada adentro de un string JSON. */
export function isReferenced(url: string, rowsJson: string[]): boolean {
  const escaped = JSON.stringify(url).slice(1, -1);
  return rowsJson.some(row => row.includes(url) || row.includes(escaped));
}
