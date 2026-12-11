import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn(), companyProjects: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/analytics/project-unit', () => ({ unitCodeInProject: vi.fn() }));

import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { unitCodeInProject } from '@/lib/analytics/project-unit';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const UNIT = '22222222-2222-4222-8222-222222222222';
const post = (body: unknown) => POST(jsonRequest('http://localhost/api/admin/empresa/consultas/nueva', body));

function setup(results: MockResult[]) {
  const admin = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}
const inserted = (a: ReturnType<typeof mockSupabase>, call: number) => a.from.mock.results[call].value.insert.mock.calls[0][0];

describe('POST /api/admin/empresa/consultas/nueva', () => {
  beforeEach(() => {
    vi.mocked(requireSalesCompany).mockReset().mockResolvedValue({ working: { user: { id: 'user-1' }, company: { id: 'c1' }, support: null } } as never);
    vi.mocked(companyProjects).mockReset().mockResolvedValue([{ id: 'p1', name: 'Torre I', slug: 't', published: true }]);
    vi.mocked(createAdminClient).mockReset();
    vi.mocked(unitCodeInProject).mockReset();
  });

  it('sin acceso (editor de la empresa, sin sesión): la respuesta de requireSalesCompany', async () => {
    const admin = setup([]);
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({ error: 'x' }, { status: 403 }) } as never);
    expect((await post({ projectId: 'p1', name: 'Ana' })).status).toBe(403);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('body inválido: 400', async () => {
    const admin = setup([]);
    expect((await post([1])).status).toBe(400);
    expect((await POST(new Request('http://localhost/x', { method: 'POST', body: '{roto' }))).status).toBe(400);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('nombre obligatorio (vacío o solo espacios), email con formato, nota de hasta 2000: 400', async () => {
    const admin = setup([]);
    for (const b of [
      { projectId: 'p1' }, { projectId: 'p1', name: '   ' }, { projectId: 'p1', name: 'Ana', email: 'mal' },
      { projectId: 'p1', name: 'Ana', note: 'a'.repeat(2001) }, { name: 'Ana' }, { projectId: 'p1', name: 'Ana', unitId: 'x' },
    ]) expect((await post(b)).status).toBe(400);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('proyecto que no es de la empresa: 404', async () => {
    const admin = setup([]);
    expect((await post({ projectId: 'ajeno', name: 'Ana' })).status).toBe(404);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('unidad de otro proyecto: 400', async () => {
    const admin = setup([]);
    vi.mocked(unitCodeInProject).mockResolvedValue(null);
    expect((await post({ projectId: 'p1', name: 'Ana', unitId: UNIT })).status).toBe(400);
    expect(unitCodeInProject).toHaveBeenCalledWith(UNIT, 'p1');
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('mínimo (solo nombre): 201 con el id, source manual, etapa nuevo, sin evento', async () => {
    const admin = setup([{ data: { id: 'l1' } }]);
    const res = await post({ projectId: 'p1', name: '  Ana  ' });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 'l1' });
    expect(inserted(admin, 0)).toEqual({ project_id: 'p1', name: 'Ana', email: null, phone: null, unit_id: null, unit_name: null, source: 'manual', status: 'nuevo' });
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('completo: guarda la unidad y escribe el evento de la nota con el usuario', async () => {
    const admin = setup([{ data: { id: 'l1' } }, { error: null }]);
    vi.mocked(unitCodeInProject).mockResolvedValue({ id: UNIT, code: '3B' });
    const res = await post({ projectId: 'p1', name: 'Ana', email: 'a@x.com', phone: '1155', unitId: UNIT, note: '  Vino al showroom  ' });
    expect(res.status).toBe(201);
    expect(inserted(admin, 0)).toMatchObject({ email: 'a@x.com', phone: '1155', unit_id: UNIT, unit_name: '3B' });
    expect(admin.from.mock.calls[1][0]).toBe('lead_events');
    expect(inserted(admin, 1)).toEqual([{ lead_id: 'l1', project_id: 'p1', user_id: 'user-1', kind: 'nota', body: 'Vino al showroom' }]);
  });

  it('sanea nombre, teléfono y nota (markup y control); unitId vacío vale sin unidad', async () => {
    const admin = setup([{ data: { id: 'l1' } }, { error: null }]);
    const res = await post({ projectId: 'p1', name: '<b>Ana</b>\x00 Gómez', phone: '<i>11</i>55', unitId: '', note: '<script>x()</script>Vino\x07 hoy' });
    expect(res.status).toBe(201);
    expect(inserted(admin, 0)).toMatchObject({ name: 'Ana Gómez', phone: '1155', unit_id: null });
    expect(unitCodeInProject).not.toHaveBeenCalled();
    expect(inserted(admin, 1)[0].body).toBe('Vino hoy');
    expect((await post({ projectId: 'p1', name: '<b></b>' })).status).toBe(400);
  });

  it('nota en blanco: se ignora', async () => {
    const admin = setup([{ data: { id: 'l1' } }]);
    expect((await post({ projectId: 'p1', name: 'Ana', note: '   ' })).status).toBe(201);
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('error al crear: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ error: { message: 'boom' } }]);
    expect((await post({ projectId: 'p1', name: 'Ana' })).status).toBe(500);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('si la nota no se pudo guardar: 201 igual y queda en el log', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: { id: 'l1' } }, { error: { message: 'boom' } }]);
    expect((await post({ projectId: 'p1', name: 'Ana', note: 'hola' })).status).toBe(201);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
