import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/supabase/require-admin';
import { createUploadTicket } from '@/lib/upload-ticket';

// Foto y portada de "Mi perfil". Es /api/admin/upload limitado a imágenes en
// la carpeta profiles: vive bajo /api/admin/profile, que el corte por empresa
// deja pasar, así que la usa también quien todavía no tiene empresa aprobada.
export async function POST(request: Request) {
  const user = await requireAdminUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  return createUploadTicket(request, user.id, { onlyFolder: 'profiles', imagesOnly: true });
}
