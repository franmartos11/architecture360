/**
 * Completa la versión liviana (previewUrl) de las panorámicas 360° que se
 * subieron antes de que existiera, para que el visor arranque rápido.
 *
 * Recorre projects.common_areas_tour, buildings.amenities_tour y
 * units.tour_data. Por cada panorámica sin liviana: la baja, arma una JPEG de
 * 1024 × 512 a calidad 60 y la sube al lado de la original
 * ("…-preview.jpg"), con caché de un año.
 *
 * Solo completa lo que falta: antes de escribir cada fila la vuelve a leer y
 * nunca pisa un previewUrl que ya esté.
 *
 * Requiere NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en .env.local.
 *
 * Uso:
 *   pnpm backfill:previews              → solo muestra qué haría (no escribe nada)
 *   pnpm backfill:previews --apply      → genera las livianas y guarda los recorridos
 *   pnpm backfill:previews --recache    → además re-sube cada original con caché de
 *                                         un año (pisa el archivo con los mismos bytes)
 */
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { nodesMissingPreview, fillPreviews, previewPathFor, storagePathFromPublicUrl, fetchAllPages } from '../lib/panorama-backfill.ts';
import type { TourData } from '../types/index.ts';

const BUCKET = 'project-media';
const CACHE_SECONDS = '31536000';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('✗ Faltan NEXT_PUBLIC_SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY en .env.local.');
  process.exit(1);
}

const args = new Set(process.argv.slice(2));
const recache = args.has('--recache');
const apply = args.has('--apply') || recache;

const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

const TABLES = [
  { table: 'projects', column: 'common_areas_tour' },
  { table: 'buildings', column: 'amenities_tour' },
  { table: 'units', column: 'tour_data' },
] as const;

const previews: Record<string, string> = {};
const failures: string[] = [];
let created = 0;
let recached = 0;
let rowsTouched = 0;

async function makePreview(imageUrl: string): Promise<string | null> {
  if (previews[imageUrl]) return previews[imageUrl];
  const path = storagePathFromPublicUrl(imageUrl, BUCKET);
  if (!path) {
    failures.push(`${imageUrl}: no está en el bucket ${BUCKET}, se deja como está`);
    return null;
  }
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status} al bajarla`);
    const original = Buffer.from(await res.arrayBuffer());
    const small = await sharp(original).resize(1024, 512, { fit: 'fill' }).jpeg({ quality: 60 }).toBuffer();
    const previewPath = previewPathFor(path);
    const { error } = await supabase.storage.from(BUCKET).upload(previewPath, small, {
      contentType: 'image/jpeg',
      cacheControl: CACHE_SECONDS,
      upsert: false,
    });
    // Ya existe de una corrida anterior que se cortó: se usa esa.
    if (error && !/exists|duplicate/i.test(error.message)) throw new Error(error.message);
    if (!error) created += 1;

    if (recache) {
      const contentType = res.headers.get('content-type') ?? 'image/jpeg';
      const { error: reErr } = await supabase.storage.from(BUCKET).update(path, original, { contentType, cacheControl: CACHE_SECONDS });
      if (reErr) failures.push(`${imageUrl}: no se pudo re-subir con caché (${reErr.message})`);
      else recached += 1;
    }

    const previewUrl = supabase.storage.from(BUCKET).getPublicUrl(previewPath).data.publicUrl;
    previews[imageUrl] = previewUrl;
    return previewUrl;
  } catch (err) {
    failures.push(`${imageUrl}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function main() {
  console.log(apply
    ? `→ Generando livianas${recache ? ' y re-subiendo originales con caché' : ''}…`
    : '→ Prueba: no se escribe nada. Corré con --apply para hacerlo.');

  for (const { table, column } of TABLES) {
    let rows: Record<string, unknown>[];
    try {
      // De a páginas: cada respuesta trae como mucho 1000 filas.
      rows = await fetchAllPages(async (from, to) => {
        const res = await supabase.from(table).select(`id, ${column}`).not(column, 'is', null).order('id').range(from, to);
        return { data: res.data as unknown as Record<string, unknown>[] | null, error: res.error };
      });
    } catch (err) {
      console.error(`✗ ${table}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    for (const row of rows) {
      const tour = row[column] as TourData | null;
      const missing = nodesMissingPreview(tour);
      if (missing.length === 0) continue;
      console.log(`  ${table} ${row.id}: ${missing.length} sin liviana`);
      if (!apply) continue;

      for (const n of missing) await makePreview(n.imageUrl);

      // Se vuelve a leer justo antes de escribir: si alguien guardó en el
      // medio, se completa sobre lo nuevo y no se pisa nada.
      const { data: fresh, error: readErr } = await supabase.from(table).select(column).eq('id', row.id as string).maybeSingle();
      const current = (fresh as Record<string, unknown> | null)?.[column] as TourData | null | undefined;
      if (readErr || !current) {
        failures.push(`${table} ${row.id}: no se pudo releer (${readErr?.message ?? 'vacío'})`);
        continue;
      }
      const next = fillPreviews(current, previews);
      if (JSON.stringify(next) === JSON.stringify(current)) continue;
      const { error: writeErr } = await supabase.from(table).update({ [column]: next }).eq('id', row.id as string);
      if (writeErr) failures.push(`${table} ${row.id}: ${writeErr.message}`);
      else rowsTouched += 1;
    }
  }

  console.log(`\n✓ Filas actualizadas: ${rowsTouched} · livianas creadas: ${created}${recache ? ` · originales re-subidas: ${recached}` : ''}`);
  if (failures.length) {
    console.log(`✗ ${failures.length} con problemas:`);
    failures.forEach(f => console.log(`  - ${f}`));
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
