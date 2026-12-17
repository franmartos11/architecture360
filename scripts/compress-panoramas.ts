/**
 * Pasa las panorámicas 360° ya subidas a JPEG liviana (calidad 90, misma
 * resolución). Las PNG de D5 pesan ~11 MB; en JPEG ~0,7 MB sin diferencia
 * visible. Con eso el visor puede precargar el recorrido entero.
 *
 * Recorre projects.common_areas_tour, buildings.amenities_tour,
 * units.tour_data, units.tour_image_url y floors.view_panorama. Por cada
 * panorámica (una vez por URL, aunque la usen varias filas):
 *   - no es JPEG, o es una JPEG que achica a ≤ 70 % → se re-encodea;
 *   - JPEG que no achica y sin caché de un año → se copia tal cual (para que
 *     el navegador la guarde entre visitas);
 *   - si no, se deja.
 * Lo nuevo va a "<nombre>-opt.jpg" con caché de un año, y si al nodo le falta
 * la liviana se genera en la misma pasada. Antes de escribir cada fila la
 * vuelve a leer, y nunca pisa una liviana cargada.
 *
 * Los archivos viejos NO se borran en esa pasada: las páginas públicas tienen
 * caché y siguen pidiéndolos un rato. Quedan anotados en
 * .compress-panoramas-manifest.json para borrarlos después con --delete-old,
 * que borra solo los que ya no aparecen en ninguna fila de la base.
 *
 * Requiere NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en .env.local.
 *
 * Uso:
 *   pnpm compress:panoramas               → solo muestra qué haría (no baja ni escribe nada)
 *   pnpm compress:panoramas --apply       → convierte y actualiza los recorridos
 *   pnpm compress:panoramas --delete-old  → (más tarde) borra los originales que ya nadie usa
 */
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import fs from 'node:fs';
import { storagePathFromPublicUrl, previewPathFor, fetchAllPages } from '../lib/panorama-backfill.ts';
import { migrationAction, migratedPathFor, isMigratedPath, rewriteTour, rewriteUrl, isReferenced } from '../lib/panorama-compress.ts';
import type { TourData } from '../types/index.ts';

const BUCKET = 'project-media';
const CACHE_SECONDS = '31536000';
const MANIFEST = '.compress-panoramas-manifest.json';

const TARGETS = [
  { table: 'projects', column: 'common_areas_tour', kind: 'tour' },
  { table: 'buildings', column: 'amenities_tour', kind: 'tour' },
  { table: 'units', column: 'tour_data', kind: 'tour' },
  { table: 'units', column: 'tour_image_url', kind: 'url' },
  { table: 'floors', column: 'view_panorama', kind: 'url' },
] as const;

/** Donde puede aparecer una URL de archivo (misma lista que lib/supabase/delete-project-storage.ts). */
const ALL_URL_TABLES = ['projects', 'buildings', 'floors', 'units', 'aerial_slides', 'amenities', 'points_of_interest'];

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('✗ Faltan NEXT_PUBLIC_SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY en .env.local.');
  process.exit(1);
}
const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const deleteOld = args.has('--delete-old');

const failures: string[] = [];
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

type Row = Record<string, unknown> & { id: string };

async function allRows(table: string, columns: string, notNull?: string): Promise<Row[]> {
  return fetchAllPages(async (from, to) => {
    let q = supabase.from(table).select(columns).order('id').range(from, to);
    if (notNull) q = q.not(notNull, 'is', null);
    const res = await q;
    return { data: res.data as unknown as Row[] | null, error: res.error };
  });
}

/** URL de panorámica → nodos sin liviana que la usan (para saber si hace falta generarla). */
async function collectUrls(): Promise<{ urls: Set<string>; needsPreview: Set<string> }> {
  const urls = new Set<string>();
  const needsPreview = new Set<string>();
  for (const t of TARGETS) {
    const rows = await allRows(t.table, `id, ${t.column}`, t.column);
    for (const row of rows) {
      const value = row[t.column];
      if (t.kind === 'url') {
        if (typeof value === 'string' && value) urls.add(value);
        continue;
      }
      for (const n of (value as TourData | null)?.nodes ?? []) {
        if (!n.imageUrl) continue;
        urls.add(n.imageUrl);
        if (!n.previewUrl) needsPreview.add(n.imageUrl);
      }
    }
  }
  return { urls, needsPreview };
}

