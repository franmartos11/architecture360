import 'server-only';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { parseJsonBody } from '@/lib/api-validate';
import { uploadTicketSchema } from '@/lib/signed-upload-schema';
import { serverError } from '@/lib/api-errors';

const MAX_IMAGE_SIZE = 15 * 1024 * 1024; // 15MB — las panorámicas 360° pesan bastante
const MAX_VIDEO_SIZE = 100 * 1024 * 1024; // 100MB — clips cortos en loop, no hay que subir un documental
const MAX_AUDIO_SIZE = 20 * 1024 * 1024; // 20MB — de sobra para una nota de voz de varios minutos
const MAX_DOCUMENT_SIZE = 20 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif'];
const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
// audio/webm es lo que graba MediaRecorder en Chrome/Firefox; audio/mp4
// es lo que graba Safari — ver el grabador de notas de voz en mensajes.
const ALLOWED_AUDIO_TYPES = ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav'];
const ALLOWED_DOCUMENT_TYPES = ['application/pdf'];
const BUCKET = 'project-media';

// "Brief Final (v2) ÑANDÚ.pdf" → "brief-final-v2-nandu"; sin nada usable → "documento".
function documentBaseName(name: string): string {
  const base = name.replace(/\.pdf$/i, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 60).replace(/-+$/, '');
  return base || 'documento';
}

export interface UploadTicketOptions {
  /** Si se pasa, la única carpeta aceptada (cualquier otra, o ninguna, da 400). */
  onlyFolder?: string;
  /** Solo imágenes (sin video, audio ni PDF). */
  imagesOnly?: boolean;
}

// Valida los datos del archivo y devuelve la URL firmada para subirlo
// directo a Supabase. La sesión la chequea cada ruta antes de llamarla.
export async function createUploadTicket(request: Request, userId: string, options: UploadTicketOptions = {}) {
  const limited = await rateLimitOrRespond(
    { key: `upload:user:${userId}`, windowSeconds: 60, max: 60 },
    'Estás subiendo archivos muy rápido — esperá un momento.'
  );
  if (limited) return limited;

  const parsed = await parseJsonBody(request, uploadTicketSchema);
  if ('error' in parsed) return parsed.error;
  const { name, type, size, folder = 'general' } = parsed.data;
  if (options.onlyFolder !== undefined && parsed.data.folder !== options.onlyFolder) {
    return NextResponse.json({ error: 'Carpeta no permitida' }, { status: 400 });
  }

  // MediaRecorder entrega el mimeType con el codec pegado (ej.
  // "audio/webm;codecs=opus") — se compara solo la parte de antes del
  // ';', si no ningún audio grabado en el navegador matchea la lista.
  const baseType = type.split(';')[0].trim();
  const isVideo = ALLOWED_VIDEO_TYPES.includes(baseType);
  const isImage = ALLOWED_IMAGE_TYPES.includes(baseType);
  const isAudio = ALLOWED_AUDIO_TYPES.includes(baseType);
  const isDocument = ALLOWED_DOCUMENT_TYPES.includes(baseType);
  if (options.imagesOnly ? !isImage : !isVideo && !isImage && !isAudio && !isDocument) {
    return NextResponse.json({ error: `Tipo de archivo no permitido: ${type}` }, { status: 400 });
  }
  const maxSize = isVideo ? MAX_VIDEO_SIZE : isAudio ? MAX_AUDIO_SIZE : isDocument ? MAX_DOCUMENT_SIZE : MAX_IMAGE_SIZE;
  if (size > maxSize) {
    return NextResponse.json({ error: `El archivo pesa más de ${maxSize / (1024 * 1024)}MB` }, { status: 400 });
  }

  const safeFolder = folder.replace(/[^a-z0-9-]/gi, '-');
  const ext = name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  // Un documento (el brief del proyecto) conserva un nombre legible: es el
  // nombre que ve el cliente al descargarlo o al recibirlo por WhatsApp.
  const path = isDocument
    ? `${safeFolder}/${unique}/${documentBaseName(name)}.pdf` // el único documento permitido es PDF
    : `${safeFolder}/${unique}.${ext}`;

  const admin = createAdminClient();
  const { data: signed, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !signed) return serverError(error ?? new Error('Storage no devolvió la URL firmada'), 'No se pudo preparar la subida.');

  const { data } = admin.storage.from(BUCKET).getPublicUrl(path);
  return NextResponse.json({ signedUrl: signed.signedUrl, contentType: baseType, url: data.publicUrl, path });
}
