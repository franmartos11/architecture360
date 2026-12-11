import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ companyProjects: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { companyProjects, type MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { CompanyDataError } from './data-error';
import { loadSinVisita, loadVisitas } from './visitas-data';

const NOW = new Date('2026-12-10T15:00:00Z');
const company = { id: 'c1', name: 'Acme', status: 'approved', maxProjects: 8, role: 'administrador' } as MyCompany;
const supported = { id: 'c-soporte', name: 'Atendida', status: 'approved', maxProjects: 3, role: 'administrador' } as MyCompany;
const P1 = { id: 'p1', name: 'Torre I', slug: 'torre-i', published: true };
const visit = { id: 'v1', project_id: 'p1', inicio: '2026-12-11T13:00:00Z', fin: '2026-12-11T13:30:00Z', nombre: 'Ana', telefono: '1155', notas: null, estado: 'agendada', assigned_to: null };
const lead = (id: string) => ({ id, project_id: 'p1', name: id, phone: '11', unit_name: 'D2-A', created_at: '2026-12-01T10:00:00Z' });

function setup(results: MockResult[]) {
  const admin = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}
async function rejection(p: Promise<unknown>): Promise<CompanyDataError> {
  try { await p; } catch (e) { return e as CompanyDataError; }
  throw new Error('no falló');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.mocked(companyProjects).mockReset().mockResolvedValue([P1]);
  vi.mocked(createAdminClient).mockReset();
});
afterEach(() => { vi.useRealTimers(); });

describe('loadVisitas', () => {
  it('semana: visitas que empiezan en el rango (hora Argentina), con la forma de la ruta', async () => {
    const admin = setup([{ data: [visit] }]);
    const data = await loadVisitas(company, { desde: '2026-12-07', hasta: '2026-12-13', project: null });
    expect(data).toEqual({
      visits: [{
        id: 'v1', projectId: 'p1', projectName: 'Torre I', name: 'Ana', phone: '1155', start: visit.inicio, end: visit.fin,
        status: 'agendada', notes: null, assignedTo: null, assignedName: null,
      }],
      projects: [{ id: 'p1', name: 'Torre I' }],
    });
    const q = admin.from.mock.results[0].value;
    expect(q.gte).toHaveBeenCalledWith('inicio', '2026-12-07T03:00:00.000Z');
    expect(q.lte).toHaveBeenCalledWith('inicio', '2026-12-14T02:59:59.999Z');
  });

  it('lista: when=proximas por defecto', async () => {
    const admin = setup([{ data: [] }]);
    await loadVisitas(company, {});
    const q = admin.from.mock.results[0].value;
    expect(q.gte).toHaveBeenCalledWith('fin', NOW.toISOString());
    expect(q.neq).toHaveBeenCalledWith('estado', 'cancelada');
  });

  it('validación: 400 con el mensaje de la ruta; proyecto ajeno 404', async () => {
    const admin = setup([]);
    const w = await rejection(loadVisitas(company, { when: 'otra' }));
    expect([w.status, w.message]).toEqual([400, 'Período inválido.']);
    const r = await rejection(loadVisitas(company, { desde: '2026-01-01', hasta: '2026-03-01' }));
    expect([r.status, r.message]).toEqual([400, 'Rango de fechas inválido (máximo 42 días).']);
    const p = await rejection(loadVisitas(company, { project: 'ajeno' }));
    expect(p).toBeInstanceOf(CompanyDataError);
    expect([p.status, p.message]).toEqual([404, 'Proyecto no encontrado.']);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('modo soporte: los proyectos de la empresa atendida', async () => {
    vi.mocked(companyProjects).mockResolvedValue([{ ...P1, id: 'ps', name: 'De la atendida' }]);
    const admin = setup([{ data: [] }]);
    const data = await loadVisitas(supported, {});
    expect(companyProjects).toHaveBeenCalledWith('c-soporte');
    expect(admin.from.mock.results[0].value.in).toHaveBeenCalledWith('project_id', ['ps']);
    expect(data.projects).toEqual([{ id: 'ps', name: 'De la atendida' }]);
  });
});

describe('loadSinVisita', () => {
  it('deja afuera las consultas con una visita próxima', async () => {
    setup([{ data: [lead('a'), lead('b')] }, { data: [{ lead_id: 'b' }] }]);
    const data = await loadSinVisita(company);
    expect(data.leads.map((l) => l.id)).toEqual(['a']);
    expect(data.leads[0]).toMatchObject({ projectId: 'p1', projectName: 'Torre I', unitName: 'D2-A' });
  });

  it('empresa sin proyectos: vacío sin consultar', async () => {
    vi.mocked(companyProjects).mockResolvedValue([]);
    const admin = setup([]);
    expect(await loadSinVisita(company)).toEqual({ leads: [] });
    expect(admin.from).not.toHaveBeenCalled();
  });
});
