import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({
  requireProjectAccess: vi.fn(),
  resolveProjectIdFromLead: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/analytics/project-unit', () => ({ unitCodeInProject: vi.fn() }));

import { requireProjectAccess, resolveProjectIdFromLead } from '@/lib/supabase/require-project-access';
import { createAdminClient } from '@/lib/supabase/admin';
import { unitCodeInProject } from '@/lib/analytics/project-unit';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { PATCH } from './route';

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}
const patch = (body: unknown) => PATCH(jsonRequest('http://localhost/api/admin/leads/lead-1', body, { method: 'PATCH' }), params('lead-1'));

const CURRENT = {
  id: 'lead-1', project_id: 'project-1', status: 'nuevo', assigned_to: null, next_step: null, next_step_at: null,
  name: 'Juan', email: 'j@x.com', phone: '1155', unit_id: null, unit_name: null, discarded_at: null,
};
const U1 = '11111111-1111-4111-8111-111111111111';
const UNIT = '22222222-2222-4222-8222-222222222222';

// Cola de la sesión: [lead actual, update]. Cola del admin: lo que pida cada caso.
function setup(session: MockResult[], adminResults: MockResult[] = [{ error: null }]) {
  const s = mockSupabase({ results: session });
  const a = mockSupabase({ results: adminResults });
  vi.mocked(requireProjectAccess).mockResolvedValue({ supabase: s, user: { id: 'user-1' }, role: 'gestor' } as never);
  vi.mocked(createAdminClient).mockReturnValue(a as never);
  return { s, a };
}
const insertedEvents = (a: ReturnType<typeof mockSupabase>, call = 0) => a.from.mock.results[call].value.insert.mock.calls[0][0];

describe('PATCH /api/admin/leads/[id]', () => {
  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockReset();
    vi.mocked(resolveProjectIdFromLead).mockReset().mockResolvedValue('project-1');
    vi.mocked(createAdminClient).mockReset();
    vi.mocked(unitCodeInProject).mockReset();
  });

  it('lead inexistente: 404, sin chequear acceso', async () => {
    vi.mocked(resolveProjectIdFromLead).mockResolvedValue(null);
    expect((await patch({ status: 'contactado' })).status).toBe(404);
    expect(requireProjectAccess).not.toHaveBeenCalled();
  });

  it('pide el rol mínimo gestor', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    await patch({ status: 'contactado' });
    expect(requireProjectAccess).toHaveBeenCalledWith('project-1', expect.objectContaining({ minRole: 'gestor' }));
  });

  it('sin acceso al proyecto: 401', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await patch({ status: 'contactado' })).status).toBe(401);
  });

  it('status fuera del enum: 400 antes de tocar la base', async () => {
    const { s } = setup([]);
    expect((await patch({ status: 'ganado' })).status).toBe(400);
    expect(s.from).not.toHaveBeenCalled();
  });

  it('un body que no es un objeto o no es JSON: 400', async () => {
    const { s } = setup([]);
    expect((await patch([1])).status).toBe(400);
    expect((await PATCH(new Request('http://localhost/x', { method: 'PATCH', body: '{roto' }), params('lead-1'))).status).toBe(400);
    expect(s.from).not.toHaveBeenCalled();
  });

  it('valida los campos nuevos: 400 sin tocar la base', async () => {
    const { s } = setup([]);
    for (const b of [{ assignedTo: 'no-uuid' }, { nextStepAt: '15/12/2026' }, { nextStep: 'x'.repeat(201) }, { email: 'mal' }, { name: '   ' }, { unitId: 'x' }, { discarded: 'si' }]) {
      expect((await patch(b)).status).toBe(400);
    }
    expect(s.from).not.toHaveBeenCalled();
  });

  it('cambio de etapa: 200 con la fila y un evento "etapa" del usuario', async () => {
    const { s, a } = setup([{ data: CURRENT }, { data: { ...CURRENT, status: 'contactado' } }]);
    const res = await patch({ status: 'contactado' });
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('contactado');
    expect(s.from.mock.results[1].value.update.mock.calls[0][0]).toEqual({ status: 'contactado' });
    expect(a.from).toHaveBeenCalledWith('lead_events');
    expect(s.from).not.toHaveBeenCalledWith('lead_events');
    expect(insertedEvents(a)).toEqual([{ lead_id: 'lead-1', project_id: 'project-1', user_id: 'user-1', kind: 'etapa', body: 'Etapa: Nuevo → Contactado' }]);
  });

  it('sin cambios reales: devuelve la fila, sin update ni eventos', async () => {
    const { s, a } = setup([{ data: CURRENT }]);
    const res = await patch({ status: 'nuevo', name: 'Juan' });
    expect(res.status).toBe(200);
    expect(s.from).toHaveBeenCalledTimes(1);
    expect(a.from).not.toHaveBeenCalled();
  });

  it('lead que ya no existe al leerlo: 404', async () => {
    setup([{ data: null }]);
    expect((await patch({ status: 'contactado' })).status).toBe(404);
  });

  it('responsable de la empresa: lo guarda y deja el evento con su nombre', async () => {
    const { s, a } = setup(
      [{ data: CURRENT }, { data: { ...CURRENT, assigned_to: U1 } }],
      [{ data: { company_id: 'c1' } }, { data: { user_id: U1 } }, { data: { display_name: 'Ana', handle: 'ana' } }, { error: null }],
    );
    expect((await patch({ assignedTo: U1 })).status).toBe(200);
    expect(a.from.mock.results[1].value.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(s.from.mock.results[1].value.update.mock.calls[0][0]).toEqual({ assigned_to: U1 });
    expect(insertedEvents(a, 3)).toEqual([expect.objectContaining({ kind: 'responsable', body: 'Responsable: Ana' })]);
  });

  it('responsable que es editor de la empresa: 400 (no ve las consultas), el filtro por rol va en la consulta', async () => {
    const { s, a } = setup([{ data: CURRENT }], [{ data: { company_id: 'c1' } }, { data: null }]);
    const res = await patch({ assignedTo: U1 });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/administrador o gestor/);
    expect(a.from.mock.results[1].value.in).toHaveBeenCalledWith('role', ['administrador', 'gestor']);
    expect(s.from).toHaveBeenCalledTimes(1);
  });

  it('assignedTo y unitId vacíos valen null', async () => {
    const { s, a } = setup([{ data: { ...CURRENT, assigned_to: U1, unit_id: UNIT } }, { data: CURRENT }], [{ error: null }]);
    expect((await patch({ assignedTo: '', unitId: '' })).status).toBe(200);
    expect(s.from.mock.results[1].value.update.mock.calls[0][0]).toEqual({ assigned_to: null, unit_id: null, unit_name: null });
    expect(unitCodeInProject).not.toHaveBeenCalled();
    expect(insertedEvents(a)).toHaveLength(2);
  });

  it('sanea nombre, teléfono y próximo paso', async () => {
    const { s } = setup([{ data: CURRENT }, { data: CURRENT }]);
    expect((await patch({ name: '<b>Pedro</b>\x00', phone: '<i>11</i>66', nextStep: '<script>x()</script>Llamar' })).status).toBe(200);
    expect(s.from.mock.results[1].value.update.mock.calls[0][0]).toEqual({ name: 'Pedro', phone: '1166', next_step: 'Llamar' });
  });

  it('responsable de otra empresa: 400 y no escribe nada', async () => {
    const { s, a } = setup([{ data: CURRENT }], [{ data: { company_id: 'c1' } }, { data: null }]);
    const res = await patch({ assignedTo: U1 });
    expect(res.status).toBe(400);
    expect(s.from).toHaveBeenCalledTimes(1); // solo la lectura
    expect(a.from).not.toHaveBeenCalledWith('lead_events');
  });

  it('proyecto sin empresa: no hay a quién asignar (400)', async () => {
    setup([{ data: CURRENT }], [{ data: { company_id: null } }]);
    expect((await patch({ assignedTo: U1 })).status).toBe(400);
  });

  it('quitar el responsable no consulta la empresa', async () => {
    const { a } = setup([{ data: { ...CURRENT, assigned_to: U1 } }, { data: CURRENT }], [{ error: null }]);
    expect((await patch({ assignedTo: null })).status).toBe(200);
    expect(a.from).toHaveBeenCalledTimes(1);
    expect(insertedEvents(a)).toEqual([expect.objectContaining({ kind: 'responsable', body: 'Responsable: sin asignar' })]);
  });

  it('unidad de otro proyecto: 400', async () => {
    const { s } = setup([{ data: CURRENT }]);
    vi.mocked(unitCodeInProject).mockResolvedValue(null);
    expect((await patch({ unitId: UNIT })).status).toBe(400);
    expect(unitCodeInProject).toHaveBeenCalledWith(UNIT, 'project-1');
    expect(s.from).toHaveBeenCalledTimes(1);
  });

  it('unidad del proyecto: guarda unit_id y unit_name, evento "unidad"', async () => {
    const { s, a } = setup([{ data: CURRENT }, { data: CURRENT }]);
    vi.mocked(unitCodeInProject).mockResolvedValue({ id: UNIT, code: '3B' });
    expect((await patch({ unitId: UNIT })).status).toBe(200);
    expect(s.from.mock.results[1].value.update.mock.calls[0][0]).toEqual({ unit_id: UNIT, unit_name: '3B' });
    expect(insertedEvents(a)).toEqual([expect.objectContaining({ kind: 'unidad', body: 'Unidad: 3B' })]);
  });

  it('próximo paso con fecha: un solo evento', async () => {
    const { s, a } = setup([{ data: CURRENT }, { data: CURRENT }]);
    expect((await patch({ nextStep: ' Llamar ', nextStepAt: '2026-12-15' })).status).toBe(200);
    expect(s.from.mock.results[1].value.update.mock.calls[0][0]).toEqual({ next_step: 'Llamar', next_step_at: '2026-12-15' });
    const events = insertedEvents(a);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'proximo_paso', body: 'Próximo paso: Llamar (15/12/2026)' });
  });

  it('descartar: discarded_at con la hora y evento "descartada"', async () => {
    const { s, a } = setup([{ data: CURRENT }, { data: CURRENT }]);
    expect((await patch({ discarded: true })).status).toBe(200);
    const upd = s.from.mock.results[1].value.update.mock.calls[0][0];
    expect(Object.keys(upd)).toEqual(['discarded_at']);
    expect(new Date(upd.discarded_at).getTime()).toBeGreaterThan(Date.now() - 5000);
    expect(insertedEvents(a)).toEqual([expect.objectContaining({ kind: 'descartada' })]);
  });

  it('recuperar: discarded_at null y evento "recuperada"', async () => {
    const { s, a } = setup([{ data: { ...CURRENT, discarded_at: '2026-12-01T00:00:00Z' } }, { data: CURRENT }]);
    expect((await patch({ discarded: false })).status).toBe(200);
    expect(s.from.mock.results[1].value.update.mock.calls[0][0]).toEqual({ discarded_at: null });
    expect(insertedEvents(a)).toEqual([expect.objectContaining({ kind: 'recuperada' })]);
  });

  it('contacto: actualiza los datos y deja un evento', async () => {
    const { s, a } = setup([{ data: CURRENT }, { data: CURRENT }]);
    expect((await patch({ name: 'Juan Pérez', email: '', phone: '1166', project_id: 'otro' })).status).toBe(200);
    expect(s.from.mock.results[1].value.update.mock.calls[0][0]).toEqual({ name: 'Juan Pérez', email: null, phone: '1166' });
    expect(insertedEvents(a)).toEqual([expect.objectContaining({ kind: 'contacto' })]);
  });

  it('error de la base al actualizar: 500 genérico, sin eventos', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { a } = setup([{ data: CURRENT }, { error: { message: 'update failed' } }]);
    const res = await patch({ status: 'contactado' });
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('No se pudo completar la operación. Probá de nuevo en un rato.');
    expect(a.from).not.toHaveBeenCalledWith('lead_events');
    spy.mockRestore();
  });

  it('el historial que falla no tira el cambio ya hecho', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: CURRENT }, { data: { ...CURRENT, status: 'contactado' } }], [{ error: { message: 'boom' } }]);
    expect((await patch({ status: 'contactado' })).status).toBe(200);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
