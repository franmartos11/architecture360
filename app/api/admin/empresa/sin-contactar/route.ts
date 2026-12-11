import { NextResponse } from 'next/server';
import { countUncontactedLeads, requireSalesCompany } from '@/lib/company/server';

// Solo el número de consultas sin contactar de la empresa de trabajo (en modo
// soporte, la atendida): lo pide el menú lateral después de cambiar una consulta,
// en vez de volver a armar la página entera en el servidor. Quien no es
// administrador ni gestor no tiene ese número: 0. countUncontactedLeads nunca
// tira (cuenta 0 ante un error).
export async function GET() {
  const access = await requireSalesCompany();
  if ('response' in access) {
    if (access.response.status === 401) return access.response;
    return NextResponse.json({ count: 0 });
  }
  return NextResponse.json({ count: await countUncontactedLeads(access.working.company.id) });
}
