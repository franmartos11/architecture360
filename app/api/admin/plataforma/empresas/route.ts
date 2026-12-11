import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/company/server';
import { loadPlatformEmpresas } from '@/lib/platform-data';
import { createAdminClient } from '@/lib/supabase/admin';
import { readJsonObject, validateJson } from '@/lib/api-validate';
import { serverError } from '@/lib/api-errors';
import { sanitizeText } from '@/lib/sanitize';

// Todas las empresas para el panel global (pendientes primero, después las
// más nuevas), cada una con sus proyectos, y el resumen de los últimos 30 días.
// La página lo arma en el servidor con loadPlatformEmpresas.
export async function GET() {
  if (!(await requirePlatformAdmin())) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  try {
    return NextResponse.json(await loadPlatformEmpresas());
  } catch (e) {
    return serverError(e);
  }
}

const createSchema = z.object({
  name: z.string().transform((v) => sanitizeText(v, 120)).pipe(z.string().min(1, 'Poné el nombre de la empresa')),
  maxProjects: z.number().int('El cupo tiene que ser un número entero').min(0, 'El cupo no puede ser negativo'),
});

// El admin global crea una empresa: queda aprobada al instante y sin miembros
// (después se le suma gente con /empresas/[id]/miembros).
export async function POST(request: Request) {
  const platformAdmin = await requirePlatformAdmin();
  if (!platformAdmin) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });

  const raw = await readJsonObject(request);
  if ('error' in raw) return raw.error;
  const parsed = validateJson(raw.data, createSchema);
  if ('error' in parsed) return parsed.error;

  const { data, error } = await createAdminClient()
    .from('companies')
    .insert({
      name: parsed.data.name,
      status: 'approved',
      max_projects: parsed.data.maxProjects,
      approved_at: new Date().toISOString(),
      approved_by: platformAdmin.id,
    })
    .select('id')
    .single();
  if (error) return serverError(error);

  return NextResponse.json({ id: data.id }, { status: 201 });
}
