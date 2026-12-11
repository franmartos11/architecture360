import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn(), companyProjects: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const NOW = new Date('2026-12-10T15:00:00Z');
const PROJECTS = [
  { id: 'p1', name: 'Torre I', slug: 'torre-i', published: true },
  { id: 'p2', name: 'Torre II', slug: 'torre-ii', published: true },
];
const get = (qs = '') => GET(new Request(`http://localhost/api/admin/empresa/visitas${qs}`));
function setup(results: MockResult[]) {
  const admin = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}
const visit = {
  id: 'v1', project_id: 'p2', inicio: '2026-12-11T13:00:00Z', fin: '2026-12-11T13:30:00Z',
  nombre: 'Ana', telefono: '1155', notas: null, estado: 'agendada',
};

describe('GET /api/admin/empresa/visitas', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.mocked(requireSalesCompany).mockReset().mockResolvedValue({ working: { user: { id: 'u1' }, company: { id: 'c1' }, support: null } } as never);
    vi.mocked(companyProjects).mockReset().mockResolvedValue(PROJECTS);
    vi.mocked(createAdminClient).mockReset();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('sin acceso: devuelve la respuesta de requireSalesCompany', async () => {
    const admin = setup([]);
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({ error: 'x' }, { status: 403 }) } as never);
    expect((await get()).status).toBe(403);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('?project= ajeno: 404', async () => {
    const admin = setup([]);
    expect((await get('?project=ajeno')).status).toBe(404);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('?when= desconocido: 400', async () => {
    const admin = setup([]);
    expect((await get('?when=otra')).status).toBe(400);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('empresa sin proyectos: vacío sin consultar', async () => {
    const admin = setup([]);
    vi.mocked(companyProjects).mockResolvedValue([]);
    const res = await get();
    expect(await res.json()).toEqual({ visits: [], projects: [] });
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('proximas (default): fin >= ahora, sin canceladas, inicio ascendente, 200', async () => {
    const admin = setup([{ data: [visit] }]);
    const res = await get();
    expect(res.status).toBe(200);
    const q = admin.from.mock.results[0].value;
    expect(admin.from).toHaveBeenCalledWith('wa_visitas');
    expect(q.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    expect(q.gte).toHaveBeenCalledWith('fin', NOW.toISOString());
    expect(q.neq).toHaveBeenCalledWith('estado', 'cancelada');
    expect(q.order).toHaveBeenCalledWith('inicio', { ascending: true });
    expect(q.limit).toHaveBeenCalledWith(200);
    expect(await res.json()).toEqual({
      projects: [{ id: 'p1', name: 'Torre I' }, { id: 'p2', name: 'Torre II' }],
      visits: [{ id: 'v1', projectId: 'p2', projectName: 'Torre II', name: 'Ana', phone: '1155', start: '2026-12-11T13:00:00Z', end: '2026-12-11T13:30:00Z', status: 'agendada', notes: null, assignedTo: null, assignedName: null }],
    });
    // Sin nadie que acompañe no se buscan perfiles.
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('quién acompaña: devuelve el id y el nombre del perfil (una sola búsqueda)', async () => {
    const admin = setup([
      { data: [{ ...visit, assigned_to: 'u7' }, { ...visit, id: 'v2', assigned_to: 'u8' }, { ...visit, id: 'v3', assigned_to: 'u7' }] },
      { data: [{ id: 'u7', display_name: 'Ana Gil', handle: 'ana' }, { id: 'u8', display_name: null, handle: 'beto' }] },
    ]);
    const body = await (await get()).json();
    expect(admin.from.mock.results[0].value.select).toHaveBeenCalledWith(expect.stringContaining('assigned_to'));
    expect(admin.from.mock.calls[1][0]).toBe('profiles');
    expect(admin.from.mock.results[1].value.in).toHaveBeenCalledWith('id', ['u7', 'u8']);
    expect(body.visits.map((v: { assignedTo: string; assignedName: string }) => [v.assignedTo, v.assignedName])).toEqual([
      ['u7', 'Ana Gil'], ['u8', 'beto'], ['u7', 'Ana Gil'],
    ]);
  });

  it('pasadas: fin < ahora, inicio en los últimos 60 días, descendente, 200', async () => {
    const admin = setup([{ data: [] }]);
    await get('?when=pasadas&project=p1');
    const q = admin.from.mock.results[0].value;
    expect(q.in).toHaveBeenCalledWith('project_id', ['p1']);
    expect(q.lt).toHaveBeenCalledWith('fin', NOW.toISOString());
    expect(q.gte).toHaveBeenCalledWith('inicio', new Date(NOW.getTime() - 60 * 86400000).toISOString());
    expect(q.neq).not.toHaveBeenCalled();
    expect(q.order).toHaveBeenCalledWith('inicio', { ascending: false });
    expect(q.limit).toHaveBeenCalledWith(200);
  });


  it('?desde/?hasta: rango inclusivo en hora Argentina, incluye canceladas, ascendente', async () => {
    const admin = setup([{ data: [visit] }]);
    const res = await get('?desde=2026-12-07&hasta=2026-12-13');
    expect(res.status).toBe(200);
    const q = admin.from.mock.results[0].value;
    expect(q.gte).toHaveBeenCalledWith('inicio', '2026-12-07T03:00:00.000Z');
    expect(q.lte).toHaveBeenCalledWith('inicio', '2026-12-14T02:59:59.999Z');
    expect(q.neq).not.toHaveBeenCalled();
    expect(q.order).toHaveBeenCalledWith('inicio', { ascending: true });
  });

  it.each([
    ['solo desde', '?desde=2026-12-07'],
    ['solo hasta', '?hasta=2026-12-07'],
    ['formato malo', '?desde=7/12/2026&hasta=2026-12-13'],
    ['fecha inexistente', '?desde=2026-02-30&hasta=2026-03-02'],
    ['desde > hasta', '?desde=2026-12-13&hasta=2026-12-07'],
    ['más de 42 días', '?desde=2026-12-01&hasta=2027-01-12'],
  ])('rango inválido (%s): 400 sin consultar', async (_n, qs) => {
    const admin = setup([]);
    expect((await get(qs)).status).toBe(400);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('rango de exactamente 42 días: 200', async () => {
    setup([{ data: [] }]);
    expect((await get('?desde=2026-12-01&hasta=2027-01-11')).status).toBe(200);
  });

  it('error de la base: 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: null, error: new Error('boom') }]);
    expect((await get()).status).toBe(500);
  });
});
