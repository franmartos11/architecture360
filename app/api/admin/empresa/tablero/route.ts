import { NextResponse } from 'next/server';
import { requireSalesCompany } from '@/lib/company/server';
import { loadTablero } from '@/lib/company/tablero-data';
import { serverError } from '@/lib/api-errors';
import { parseRange } from '@/lib/analytics/metrics';

// Tablero de la empresa para administradores y gestores: consultas, visitas,
// visitantes y unidades de todos sus proyectos. ?range=7|30|all (default 30).
// La página lo renderiza en el servidor con loadTablero; esta ruta sirve los
// cambios de rango desde el cliente.
// Spec: docs/superpowers/specs/2026-12-09-tablero-empresa-design.md
export async function GET(request: Request) {
  // En modo soporte, el de la empresa de la sesión (administrador, aunque no esté aprobada).
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;

  const params = new URL(request.url).searchParams;
  const range = parseRange(params.get('range'));

  try {
    return NextResponse.json(await loadTablero(access.working.company, { range }));
  } catch (e) {
    return serverError(e, 'No se pudo cargar el tablero.');
  }
}
