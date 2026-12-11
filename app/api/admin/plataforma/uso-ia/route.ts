import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/company/server';
import { loadPlatformUsoIa } from '@/lib/platform-data';
import { serverError } from '@/lib/api-errors';
import { currentMonth, monthRange } from '@/lib/platform-ai-usage';

// Gasto de IA del mes por empresa. Solo el admin global lo ve.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md (5)

export async function GET(request: Request) {
  const user = await requirePlatformAdmin();
  if (!user) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  const month = new URL(request.url).searchParams.get('month') ?? currentMonth(new Date());
  if (!monthRange(month)) return NextResponse.json({ error: 'Mes inválido' }, { status: 400 });

  try {
    return NextResponse.json(await loadPlatformUsoIa(month));
  } catch (error) {
    return serverError(error);
  }
}
