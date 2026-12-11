import { NextResponse } from 'next/server';
import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { serverError } from '@/lib/api-errors';
import { LEAD_COLUMNS } from '@/lib/lead-columns';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { leadsCsv } from '@/lib/leads-csv';
import type { Lead } from '@/types';

// "Exportar CSV" del tablero: todos los leads del proyecto que no están
// descartados, de a 1000 (el tope de PostgREST), con el canal por su nombre.
export async function GET(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
  const access = await requireProjectAccess(projectId, { minRole: 'gestor' });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const sb = access.supabase;

  try {
    const [leads, channels] = await Promise.all([
      fetchAll<Lead>((from, to) => sb.from('leads').select(LEAD_COLUMNS).eq('project_id', projectId).is('discarded_at', null)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to) as never),
      sb.from('project_channels').select('slug, name').eq('project_id', projectId),
    ]);
    return new NextResponse(leadsCsv(leads, (channels.data ?? []) as { slug: string; name: string }[]), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="leads.csv"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return serverError(e, 'No se pudo exportar.');
  }
}