type Info = { contentType: string; bytes: number; cacheControl: string | null };

async function objectInfo(path: string): Promise<Info> {
  const res = await fetch(`${url}/storage/v1/object/info/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, {
    headers: { apikey: serviceKey!, Authorization: `Bearer ${serviceKey}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} al leer los datos del archivo`);
  const j = await res.json() as { size?: number; content_type?: string; cache_control?: string | null };
  return { contentType: j.content_type ?? 'application/octet-stream', bytes: j.size ?? 0, cacheControl: j.cache_control ?? null };
}

async function upload(path: string, body: Buffer, contentType: string): Promise<'created' | 'existed'> {
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType, cacheControl: CACHE_SECONDS, upsert: false });
  if (!error) return 'created';
  // Ya existe de una corrida anterior que se cortó: se usa esa.
  if (/exists|duplicate/i.test(error.message)) return 'existed';
  throw new Error(error.message);
}

function readManifest(): Array<{ oldUrl: string; newUrl: string }> {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  } catch {
    return [];
  }
}

async function dryRun(urls: Set<string>) {
  let total = 0;
  const counts: Record<string, number> = {};
  for (const u of urls) {
    const path = storagePathFromPublicUrl(u, BUCKET);
    if (!path) { counts['fuera del bucket'] = (counts['fuera del bucket'] ?? 0) + 1; continue; }
    if (isMigratedPath(path)) { counts['ya migrada'] = (counts['ya migrada'] ?? 0) + 1; continue; }
    try {
      const info = await objectInfo(path);
      const action = migrationAction(info, null);
      const label = action === 'reencode' && info.contentType === 'image/jpeg' ? 'probar re-encodear (jpeg)' : `${action} (${info.contentType.replace('image/', '')})`;
      counts[label] = (counts[label] ?? 0) + 1;
      total += info.bytes;
      console.log(`  ${label.padEnd(26)} ${mb(info.bytes).padStart(8)}  ${cacheLabel(info.cacheControl)}  ${path}`);
    } catch (err) {
      failures.push(`${u}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  console.log(`\n${urls.size} panorámicas · ${mb(total)} en total sin migrar`);
  Object.entries(counts).forEach(([k, v]) => console.log(`  ${k}: ${v}`));
}

function cacheLabel(cc: string | null): string {
  return (cc ?? 'sin cache-control').padEnd(18);
}

