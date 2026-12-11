import { NextResponse } from 'next/server';
import { requireSalesCompany } from '@/lib/company/server';
import { loadSinVisita } from '@/lib/company/visitas-data';
import { serverError } from '@/lib/api-errors';

// "Consultas sin visita": las más nuevas de la empresa (sin descartar ni cerradas)
// que no tienen una visita próxima (agendada o confirmada, que no terminó).
// Para elegir a quién invitar en "Agendar visita". La lógica está en loadSinVisita,
// que también usa la página de Visitas.
export async function GET() {
  const access = await requireSalesCompany();
  if ('response' in access) return access.response;

  try {
    return NextResponse.json(await loadSinVisita(access.working.company));
  } catch (e) {
    return serverError(e, 'No se pudieron cargar las consultas.');
  }
}
