import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn(), companyProjects: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const NOW = new Date('2026-12-10T15:00:00Z');
const UUID_LEAD = '11111111-1111-4111-8111-111111111111';
const UUID_USER = '22222222-2222-4222-8222-222222222222';
const base = { projectId: 'p1', name: 'Ana', date: '2026-12-15', time: '10:30' };
const post = (body: unknown) => POST(new Request('http://localhost/api/admin/empresa/visitas', { method: 'POST', body: JSON.stringify(body) }));
function setup(results: MockResult[]) {
  const admin = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}
const insertOf = (admin: ReturnType<typeof setup>, call: number) => admin.from.mock.results[call].value.insert.mock.calls[0][0];

describe('POST /api/admin/empresa/visitas', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.mocked(requireSalesCompany).mockReset().mockResolvedValue({ working: { user: { id: 'u1' }, company: { id: 'c1' }, support: null } } as never);
    vi.mocked(companyProjects).mockReset().mockResolvedValue([{ id: 'p1', name: 'Torre I', slug: 't', published: true }]);
    vi.mocked(createAdminClient).mockReset();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('editor (o sin acceso): 403 sin tocar la base', async () => {
    const admin = setup([]);
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({ error: 'x' }, { status: 403 }) } as never);
    expect((await post(base)).status).toBe(403);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('proyecto ajeno: 404', async () => {
    const admin = setup([]);
    expect((await post({ ...base, projectId: 'otro' })).status).toBe(404);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it.each([['08:30'], ['18:45'], ['10:15'], ['19:00'], ['25:00']])('hora %s fuera de rango o de grilla: 400', async (time) => {
    const admin = setup([]);
    expect((await post({ ...base, time })).status).toBe(400);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('fecha pasada: 400', async () => {
    setup([]);
    expect((await post({ ...base, date: '2026-12-09' })).status).toBe(400);
  });

  it('termina después de las 19: 400', async () => {
    setup([]);
    expect((await post({ ...base, time: '18:30', minutes: 45 })).status).toBe(400);
  });

  it('guarda inicio y fin en hora Argentina, saneado, 201', async () => {
    const admin = setup([{ data: [] }, { data: { id: 'v1' } }]);
    const res = await post({ ...base, name: ' <b>Ana</b> ', phone: '11 5555', note: 'viene\ncon pareja' });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 'v1' });
    const row = insertOf(admin, 1);
    expect(row).toMatchObject({
      project_id: 'p1', inicio: '2026-12-15T13:30:00.000Z', fin: '2026-12-15T14:00:00.000Z',
      telefono: '11 5555', lead_id: null, assigned_to: null, estado: 'agendada',
    });
    expect(row.nombre).not.toContain('<');
    expect(row.notas).toBe('viene\ncon pareja');
  });

  it('duración 60: el fin se corre', async () => {
    const admin = setup([{ data: [] }, { data: { id: 'v1' } }]);
    await post({ ...base, minutes: 60 });
    expect(insertOf(admin, 1).fin).toBe('2026-12-15T14:30:00.000Z');
  });

  it('turno ocupado (se pisa con otra visita): 409 con el mensaje del bot, sin insertar', async () => {
    const admin = setup([{ data: [{ id: 'x' }] }]);
    const res = await post(base);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Ese turno se acaba de ocupar/);
    const q = admin.from.mock.results[0].value;
    expect(q.in).toHaveBeenCalledWith('estado', ['agendada', 'confirmada']);
    expect(q.lt).toHaveBeenCalledWith('inicio', '2026-12-15T14:00:00.000Z');
    expect(q.gt).toHaveBeenCalledWith('fin', '2026-12-15T13:30:00.000Z');
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('carrera: el índice único (23505) también da 409', async () => {
    setup([{ data: [] }, { data: null, error: { code: '23505' } }]);
    expect((await post(base)).status).toBe(409);
  });

  it('consulta de otro proyecto: 400', async () => {
    const admin = setup([{ data: null }]);
    expect((await post({ ...base, leadId: UUID_LEAD })).status).toBe(400);
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('con consulta: guarda lead_id y escribe el evento visita', async () => {
    const admin = setup([{ data: { id: UUID_LEAD } }, { data: [] }, { data: { id: 'v1' } }, { error: null }]);
    const res = await post({ ...base, leadId: UUID_LEAD });
    expect(res.status).toBe(201);
    expect(insertOf(admin, 2).lead_id).toBe(UUID_LEAD);
    expect(admin.from).toHaveBeenNthCalledWith(4, 'lead_events');
    expect(insertOf(admin, 3)).toEqual([{ lead_id: UUID_LEAD, project_id: 'p1', user_id: 'u1', kind: 'visita', body: 'Visita agendada: mar 15/12 10:30' }]);
  });

  it('si el evento falla, igual 201', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: { id: UUID_LEAD } }, { data: [] }, { data: { id: 'v1' } }, { error: new Error('x') }]);
    expect((await post({ ...base, leadId: UUID_LEAD })).status).toBe(201);
    expect(spy).toHaveBeenCalled();
  });

  it('responsable que no es administrador/gestor de la empresa (editor u otra empresa): 400', async () => {
    const admin = setup([{ data: null }]);
    expect((await post({ ...base, assignedTo: UUID_USER })).status).toBe(400);
    const q = admin.from.mock.results[0].value;
    expect(admin.from).toHaveBeenCalledWith('company_members');
    expect(q.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(q.in).toHaveBeenCalledWith('role', ['administrador', 'gestor']);
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('responsable válido: se guarda assigned_to', async () => {
    const admin = setup([{ data: { user_id: UUID_USER } }, { data: [] }, { data: { id: 'v1' } }]);
    expect((await post({ ...base, assignedTo: UUID_USER })).status).toBe(201);
    expect(insertOf(admin, 2).assigned_to).toBe(UUID_USER);
  });

  it('nombre vacío: 400', async () => {
    setup([]);
    expect((await post({ ...base, name: '   ' })).status).toBe(400);
  });
});
