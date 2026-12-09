import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/supabase/require-admin';
import { createUploadTicket } from '@/lib/upload-ticket';

// POST /api/admin/upload → NO recibe el archivo: recibe sus datos
// (nombre, tipo, peso), los valida y devuelve una URL firmada para que el
// navegador lo suba directo a Supabase (ver lib/signed-upload.ts). Antes
// el archivo pasaba por acá, pero Vercel corta cualquier body de más de
// 4,5MB con un 413 antes de llegar a la función — una foto 4K ya no
// entraba, y los topes (15MB, 100MB, ver lib/upload-ticket.ts) eran letra muerta.
export async function POST(request: Request) {
  const user = await requireAdminUser();
  if (!user) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  return createUploadTicket(request, user.id);
}
