import { NextResponse } from 'next/server';
import { requireSalesCompany } from '@/lib/company/server';
import { countNuevas, loadConsultas, loadRelacionadas } from '@/lib/company/consultas-data';
import { companyDataErrorResponse } from '@/lib/company/data-error';
import { serverError } from '@/lib/api-errors';

// Bandeja de consultas de todos los proyectos de la empresa (administradores y
// gestores). Las descartadas no se listan ni se cuentan, salvo con ?status=descartadas. ?project=<id>&status=<etapa>&q=<texto>
// &responsable=<userId>|sin (sin = sin asignar; el userId tiene que ser administrador o gestor de la empresa)
// &paso=vencido|hoy (próximo paso antes de hoy, o de hoy). Los conteos salen de company_lead_counts (schema.sql).
// De a 50: ?orden=viejas|recientes; sin orden, las sin responder más viejas primero y el resto más recientes.
// ?cursor=<nextCursor> trae la página siguiente, solo { leads, nextCursor } (sin volver a contar).
// ?id=<uuid>: solo esa consulta ({ lead }), aunque esté descartada (el link directo ?consulta=<id> del panel).
// ?relacionadas=<uuid>: las otras consultas de la misma persona en la empresa ({ leads }; lib/lead-duplicados.ts).
// ?nuevas_desde=<iso>[&project=<id>]: cuántas llegaron después ({ count }), para el aviso de nuevas.
// La lógica está en loadConsultas, que también usa la página para llegar con los datos;
// esta ruta sirve los cambios de filtro y las recargas desde el cliente.
// Spec: docs/superpowers/specs/2026-12-10-paneles-empresa-y-plataforma-design.md
export async function GET(request: Request) {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;

  try {
    const sp = new URL(request.url).searchParams;
    const relacionadas = sp.get('relacionadas');
    if (relacionadas !== null) return NextResponse.json({ leads: await loadRelacionadas(access.working.company, relacionadas) });
    const desde = sp.get('nuevas_desde');
    if (desde !== null) return NextResponse.json({ count: await countNuevas(access.working.company, desde, sp.get('project') || null) });
    return NextResponse.json(await loadConsultas(access.working.company, sp));
  } catch (e) {
    return companyDataErrorResponse(e) ?? serverError(e, 'No se pudieron cargar las consultas.');
  }
}
