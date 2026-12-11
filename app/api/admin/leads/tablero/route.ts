import { NextResponse } from 'next/server';
import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { serverError } from '@/lib/api-errors';
import { BOARD_STATUSES, BoardParamError, boardParams, loadBoard, loadMoreColumn, type BoardStatus } from '@/lib/leads-tablero';

// Tablero de leads del proyecto (gestor en adelante). ?filtro=todos|sin|calientes|7d
// &q=<texto>&canal=<ref>|__none__. Sin más: las cuatro columnas (50 cada una), sus
// totales, los chips y las cifras. Con ?status=<etapa>&cursor=<nextCursor>: la
// página siguiente de esa columna ({ leads, nextCursor, repetidos }). La lógica: lib/leads-tablero.ts.
export async function GET(request: Request) {
  const projectId = await resolveRequestedProjectId(request);
  if (!projectId) return NextResponse.json({ error: 'Proyecto no encontrado' }, { status: 404 });
  const access = await requireProjectAccess(projectId, { minRole: 'gestor' });
  if (!access) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const sp = new URL(request.url).searchParams;
  try {
    const params = boardParams(sp);
    const status = sp.get('status');
    if (status !== null) {
      if (!(BOARD_STATUSES as readonly string[]).includes(status)) throw new BoardParamError('Etapa inválida.');
      return NextResponse.json(await loadMoreColumn(access.supabase, projectId, params, status as BoardStatus, sp.get('cursor')));
    }
    return NextResponse.json(await loadBoard(access.supabase, projectId, params));
  } catch (e) {
    if (e instanceof BoardParamError) return NextResponse.json({ error: e.motivo }, { status: 400 });
    return serverError(e, 'No se pudieron cargar los leads.');
  }
}
