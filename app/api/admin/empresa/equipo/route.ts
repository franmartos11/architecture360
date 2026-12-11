import { NextResponse } from 'next/server';
import { requireSalesCompany } from '@/lib/company/server';
import { loadEquipo } from '@/lib/company/equipo-data';
import { serverError } from '@/lib/api-errors';

// Quiénes pueden ser responsables de una consulta o acompañar una visita:
// administradores y gestores de la empresa con la que se trabaja (en modo
// soporte, la atendida). La lógica está en loadEquipo, que también usa la
// página de Consultas para llegar con el equipo ya cargado.
export async function GET() {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;

  try {
    return NextResponse.json(await loadEquipo(access.working.company));
  } catch (e) {
    return serverError(e, 'No se pudo cargar el equipo.');
  }
}
