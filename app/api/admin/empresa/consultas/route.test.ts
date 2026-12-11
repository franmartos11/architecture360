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
// Orden: total, etapas y descartadas.
const counts = (all = 0, a = 0, b = 0, c = 0, d = 0, desc = 0): MockResult[] => [{ count: all }, { count: a }, { count: b }, { count: c }, { count: d }, { count: desc }];
const lead = (n: number) => ({
  id: `l${n}`, project_id: n % 2 ? 'p1' : 'p2', name: `Lead ${n}`, email: null, phone: '1155', unit_id: 'u1', unit_name: '3B', source: 'sitio', status: 'nuevo', created_at: '2026-12-09T10:00:00Z',
  assigned_to: 'user-9', next_step: 'Llamar', next_step_at: '2026-12-12',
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
      leads: [], nextCursor: null, projects: [], at: expect.any(String),
      counts: { all: 0, nuevo: 0, contactado: 0, negociacion: 0, cerrado: 0, descartadas: 0 },
    });
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('feliz: filtra por los proyectos de la empresa, más viejas primero, pide 51', async () => {
    const admin = setup([{ data: [lead(2), lead(1)] }, ...counts(2, 1, 1, 0, 0)]);
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    const q = admin.from.mock.results[0].value;
    expect(admin.from).toHaveBeenCalledWith('leads');
    expect(q.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    expect(q.select).toHaveBeenCalledWith(expect.stringContaining('unit_id'));
    expect(q.order).toHaveBeenCalledWith('created_at', { ascending: true });
    expect(q.order).toHaveBeenCalledWith('id', { ascending: true });
    expect(q.limit).toHaveBeenCalledWith(51);
    expect(q.eq).not.toHaveBeenCalled();
    expect(body.nextCursor).toBeNull();
    expect(body.projects).toEqual([{ id: 'p1', name: 'Torre I' }, { id: 'p2', name: 'Torre II' }]);
    expect(body.leads[1]).toEqual({
      id: 'l1', projectId: 'p1', projectName: 'Torre I', name: 'Lead 1', email: null, phone: '1155', unitId: 'u1', unitName: '3B', source: 'sitio', status: 'nuevo', createdAt: '2026-12-09T10:00:00Z',
      assignedTo: 'user-9', nextStep: 'Llamar', nextStepAt: '2026-12-12', discardedAt: null, message: null, channel: null, calificacion: null, conversationId: null,
    });
    expect(body.leads[0].projectName).toBe('Torre II');
    expect(body.counts).toEqual({ all: 2, nuevo: 1, contactado: 1, negociacion: 0, cerrado: 0, descartadas: 0 });
  });

  it('las descartadas quedan afuera de la lista y de todos los conteos', async () => {
    const admin = setup([{ data: [] }, ...counts()]);
    await get();
    for (let i = 0; i < 6; i++) expect(admin.from.mock.results[i].value.is).toHaveBeenCalledWith('discarded_at', null);
    // La séptima consulta cuenta las descartadas.
    expect(admin.from.mock.results[6].value.not).toHaveBeenCalledWith('discarded_at', 'is', null);
    expect(admin.from.mock.results[0].value.select).toHaveBeenCalledWith(expect.stringContaining('next_step_at'));
    expect(admin.from.mock.results[0].value.select).toHaveBeenCalledWith(expect.stringContaining('discarded_at'));
  });

  it('una descartada trae discardedAt', async () => {
    setup([{ data: [{ ...lead(1), discarded_at: '2026-12-10T09:00:00Z' }] }, ...counts(0, 0, 0, 0, 0, 1)]);
    const body = await (await get('?status=descartadas')).json();
    expect(body.leads[0].discardedAt).toBe('2026-12-10T09:00:00Z');
  });

  describe('?responsable=', () => {
    const ANA = '11111111-1111-4111-8111-111111111111';

    it('sin: solo las que no tienen responsable, en la lista y en los conteos', async () => {
      const admin = setup([{ data: [] }, ...counts()]);
      expect((await get('?responsable=sin')).status).toBe(200);
      for (let i = 0; i < 7; i++) expect(admin.from.mock.results[i].value.is).toHaveBeenCalledWith('assigned_to', null);
      expect(admin.from).not.toHaveBeenCalledWith('company_members');
    });

    it('un administrador o gestor de la empresa: filtra por esa persona en la lista y los conteos', async () => {
      const admin = setup([{ data: { user_id: ANA } }, { data: [] }, ...counts()]);
      expect((await get(`?responsable=${ANA}`)).status).toBe(200);
      const member = admin.from.mock.results[0].value;
      expect(admin.from.mock.calls[0][0]).toBe('company_members');
      expect(member.eq).toHaveBeenCalledWith('company_id', 'c1');
      expect(member.eq).toHaveBeenCalledWith('user_id', ANA);
      expect(member.in).toHaveBeenCalledWith('role', ['administrador', 'gestor']);
      for (let i = 1; i < 8; i++) expect(admin.from.mock.results[i].value.eq).toHaveBeenCalledWith('assigned_to', ANA);
    });

    it('alguien que no es administrador ni gestor de la empresa: 400 sin listar', async () => {
      const admin = setup([{ data: null }]);
      const res = await get(`?responsable=${ANA}`);
      expect(res.status).toBe(400);
      expect(admin.from).toHaveBeenCalledTimes(1);
    });

    it('un id mal formado: 400 sin tocar la base', async () => {
      const admin = setup([]);
      expect((await get('?responsable=cualquiera')).status).toBe(400);
      expect(admin.from).not.toHaveBeenCalled();
    });
  });

  describe('?id= (una consulta puntual, para el link directo)', () => {
    const ID = '22222222-2222-4222-8222-222222222222';

    it('la encuentra aunque esté descartada, acotada a los proyectos de la empresa', async () => {
      const admin = setup([{ data: { ...lead(1), id: ID, discarded_at: '2026-12-10T09:00:00Z' } }]);
      const res = await get(`?id=${ID}`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.lead).toMatchObject({ id: ID, projectName: 'Torre I', discardedAt: '2026-12-10T09:00:00Z' });
      const q = admin.from.mock.results[0].value;
      expect(q.eq).toHaveBeenCalledWith('id', ID);
      expect(q.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
      expect(q.is).not.toHaveBeenCalled();
      expect(q.not).not.toHaveBeenCalled();
      expect(admin.from).toHaveBeenCalledTimes(1);
    });

    it('de otra empresa o inexistente: 404', async () => {
      setup([{ data: null }]);
      expect((await get(`?id=${ID}`)).status).toBe(404);
    });

    it('id mal formado: 400', async () => {
      const admin = setup([]);
      expect((await get('?id=abc')).status).toBe(400);
      expect(admin.from).not.toHaveBeenCalled();
    });
  });

  it('?status=descartadas lista solo las descartadas, sin filtro de etapa, y cuenta las descartadas', async () => {
    const admin = setup([{ data: [lead(1)] }, ...counts(5, 2, 1, 1, 1, 3)]);
    const res = await get('?status=descartadas');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.counts.descartadas).toBe(3);
    const list = admin.from.mock.results[0].value;
    expect(list.not).toHaveBeenCalledWith('discarded_at', 'is', null);
    expect(list.is).not.toHaveBeenCalled();
    expect(list.eq).not.toHaveBeenCalled();
    // Los conteos siguen sin las descartadas, menos el de descartadas.
    expect(admin.from.mock.results[1].value.is).toHaveBeenCalledWith('discarded_at', null);
    expect(admin.from.mock.results[6].value.not).toHaveBeenCalledWith('discarded_at', 'is', null);
  });

  it('sin responsable ni próximo paso: null', async () => {
    setup([{ data: [{ ...lead(1), assigned_to: undefined, next_step: undefined, next_step_at: undefined }] }, ...counts(1, 1)]);
    const body = await (await get()).json();
    expect(body.leads[0]).toMatchObject({ assignedTo: null, nextStep: null, nextStepAt: null });
  });

  it('el orden se pide a la base: más viejas primero por defecto (también con un orden inválido); recientes, al revés', async () => {
    for (const [qs, asc] of [['', true], ['?orden=cualquiera', true], ['?orden=recientes', false]] as const) {
      vi.mocked(createAdminClient).mockReset();
      const admin = setup([{ data: [lead(1), lead(2)] }, ...counts(2)]);
      const body = await (await get(qs)).json();
      expect(body.leads.map((l: { id: string }) => l.id)).toEqual(['l1', 'l2']); // como vienen
      expect(admin.from.mock.results[0].value.order).toHaveBeenCalledWith('created_at', { ascending: asc });
    }
  });

  it('con más de 50 devuelve 50 y el cursor de la última', async () => {
    const ID = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    const rows = Array.from({ length: 51 }, (_, i) => ({ ...lead(i), id: ID(i), created_at: `2026-12-09T10:00:${String(i).padStart(2, '0')}.5+00:00` }));
    setup([{ data: rows }, ...counts(500)]);
    const body = await (await get()).json();
    expect(body.leads).toHaveLength(50);
    expect(body.nextCursor).toBe(`2026-12-09T10:00:49.5+00:00|${ID(49)}`);
  });

  it('?cursor= sigue después de esa consulta (fecha y, si empatan, id), en el sentido del orden', async () => {
    const ID = '22222222-2222-4222-8222-222222222222';
    const at = '2026-12-09T10:00:00.123456+00:00';
    const admin = setup([{ data: [] }, ...counts()]);
    expect((await get(`?cursor=${encodeURIComponent(`${at}|${ID}`)}`)).status).toBe(200);
    expect(admin.from.mock.results[0].value.or).toHaveBeenCalledWith(`created_at.gt."${at}",and(created_at.eq."${at}",id.gt.${ID})`);
    vi.mocked(createAdminClient).mockReset();
    const rec = setup([{ data: [] }, ...counts()]);
    await get(`?orden=recientes&cursor=${encodeURIComponent(`${at}|${ID}`)}`);
    expect(rec.from.mock.results[0].value.or).toHaveBeenCalledWith(`created_at.lt."${at}",and(created_at.eq."${at}",id.lt.${ID})`);
  });

  it('?cursor= mal formado (lo que iría dentro del filtro): 400 sin tocar la base', async () => {
    const admin = setup([]);
    for (const c of ['x', '2026-12-09T10:00:00Z|no-uuid', '2026-12-09),id.gt.(x|22222222-2222-4222-8222-222222222222']) {
      expect((await get(`?cursor=${encodeURIComponent(c)}`)).status).toBe(400);
    }
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('unitId es null si la consulta no tiene unidad', async () => {
    setup([{ data: [{ ...lead(1), unit_id: null }] }, ...counts(1, 1)]);
    const body = await (await get()).json();
    expect(body.leads[0].unitId).toBeNull();
  });

  it('trae el mensaje, el canal registrado (o el ?ref= crudo) y la calificación; "General" no es una unidad', async () => {
    const calificacion = { temperatura: 'caliente', presupuesto: 'USD 120.000', ambientes: 3 };
    const admin = setup([
      { data: [
        { ...lead(1), message: 'Hola', ref: 'remax', calificacion, unit_name: 'General', unit_id: null },
        { ...lead(3), ref: 'otra', message: '  ' },
      ] },
      ...counts(2),
      { data: [{ project_id: 'p1', slug: 'remax', name: 'RE/MAX Centro' }] },
    ]);
    const body = await (await get()).json();
    expect(body.leads[0]).toMatchObject({ message: 'Hola', channel: 'RE/MAX Centro', calificacion, unitName: null });
    expect(body.leads[1]).toMatchObject({ message: null, channel: '?ref=otra', calificacion: null });
    expect(admin.from).toHaveBeenLastCalledWith('project_channels');
    expect(admin.from.mock.results[7].value.in).toHaveBeenCalledWith('project_id', ['p1']);
    expect(admin.from.mock.results[0].value.select).toHaveBeenCalledWith(expect.stringContaining('message'));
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

  it('conteos: un head count por etapa, el total y las descartadas, con proyecto y búsqueda', async () => {
    const admin = setup([{ data: [] }, ...counts()]);
    await get('?project=p1&q=ana');
    expect(admin.from).toHaveBeenCalledTimes(7);
    const stages = ['nuevo', 'contactado', 'negociacion', 'cerrado'];
    for (let i = 1; i <= 6; i++) {
      const c = admin.from.mock.results[i].value;
      expect(c.select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
      expect(c.in).toHaveBeenCalledWith('project_id', ['p1']);
      expect(c.or).toHaveBeenCalledWith('name.ilike.%ana%,email.ilike.%ana%,phone.ilike.%ana%');
      if (i === 1) expect(c.eq).not.toHaveBeenCalled();
      else if (i === 6) expect(c.eq).not.toHaveBeenCalled();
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

  it('?nuevas_desde=: cuántas llegaron después, en todos los proyectos o en el elegido', async () => {
    let admin = setup([{ count: 3 }]);
    let res = await get('?nuevas_desde=2026-12-11T10:00:00.000Z');
    expect(await res.json()).toEqual({ count: 3 });
    let q = admin.from.mock.results[0].value;
    expect(q.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    expect(q.is).toHaveBeenCalledWith('discarded_at', null);
    expect(q.gt).toHaveBeenCalledWith('created_at', '2026-12-11T10:00:00.000Z');

    admin = setup([{ count: 1 }]);
    res = await get('?nuevas_desde=2026-12-11T10:00:00.000Z&project=p2');
    expect(await res.json()).toEqual({ count: 1 });
    q = admin.from.mock.results[0].value;
    expect(q.in).toHaveBeenCalledWith('project_id', ['p2']);

    // Un proyecto ajeno no cuenta nada (ni toca la base).
    admin = setup([]);
    expect(await (await get('?nuevas_desde=2026-12-11T10:00:00.000Z&project=otro')).json()).toEqual({ count: 0 });
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('?nuevas_desde= con una fecha inválida: 400', async () => {
    const admin = setup([]);
    expect((await get('?nuevas_desde=ayer')).status).toBe(400);
    expect(admin.from).not.toHaveBeenCalled();
  });
});
