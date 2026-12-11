import { redirect } from 'next/navigation';
import { getMyCompany } from '@/lib/company/server';
import { loadEmpresa, type EmpresaData } from '@/lib/company/empresa-data';
import EmpresaView from './EmpresaView';
import { requestTime } from '@/lib/request-time';

// Mi empresa (Equipo), armada en el servidor: llega con sus datos, sin pedirlos
// de nuevo al hidratar. Sin sesión va al login; sin empresa, a /admin/acceso.
export default async function EmpresaPage() {
  const mine = await getMyCompany();
  if (!mine) redirect('/admin/login');
  if (!mine.company) redirect('/admin/acceso');

  let data: EmpresaData | null = null;
  let error: string | null = null;
  try {
    data = await loadEmpresa(mine.company);
  } catch (e) {
    console.error('[empresa]', e);
    error = 'No se pudo cargar tu empresa. Probá de nuevo en un rato.';
  }

  return <EmpresaView initialData={data} initialError={error} renderedAt={requestTime()} meId={mine.user.id} />;
}
