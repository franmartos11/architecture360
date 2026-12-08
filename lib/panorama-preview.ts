import { preparePanorama, makePanoramaPreview } from './panorama';
import { uploadViaSignedUrl } from './signed-upload';

// Subida de panorámicas 360° con su versión liviana. La liviana se sube al
// lado de la completa y queda anotada acá (en memoria, por URL completa) para
// que el código que arma el nodo del recorrido la tome con previewFor(url),
// sin que cada uploader tenga que pasarla por sus props.

/** Formato que guarda Supabase Storage (el mismo que manda supabase-js). Los nombres llevan timestamp y no se reusan. */
export const PANORAMA_CACHE_CONTROL = 'max-age=31536000';

const previews = new Map<string, string>();

export function rememberPreview(fullUrl: string, previewUrl: string): void {
  previews.set(fullUrl, previewUrl);
}

export function previewFor(fullUrl: string): string | undefined {
  return previews.get(fullUrl);
}

/** Para sumar al nodo nuevo: `{ ...node, ...previewFields(url) }`. */
export function previewFields(fullUrl: string): { previewUrl?: string } {
  const previewUrl = previewFor(fullUrl);
  return previewUrl ? { previewUrl } : {};
}

export type UploadPanoramaResult =
  | { ok: true; url: string; previewUrl?: string; warning: string | null }
  | { ok: false; error: string };

export async function uploadPanorama(
  file: File,
  options?: { onProgress?: (pct: number) => void },
): Promise<UploadPanoramaResult> {
  const prepared = await preparePanorama(file);
  const fullRes = await uploadViaSignedUrl<{ url: string }>(
    '/api/admin/upload',
    prepared.file,
    { folder: 'tours' },
    { onProgress: options?.onProgress, cacheControl: PANORAMA_CACHE_CONTROL },
  );
  if (!fullRes.ok) return { ok: false, error: fullRes.error };
  const url = fullRes.data.url;

  // La liviana es un extra: si falla, la panorámica igual quedó subida.
  const small = await makePanoramaPreview(prepared.file);
  if (small) {
    const previewRes = await uploadViaSignedUrl<{ url: string }>(
      '/api/admin/upload',
      small,
      { folder: 'tours' },
      { cacheControl: PANORAMA_CACHE_CONTROL },
    );
    if (previewRes.ok) {
      rememberPreview(url, previewRes.data.url);
      return { ok: true, url, previewUrl: previewRes.data.url, warning: prepared.warning };
    }
  }
  return { ok: true, url, warning: prepared.warning };
}
