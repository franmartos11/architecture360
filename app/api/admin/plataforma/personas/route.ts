import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/company/server';
import { loadPlatformPersonas } from '@/lib/platform-data';
import { serverError } from '@/lib/api-errors';

// Todas las cuentas de Atrium con su nombre y empresa (panel global).
export async function GET() {
  if (!(await requirePlatformAdmin())) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  try {
    return NextResponse.json(await loadPlatformPersonas());
  } catch (e) {
    return serverError(e);
  }
}
