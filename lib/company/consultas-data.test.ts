import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ companyProjects: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { companyProjects, type MyCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { CompanyDataError } from './data-error';
import { loadConsulta, loadConsultas } from './consultas-data';

const company = { id: 'c1', name: 'Acme', status: 'approved', maxProjects: 8, role: 'administrador' } as MyCompany;
// En modo soporte, getWorkingCompany/requireSalesCompany devuelven la empresa atendida.
const supported = { id: 'c-soporte', name: 'Atendida', status: 'approved', maxProjects: 3, role: 'administrador' } as MyCompany;
const P1 = { id: 'p1', name: 'Torre I', slug: 'torre-i', published: true };
const ANA = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
const counts = (all = 0): MockResult[] => [{ count: all }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }];
const row = (id: string) => ({
  id, project_id: 'p1', name: 'Ana', email: null, phone: null, unit_id: null, unit_name: null, source: 'sitio', status: 'nuevo',
  created_at: '2026-12-09T10:00:00Z', assigned_to: null, next_step: null, next_step_at: null, discarded_at: null,
});

function setup(results: MockResult[]) {
  const admin = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}

async function rejection(p: Promise<unknown>): Promise<CompanyDataError> {
  try {
    await p;
  } catch (e) {
    return e as CompanyDataError;
  }
  throw new Error('no falló');
}

describe('loadConsultas', () => {
  beforeEach(() => {
    vi.mocked(companyProjects).mockReset().mockResolvedValue([P1]);
    vi.mocked(createAdminClient).mockReset();
  });

  it('acepta un objeto o URLSearchParams y devuelve la bandeja', async () => {
    setup([{ data: [row('l1')] }, ...counts(1)]);
    const data = await loadConsultas(company, { status: 'nuevo', orden: undefined });
    expect(data).toMatchObject({ leads: [{ id: 'l1', projectName: 'Torre I' }], nextCursor: null, projects: [{ id: 'p1', name: 'Torre I' }] });

    vi.mocked(createAdminClient).mockReset();
    const admin = setup([{ data: [] }, ...counts()]);
    await loadConsultas(company, new URLSearchParams('status=nuevo&q=ana'));
    expect(admin.from.mock.results[0].value.eq).toHaveBeenCalledWith('status', 'nuevo');
    expect(admin.from.mock.results[0].value.or).toHaveBeenCalledWith(expect.stringContaining('name.ilike.%ana%'));
  });

  it('errores de validación: CompanyDataError 400 con el mensaje de la ruta, sin tocar la base', async () => {
    const admin = setup([]);
    for (const [params, message] of [
      [{ id: 'abc' }, 'Id inválido.'],
      [{ responsable: 'cualquiera' }, 'Responsable inválido.'],
      [{ status: 'otra' }, 'Etapa inválida.'],
    ] as const) {
      const e = await rejection(loadConsultas(company, params));
      expect(e).toBeInstanceOf(CompanyDataError);
      expect(e.status).toBe(400);
      expect(e.message).toBe(message);
    }
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('responsable que no es de la empresa: 400; proyecto ajeno: 404', async () => {
    setup([{ data: null }]);
    const e = await rejection(loadConsultas(company, { responsable: ANA }));
    expect(e.status).toBe(400);
    expect(e.message).toBe('Ese responsable no es administrador ni gestor de la empresa.');
    const p = await rejection(loadConsultas(company, { project: 'ajeno' }));
    expect(p.status).toBe(404);
    expect(p.message).toBe('Proyecto no encontrado.');
  });

  it('?id=: devuelve { lead }', async () => {
    setup([{ data: row(ID) }]);
    expect(await loadConsultas(company, { id: ID })).toMatchObject({ lead: { id: ID, projectName: 'Torre I' } });
  });

  it('modo soporte: con la empresa atendida, sus proyectos y sus responsables', async () => {
    vi.mocked(companyProjects).mockResolvedValue([{ ...P1, id: 'ps', name: 'De la atendida' }]);
    const admin = setup([{ data: { user_id: ANA } }, { data: [{ ...row('l1'), project_id: 'ps' }] }, ...counts(1)]);
    const data = await loadConsultas(supported, { responsable: ANA });
    expect(companyProjects).toHaveBeenCalledWith('c-soporte');
    expect(admin.from.mock.results[0].value.eq).toHaveBeenCalledWith('company_id', 'c-soporte');
    expect(admin.from.mock.results[1].value.in).toHaveBeenCalledWith('project_id', ['ps']);
    expect(data).toMatchObject({ leads: [{ id: 'l1', projectName: 'De la atendida' }], projects: [{ id: 'ps', name: 'De la atendida' }] });
  });
});

describe('loadConsulta', () => {
  beforeEach(() => {
    vi.mocked(companyProjects).mockReset().mockResolvedValue([P1]);
    vi.mocked(createAdminClient).mockReset();
  });

  it('la encuentra aunque esté descartada, acotada a los proyectos de la empresa', async () => {
    const admin = setup([{ data: { ...row(ID), discarded_at: '2026-12-10T09:00:00Z' } }]);
    expect(await loadConsulta(company, ID)).toMatchObject({ id: ID, discardedAt: '2026-12-10T09:00:00Z' });
    expect(admin.from.mock.results[0].value.in).toHaveBeenCalledWith('project_id', ['p1']);
  });

  it('inexistente o de otra empresa: 404', async () => {
    setup([{ data: null }]);
    const e = await rejection(loadConsulta(company, ID));
    expect(e.status).toBe(404);
    expect(e.message).toBe('Consulta no encontrada.');
  });
});
