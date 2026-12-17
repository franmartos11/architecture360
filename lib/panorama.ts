// Algunos motores de render (Corona, V-Ray, Lumion, Twinmotion) exportan
// panorámicas "top-bottom" estéreo: dos copias equirectangulares apiladas
// (una por ojo), pensadas para visores VR — el archivo queda ~cuadrado en
// vez de 2:1. Marzipano espera una sola equirectangular 2:1; si le pasamos
// el par estéreo completo se ve deformada/duplicada en el sitio. Si
// detectamos esa proporción, recortamos la mitad de arriba antes de subir.
const STEREO_ASPECT_MIN = 0.85;
const STEREO_ASPECT_MAX = 1.3;

export async function fixStereoPanorama(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  const ratio = bitmap.width / bitmap.height;
  if (ratio < STEREO_ASPECT_MIN || ratio > STEREO_ASPECT_MAX) {
    bitmap.close();
    return file;
  }

  const halfHeight = Math.floor(bitmap.height / 2);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = halfHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, bitmap.width, halfHeight, 0, 0, bitmap.width, halfHeight);
  bitmap.close();

  const outputType = file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
  const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, outputType, 0.92));
  if (!blob) return file;

  return new File([blob], file.name, { type: outputType });
}

export type PanoramaAspect = 'equirect' | 'stereo' | 'other';

const EQUIRECT_ASPECT_MIN = 1.9;
const EQUIRECT_ASPECT_MAX = 2.1;

// Clasifica por proporción: 'equirect' (2:1, lo que espera Marzipano),
// 'stereo' (par apilado, se recorta solo) u 'other' (parcial / foto común).
export function classifyPanoramaAspect(width: number, height: number): PanoramaAspect {
  const ratio = width / height;
  if (ratio >= STEREO_ASPECT_MIN && ratio <= STEREO_ASPECT_MAX) return 'stereo';
  if (ratio >= EQUIRECT_ASPECT_MIN && ratio <= EQUIRECT_ASPECT_MAX) return 'equirect';
  return 'other';
}

// Más ancho que esto no aporta nada en el visor y hace que el archivo se
// pase del límite de 15 MB del servidor.
export const MAX_PANORAMA_WIDTH = 8192;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

/** Calidad de la JPEG de una panorámica: a 0,90 no se distingue de la PNG original. */
export const PANORAMA_JPEG_QUALITY = 0.9;
/** Una JPEG se re-encodea solo si así pesa como mucho este tanto de la original. */
export const REENCODE_MAX_RATIO = 0.7;

/**
 * ¿Se sube la versión re-encodeada o la original? Lo que no es JPEG (PNG,
 * WebP) va siempre re-encodeado; una JPEG solo si achica de verdad (si no,
 * re-encodear solo pierde calidad). `mustEncode`: muy ancha o muy pesada.
 */
export function panoramaEncodeChoice(original: { type: string; bytes: number }, encodedBytes: number, mustEncode: boolean): 'encoded' | 'original' {
  if (mustEncode || original.type !== 'image/jpeg') return 'encoded';
  return encodedBytes <= original.bytes * REENCODE_MAX_RATIO ? 'encoded' : 'original';
}

export function panoramaTargetSize(width: number, height: number): { width: number; height: number } | null {
  if (width <= MAX_PANORAMA_WIDTH) return null;
  return { width: MAX_PANORAMA_WIDTH, height: Math.round((height * MAX_PANORAMA_WIDTH) / width) };
}

const NOT_360_WARNING =
  'Esta imagen no parece una panorámica 360° (debería ser el doble de ancha que de alta). Se subió igual, pero puede verse deformada.';

// Prepara una panorámica para subir: recorta el estéreo, achica/re-encodea si
// es muy ancha o pesada, y avisa (sin bloquear) si el resultado no es 2:1 —
// hay fotos 360 parciales que se usan a propósito.
export async function preparePanorama(file: File): Promise<{ file: File; warning: string | null }> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return { file, warning: null };

  // 1) Estéreo primero: así el aspecto final ya es 2:1 y no avisamos de más.
  let current = await fixStereoPanorama(file);

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(current);
  } catch {
    // Conservar el recorte estéreo ya hecho (current), no el original.
    return { file: current, warning: null };
  }

  let finalWidth = bitmap.width;
  let finalHeight = bitmap.height;
  const target = panoramaTargetSize(bitmap.width, bitmap.height);

  // 2) Siempre se prueba una JPEG a calidad 0,90 a la misma resolución (o
  //    achicada, si es muy ancha): las PNG de D5 pesan ~11 MB y en JPEG ~0,7
  //    MB sin diferencia visible. Una JPEG que ya viene liviana se deja.
  const mustEncode = !!target || current.size > MAX_UPLOAD_BYTES;
  const size = target ?? { width: bitmap.width, height: bitmap.height };
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', PANORAMA_JPEG_QUALITY));
      if (blob && panoramaEncodeChoice({ type: current.type, bytes: current.size }, blob.size, mustEncode) === 'encoded') {
        const name = current.name.replace(/\.[^.]+$/, '') + '.jpg';
        current = new File([blob], name, { type: 'image/jpeg' });
        finalWidth = size.width;
        finalHeight = size.height;
      }
    }
  } catch {
    // Canvas demasiado grande para el navegador (iOS): se sube como vino.
  }
  bitmap.close();

  // 3) Aspecto final.
  const warning = classifyPanoramaAspect(finalWidth, finalHeight) === 'other' ? NOT_360_WARNING : null;
  return { file: current, warning };
}

// Versión liviana para el visor: se muestra al instante mientras baja la
// completa, y es lo único que se precarga de las escenas que no se están
// viendo. 1024 × 512 a calidad 0,6 queda en unos 100 KB.
export const PREVIEW_WIDTH = 1024;
export const PREVIEW_HEIGHT = 512;

export async function makePanoramaPreview(file: File): Promise<File | null> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return null;
  try {
    if (typeof createImageBitmap !== 'function') return null;
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = PREVIEW_WIDTH;
    canvas.height = PREVIEW_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
    bitmap.close();
    const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.6));
    if (!blob) return null;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '-preview.jpg', { type: 'image/jpeg' });
  } catch {
    return null;
  }
}