async function applyMigration(urls: Set<string>, needsPreview: Set<string>) {
  const urlMap: Record<string, string> = {};
  const previews: Record<string, string> = {};
  const manifest = readManifest();
  let before = 0;
  let after = 0;
  let converted = 0;
  let copied = 0;
  let previewsMade = 0;

  for (const u of urls) {
    const path = storagePathFromPublicUrl(u, BUCKET);
    if (!path) { failures.push(`${u}: no está en el bucket ${BUCKET}, se deja como está`); continue; }
    if (isMigratedPath(path)) continue;
    try {
      const info = await objectInfo(path);
      const res = await fetch(u);
      if (!res.ok) throw new Error(`HTTP ${res.status} al bajarla`);
      const original = Buffer.from(await res.arrayBuffer());
      const encoded = await sharp(original).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
      const action = migrationAction({ ...info, bytes: original.length }, encoded.length);
      if (action === 'skip') continue;

      const body = action === 'reencode' ? encoded : original;
      const newPath = migratedPathFor(path);
      await upload(newPath, body, action === 'reencode' ? 'image/jpeg' : info.contentType);
      const newUrl = supabase.storage.from(BUCKET).getPublicUrl(newPath).data.publicUrl;
      urlMap[u] = newUrl;
      before += original.length;
      after += body.length;
      if (action === 'reencode') converted += 1; else copied += 1;
      if (!manifest.some(m => m.oldUrl === u)) manifest.push({ oldUrl: u, newUrl });
      fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));

      if (needsPreview.has(u)) {
        const small = await sharp(original).resize(1024, 512, { fit: 'fill' }).jpeg({ quality: 60 }).toBuffer();
        const previewPath = previewPathFor(newPath);
        if (await upload(previewPath, small, 'image/jpeg') === 'created') previewsMade += 1;
        previews[newUrl] = supabase.storage.from(BUCKET).getPublicUrl(previewPath).data.publicUrl;
      }
      console.log(`  ${action.padEnd(8)} ${mb(original.length).padStart(8)} → ${mb(body.length).padStart(8)}  ${path}`);
    } catch (err) {
      failures.push(`${u}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Ahora las filas: se vuelve a leer cada una justo antes de escribir, por
  // si alguien guardó en el medio.
  let rowsTouched = 0;
  for (const t of TARGETS) {
    const rows = await allRows(t.table, 'id', t.column);
    for (const { id } of rows) {
      const { data: fresh, error: readErr } = await supabase.from(t.table).select(t.column).eq('id', id).maybeSingle();
      const current = (fresh as Record<string, unknown> | null)?.[t.column];
      if (readErr || current == null) {
        if (readErr) failures.push(`${t.table} ${id}: no se pudo releer (${readErr.message})`);
        continue;
      }
      const next = t.kind === 'tour'
        ? rewriteTour(current as TourData, urlMap, previews)
        : rewriteUrl(current as string, urlMap);
      if (JSON.stringify(next) === JSON.stringify(current)) continue;
      const { error: writeErr } = await supabase.from(t.table).update({ [t.column]: next }).eq('id', id);
      if (writeErr) failures.push(`${t.table} ${id}: ${writeErr.message}`);
      else rowsTouched += 1;
    }
  }

  console.log(`\n✓ ${converted} re-encodeadas · ${copied} copiadas con caché · ${previewsMade} livianas nuevas · ${rowsTouched} filas actualizadas`);
  if (before) console.log(`  ${mb(before)} → ${mb(after)}`);
  console.log(`  Los originales siguen en Storage (anotados en ${MANIFEST}). Borralos más tarde con --delete-old.`);
}

async function removeOld() {
  const manifest = readManifest();
  if (manifest.length === 0) {
    console.log(`No hay nada anotado en ${MANIFEST}: primero corré --apply.`);
    return;
  }
  const rowsJson: string[] = [];
  for (const table of ALL_URL_TABLES) {
    const rows = await allRows(table, '*');
    for (const r of rows) rowsJson.push(JSON.stringify(r));
  }
  const kept: typeof manifest = [];
  let deleted = 0;
  for (const m of manifest) {
    const path = storagePathFromPublicUrl(m.oldUrl, BUCKET);
    if (!path) continue;
    if (isReferenced(m.oldUrl, rowsJson)) {
      console.log(`  se deja (todavía la usa alguna fila): ${path}`);
      kept.push(m);
      continue;
    }
    if (!isReferenced(m.newUrl, rowsJson)) {
      console.log(`  se deja (la nueva no aparece en ninguna fila, algo no cerró): ${path}`);
      kept.push(m);
      continue;
    }
    const { error } = await supabase.storage.from(BUCKET).remove([path]);
    if (error) {
      failures.push(`${path}: ${error.message}`);
      kept.push(m);
    } else {
      deleted += 1;
      console.log(`  borrada: ${path}`);
    }
  }
  fs.writeFileSync(MANIFEST, JSON.stringify(kept, null, 2));
  console.log(`\n✓ ${deleted} originales borradas · ${kept.length} quedan anotadas`);
}

async function main() {
  if (deleteOld) {
    await removeOld();
  } else {
    const { urls, needsPreview } = await collectUrls();
    if (apply) {
      console.log('→ Convirtiendo panorámicas…');
      await applyMigration(urls, needsPreview);
    } else {
      console.log('→ Prueba: no se baja ni se escribe nada. Corré con --apply para hacerlo.\n');
      await dryRun(urls);
    }
  }
  if (failures.length) {
    console.log(`✗ ${failures.length} con problemas:`);
    failures.forEach(f => console.log(`  - ${f}`));
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
