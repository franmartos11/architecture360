import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn(), companyProjects: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const PROJECTS = [
  { id: 'p1', name: 'Torre I', slug: 'torre-i', published: true },
  { id: 'p2', name: 'Torre II', slug: 'torre-ii', published: true },
];
const get = (qs = '') => GET(new Request(`http://localhost/api/admin/empresa/consultas${qs}`));

// Orden de .from(): la lista, el total y un conteo por etapa (nuevo, contactado, negociacion, cerrado).
function setup(results: MockResult[]) {
  const admin = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}
const counts = (all = 0, a = 0, b = 0, c = 0, d = 0): MockResult[] => [{ count: all }, { count: a }, { count: b }, { count: c }, { count: d }];
const lead = (n: number) => ({
  id: `l${n}`, project_id: n % 2 ? 'p1' : 'p2', name: `Lead ${n}`, email: null, phone: '1155', unit_name: '3B', source: 'sitio', status: 'nuevo', created_at: '2026-12-09T10:00:00Z',
});

describe('GET /api/admin/empresa/consultas', () => {
  beforeEach(() => {
    vi.mocked(requireSalesCompany).mockReset().mockResolvedValue({ working: { user: { id: 'u1' }, company: { id: 'c1' }, support: null } } as never);
    vi.mocked(companyProjects).mockReset().mockResolvedValue(PROJECTS);
    vi.mocked(createAdminClient).mockReset();
  });

  it('sin acceso: devuelve la respuesta de requireSalesCompany sin tocar la base', async () => {
    const admin = setup([]);
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({ error: 'x' }, { status: 403 }) } as never);
    expect((await get()).status).toBe(403);
    expect(companyProjects).not.toHaveBeenCalled();
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('?project= de otra empresa: 404', async () => {
    const admin = setup([]);
    expect((await get('?project=ajeno')).status).toBe(404);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('?status= desconocido: 400', async () => {
    const admin = setup([]);
    expect((await get('?status=otra')).status).toBe(400);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('empresa sin proyectos: vacío, sin consultar leads', async () => {
    const admin = setup([]);
    vi.mocked(companyProjects).mockResolvedValue([]);
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      leads: [], truncated: false, projects: [],
      counts: { all: 0, nuevo: 0, contactado: 0, negociacion: 0, cerrado: 0 },
    });
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('feliz: filtra por los proyectos de la empresa, más nuevos primero, pide 301', async () => {
    const admin = setup([{ data: [lead(1), lead(2)] }, ...counts(2, 1, 1, 0, 0)]);
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    const q = admin.from.mock.results[0].value;
    expect(admin.from).toHaveBeenCalledWith('leads');
    expect(q.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    expect(q.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(q.limit).toHaveBeenCalledWith(301);
    expect(q.eq).not.toHaveBeenCalled();
    expect(body.truncated).toBe(false);
    expect(body.projects).toEqual([{ id: 'p1', name: 'Torre I' }, { id: 'p2', name: 'Torre II' }]);
    expect(body.leads[0]).toEqual({
      id: 'l1', projectId: 'p1', projectName: 'Torre I', name: 'Lead 1', email: null, phone: '1155', unitName: '3B', source: 'sitio', status: 'nuevo', createdAt: '2026-12-09T10:00:00Z',
    });
    expect(body.leads[1].projectName).toBe('Torre II');
    expect(body.counts).toEqual({ all: 2, nuevo: 1, contactado: 1, negociacion: 0, cerrado: 0 });
  });

  it('con 301 filas devuelve 300 y truncated', async () => {
    setup([{ data: Array.from({ length: 301 }, (_, i) => lead(i)) }, ...counts(500)]);
    const body = await (await get()).json();
    expect(body.leads).toHaveLength(300);
    expect(body.truncated).toBe(true);
  });

  it('?project= propio acota la consulta a ese proyecto', async () => {
    const admin = setup([{ data: [] }, ...counts()]);
    await get('?project=p2');
    expect(admin.from.mock.results[0].value.in).toHaveBeenCalledWith('project_id', ['p2']);
    expect(admin.from.mock.results[1].value.in).toHaveBeenCalledWith('project_id', ['p2']);
  });

  it('?status=nuevo agrega el filtro de etapa a la lista, pero no a los conteos', async () => {
    const admin = setup([{ data: [] }, ...counts()]);
    await get('?status=nuevo');
    expect(admin.from.mock.results[0].value.eq).toHaveBeenCalledWith('status', 'nuevo');
    // total: sin filtro de etapa
    expect(admin.from.mock.results[1].value.eq).not.toHaveBeenCalled();
  });

  it('?q= busca en nombre, mail y teléfono, y escapa los comodines', async () => {
    const admin = setup([{ data: [] }, ...counts()]);
    await get('?q=ana');
    expect(admin.from.mock.results[0].value.or).toHaveBeenCalledWith('name.ilike.%ana%,email.ilike.%ana%,phone.ilike.%ana%');
    vi.mocked(createAdminClient).mockReset();
    const admin2 = setup([{ data: [] }, ...counts()]);
    await get(`?q=${encodeURIComponent('a,b%')}`);
    expect(admin2.from.mock.results[0].value.or).toHaveBeenCalledWith('name.ilike.%ab\\%%,email.ilike.%ab\\%%,phone.ilike.%ab\\%%');
  });

  it('conteos: un head count por etapa y el total, con proyecto y búsqueda', async () => {
    const admin = setup([{ data: [] }, ...counts()]);
    await get('?project=p1&q=ana');
    expect(admin.from).toHaveBeenCalledTimes(6);
    const stages = ['nuevo', 'contactado', 'negociacion', 'cerrado'];
    for (let i = 1; i <= 5; i++) {
      const c = admin.from.mock.results[i].value;
      expect(c.select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
      expect(c.in).toHaveBeenCalledWith('project_id', ['p1']);
      expect(c.or).toHaveBeenCalledWith('name.ilike.%ana%,email.ilike.%ana%,phone.ilike.%ana%');
      if (i === 1) expect(c.eq).not.toHaveBeenCalled();
      else expect(c.eq).toHaveBeenCalledWith('status', stages[i - 2]);
    }
  });

  it('error de la base: 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: null, error: new Error('boom') }, ...counts()]);
    expect((await get()).status).toBe(500);
  });

  it('error en un conteo: 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: [] }, { count: null, error: new Error('boom') }, ...counts().slice(1)]);
    expect((await get()).status).toBe(500);
  });
});
