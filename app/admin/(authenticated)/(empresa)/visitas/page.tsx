import { redirect } from 'next/navigation';
import { requireSalesCompany } from '@/lib/company/server';
import { loadSinVisita, loadVisitas, type SinVisitaLead, type VisitasData } from '@/lib/company/visitas-data';
import { dayKey, visitasQuery, weekOf } from '@/lib/visit-days';
import { PageHeader } from '@/components/admin/panel-ui';
import VisitasView from './VisitasView';
import { requestTime } from '@/lib/request-time';

const TZ = 'America/Argentina/Buenos_Aires';
type SearchParams = Record<string, string | string[] | undefined>;
// Como URLSearchParams.get: si el parámetro se repite, el primero.
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Agenda de visitas de la empresa, armada en el servidor: llega con la semana
// (?semana=) o la lista (?vista=lista) y las consultas sin visita, sin pedirlas
// de nuevo al hidratar. La semana se calcula igual que en la vista (visit-days).
export default async function VisitasPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;

  const access = await requireSalesCompany();
  if ('response' in access) {
    if (access.response.status === 401) redirect('/admin/login');
    return (
      <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]">
        <main className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-7 flex flex-col gap-5">
          <PageHeader size="screen" hideTitle title="Visitas" description="Recorridos con personas interesadas" />
          <p role="alert" className="m-0 text-sm text-red-700">Esto es para administradores y gestores de la empresa.</p>
        </main>
      </div>
    );
  }

  const company = access.working.company;
  const renderedAt = requestTime();
  const today = dayKey(new Date(renderedAt), TZ);
  const vista = first(sp.vista) === 'lista' ? 'lista' : 'semana';
  const query = visitasQuery({ vista, monday: weekOf(first(sp.semana), today), when: 'proximas', project: '' });

  const [visits, noVisit] = await Promise.all([
    loadVisitas(company, { when: query.get('when'), desde: query.get('desde'), hasta: query.get('hasta'), project: query.get('project') })
      .catch((e): VisitasData | null => {
        console.error('[visitas]', e);
        return null;
      }),
    // Si falla, la vista la pide sola.
    loadSinVisita(company)
      .then(({ leads }): SinVisitaLead[] | null => leads)
      .catch((e) => {
        console.error('[visitas] sin visita', e);
        return null;
      }),
  ]);

  return (
    <VisitasView
      initialData={visits}
      initialError={visits ? null : 'No se pudieron cargar las visitas.'}
      initialNoVisit={noVisit}
      initialQuery={query.toString()}
      renderedAt={renderedAt}
    />
  );
}
