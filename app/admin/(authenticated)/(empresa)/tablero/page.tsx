import { redirect } from 'next/navigation';
import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { loadTablero, type TableroData } from '@/lib/company/tablero-data';
import { parseRange } from '@/lib/analytics/metrics';
import { PageHeader } from '@/components/admin/panel-ui';
import TableroView from './TableroView';
import { requestTime } from '@/lib/request-time';

// Tablero de la empresa, armado en el servidor: llega con sus datos, sin pedirlos
// de nuevo al hidratar. ?range=7|30|all y ?project=<id> eligen lo que se ve.
export default async function TableroPage({ searchParams }: { searchParams: Promise<{ range?: string; project?: string }> }) {
  const sp = await searchParams;
  const range = parseRange(sp.range ?? null);
  const project = sp.project?.trim() || null;

  const access = await requireSalesCompany();
  if ('response' in access) {
    if (access.response.status === 401) redirect('/admin/login');
    return (
      <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]">
        <main className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-8 flex flex-col gap-5">
          <PageHeader size="screen" title="Tablero" hideTitle />
          <p role="alert" className="m-0 text-sm text-red-700">Esto es para administradores y gestores de la empresa.</p>
        </main>
      </div>
    );
  }

  // Un ?project= que no es de la empresa se ignora: se muestra el tablero completo.
  const company = access.working.company;
  const validProject = project && (await companyProjects(company.id)).some((p) => p.id === project) ? project : null;

  let data: TableroData | null = null;
  let error: string | null = null;
  try {
    data = await loadTablero(company, { range, project: validProject });
  } catch (e) {
    console.error('[tablero]', e);
    error = 'No se pudo cargar el tablero.';
  }

  return <TableroView initialData={data} initialError={error} initialProject={validProject ?? ''} renderedAt={requestTime()} />;
}
