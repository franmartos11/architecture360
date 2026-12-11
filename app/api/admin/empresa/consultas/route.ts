import { NextResponse } from 'next/server';
import { requireSalesCompany } from '@/lib/company/server';
import { loadConsultas } from '@/lib/company/consultas-data';
import { companyDataErrorResponse } from '@/lib/company/data-error';
import { serverError } from '@/lib/api-errors';

// Bandeja de consultas de todos los proyectos de la empresa (administradores y
// gestores). Las descartadas no se listan ni se cuentan, salvo con ?status=descartadas. ?project=<id>&status=<etapa>&q=<texto>
// &responsable=<userId>|sin (sin = sin asignar; el userId tiene que ser administrador o gestor de la empresa).
// De a 50, más viejas primero (?orden=recientes, al revés); ?cursor=<nextCursor> trae la página siguiente.
// ?id=<uuid>: solo esa consulta ({ lead }), aunque esté descartada (el link directo ?consulta=<id> del panel).
// La lógica está en loadConsultas, que también usa la página para llegar con los datos;
// esta ruta sirve los cambios de filtro y las recargas desde el cliente.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md
export async function GET(request: Request) {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;

  try {
    return NextResponse.json(await loadConsultas(access.working.company, new URL(request.url).searchParams));
  } catch (e) {
    return companyDataErrorResponse(e) ?? serverError(e, 'No se pudieron cargar las consultas.');
  }
}
