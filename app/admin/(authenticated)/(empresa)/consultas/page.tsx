import { redirect } from 'next/navigation';
import { requireSalesCompany, companyProjects, type MyCompany } from '@/lib/company/server';
import { PASOS, isUuid, loadConsulta, loadConsultas, type CompanyLead, type ConsultasData, type Paso } from '@/lib/company/consultas-data';
import { loadEquipo } from '@/lib/company/equipo-data';
import { CompanyDataError } from '@/lib/company/data-error';
import { LEAD_STAGES } from '@/lib/company-dashboard';
import { consultasQuery } from '@/lib/consultas-query';
import type { Assignee } from '@/components/admin/LeadFollowUp';
import ConsultasView, { type ConsultasFilters } from './ConsultasView';
import { requestTime } from '@/lib/request-time';

type SearchParams = Record<string, string | string[] | undefined>;
// Como URLSearchParams.get: si el parámetro se repite, el primero.
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Los filtros de la URL, cada uno validado como lo valida la ruta; uno inválido vuelve a su valor por defecto. */
function filtersFromUrl(sp: SearchParams): ConsultasFilters {
  const status = first(sp.status) ?? '';
  const responsable = first(sp.responsable) ?? '';
  return {
    stage: status === 'descartadas' || (LEAD_STAGES as readonly string[]).includes(status) ? (status as ConsultasFilters['stage']) : 'all',
    project: first(sp.project) ?? '',
    responsable: responsable === 'sin' || isUuid(responsable) ? responsable : '',
    orden: first(sp.orden) === 'recientes' || first(sp.orden) === 'viejas' ? (first(sp.orden) as ConsultasFilters['orden']) : '',
    q: (first(sp.q) ?? '').trim(),
    paso: PASOS.includes(first(sp.paso) as Paso) ? (first(sp.paso) as Paso) : '',
  };
}

// Lo mismo que la vista le pide a la API para esos filtros (el mismo armado: consultasQuery).
const toParams = (f: ConsultasFilters): Record<string, string> => Object.fromEntries(consultasQuery(f));

// La bandeja con los filtros de la URL. Un proyecto que no es de la empresa se
// ignora; un responsable que no es administrador ni gestor (400 de la carga)
// también: se vuelve a cargar con todos.
async function loadInbox(company: MyCompany, wanted: ConsultasFilters): Promise<{ data: ConsultasData; filters: ConsultasFilters }> {
  const projects = await companyProjects(company.id);
  let filters = { ...wanted, project: projects.some((p) => p.id === wanted.project) ? wanted.project : '' };
  try {
    return { data: (await loadConsultas(company, toParams(filters))) as ConsultasData, filters };
  } catch (e) {
    if (!(e instanceof CompanyDataError) || !filters.responsable || filters.responsable === 'sin') throw e;
    filters = { ...filters, responsable: '' };
    return { data: (await loadConsultas(company, toParams(filters))) as ConsultasData, filters };
  }
}

// Consultas de la empresa, armadas en el servidor: la bandeja, el equipo y la
// consulta del link (?consulta=<id>) llegan juntas, sin pedirlas de nuevo al hidratar.
export default async function ConsultasPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;

  const access = await requireSalesCompany();
  if ('response' in access) {
    if (access.response.status === 401) redirect('/admin/login');
    return (
      <div className="min-h-[calc(100vh-var(--app-bar-h))] bg-[#F5F3EE]">
        <main className="max-w-[1240px] mx-auto px-4 py-6 sm:px-6 sm:py-7 flex flex-col gap-5">
          <h1 className="sr-only">Consultas</h1>
          <p role="alert" className="m-0 text-sm text-red-700">Esto es para administradores y gestores de la empresa.</p>
        </main>
      </div>
    );
  }

  const company = access.working.company;
  const openId = first(sp.consulta) ?? null;

  const [inbox, team] = await Promise.all([
    loadInbox(company, filtersFromUrl(sp)).catch((e) => {
      console.error('[consultas]', e);
      return null;
    }),
    // Si falla, la lista de responsables queda vacía (como antes en el cliente).
    loadEquipo(company)
      .then(({ members }): Assignee[] => members.map((m) => ({ userId: m.userId, label: m.name })))
      .catch((e) => {
        console.error('[consultas] equipo', e);
        return [] as Assignee[];
      }),
  ]);

  // La del link, solo si no vino en la lista (descartada o filtrada).
  const inList = !!inbox && !!openId && inbox.data.leads.some((l) => l.id === openId);
  const linked = openId && inbox && !inList ? await loadConsulta(company, openId).catch((): CompanyLead | null => null) : null;
  return (
    <ConsultasView
      initialData={inbox?.data ?? null}
      initialError={inbox ? null : 'No se pudieron cargar las consultas.'}
      initialFilters={inbox?.filters ?? filtersFromUrl({})}
      initialTeam={team}
      initialLead={inList ? null : linked}
      renderedAt={requestTime()}
      meId={access.working.user.id}
    />
  );
}
