import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/company/server';
import { loadPlatformConflictos } from '@/lib/platform-data';
import { serverError } from '@/lib/api-errors';

// Conflictos que dejó la migración a empresas (personas con rol en proyectos de otra empresa).
export async function GET() {
  if (!(await requirePlatformAdmin())) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  try {
    return NextResponse.json(await loadPlatformConflictos());
  } catch (e) {
    return serverError(e);
  }
}
