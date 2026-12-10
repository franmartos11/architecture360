import { NextResponse } from 'next/server';
import { resolveProjectIdFromBimModel, requireProjectAccess } from '@/lib/supabase/require-project-access';
import { createAdminClient } from '@/lib/supabase/admin';
import { BIM_BUCKET, MAX_GEOMETRY_BYTES } from '@/lib/bim';
import { mapBimModelRow } from '@/data/bim-repository';
import type { BimModelRow } from '@/types/database';
import { serverError } from '@/lib/api-errors';
import { readJsonObject } from '@/lib/api-validate';

// Tipos MIME que acepta el upload de modelo 3D. `application/octet-stream`
// es lo que mandan algunos browsers cuando no reconocen la extensión —
// en ese caso se valida por extensión más abajo.
const ALLOWED_TYPES = new Set([
  'model/gltf-binary',      // .glb
  'model/gltf+json',        // .gltf
  'application/octet-stream', // fallback genérico
]);
const ALLOWED_EXTENSIONS = new Set(['glb', 'gltf']);

// Cada subida va a una ruta nueva (`<id>/model-<timestamp>-<azar>.glb`):
// así la URL de un modelo nunca cambia de contenido y se puede cachear un
// año (el navegador no vuelve a bajar 50 MB ni a preguntar). Con la ruta
// fija de antes (`<id>/model.glb`), reemplazar el modelo dejaba la misma
// URL y no se podía cachear sin que se siguiera viendo el viejo.
function newModelPath(id: string, ext: string) {
  return `${id}/model-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
}

/** La ruta que manda el editor al confirmar: tiene que ser una de las que da get-url para ESTA pieza. */
function isModelPathOf(id: string, path: unknown): path is string {
  if (typeof path !== 'string' || !path.startsWith(`${id}/`)) return false;
  return /^model-\d+-[a-z0-9]{1,8}\.(glb|gltf)$/.test(path.slice(id.length + 1));
}

/** `.../object/public/bim-models/<id>/model.glb` → `<id>/model.glb`. */
function storagePathOf(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    return new URL(url).pathname.split(`/${BIM_BUCKET}/`)[1] || null;
  } catch {
    return null;
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const raw = await readJsonObject(request);
    if ('error' in raw) return raw.error;
    const { action, ext, path } = raw.data as { action?: unknown; ext?: unknown; path?: unknown };

    const projectId = await resolveProjectIdFromBimModel(id);
    if (!projectId) return NextResponse.json({ error: 'Pieza no encontrada' }, { status: 404 });

    const access = await requireProjectAccess(projectId, { revalidate: true });
    if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

    const admin = createAdminClient();

    if (action === 'get-url') {
      if (typeof ext !== 'string' || !ALLOWED_EXTENSIONS.has(ext)) {
        return NextResponse.json({ error: `Extensión .${String(ext)} no permitida.` }, { status: 400 });
      }

      // El modelo anterior se borra recién en 'complete', con el nuevo ya
      // guardado: antes se borraba acá y, si la subida fallaba, la pieza
      // quedaba apuntando a un archivo que ya no existía.
      const storagePath = newModelPath(id, ext);
      const { data, error } = await admin.storage.from(BIM_BUCKET).createSignedUploadUrl(storagePath);
      if (error) return serverError(error);
      
      return NextResponse.json({ signedUrl: data.signedUrl, path: data.path });
    }

    if (action === 'complete') {
      // La ruta que dio get-url. Un editor abierto desde antes de este cambio
      // no la manda: ese subió a la ruta fija de siempre, armada con la
      // extensión (que no puede ser cualquier texto: arma la ruta).
      let storagePath: string;
      if (path !== undefined) {
        if (!isModelPathOf(id, path)) return NextResponse.json({ error: 'Ruta del modelo no válida.' }, { status: 400 });
        storagePath = path;
      } else {
        if (typeof ext !== 'string' || !ALLOWED_EXTENSIONS.has(ext)) {
          return NextResponse.json({ error: 'Extensión no permitida.' }, { status: 400 });
        }
        storagePath = `${id}/model.${ext}`;
      }
      const { data: urlData } = admin.storage.from(BIM_BUCKET).getPublicUrl(storagePath);
      const { data: current } = await access.supabase.from('bim_models').select('geometry_url').eq('id', id).maybeSingle();

      const { data, error } = await access.supabase
        .from('bim_models')
        .update({
          geometry_url: urlData.publicUrl,
          status: 'ready',
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select('*')
        .single();
      if (error) return serverError(error);

      // El anterior ya no lo usa nadie (no crítico: si falla, queda huérfano en el bucket).
      const oldPath = storagePathOf(current?.geometry_url);
      if (oldPath && oldPath !== storagePath) {
        try { await admin.storage.from(BIM_BUCKET).remove([oldPath]); } catch { /* no crítico */ }
      }

      return NextResponse.json({ model: mapBimModelRow(data as BimModelRow) });
    }

    return NextResponse.json({ error: 'Acción inválida' }, { status: 400 });

  } catch (error) {
    return serverError(error, 'No se pudo procesar el modelo 3D. Probá de nuevo.');
  }
}
