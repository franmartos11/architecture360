import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/company/server', () => ({ companyProjects: vi.fn() }));

import { createAdminClient } from '@/lib/supabase/admin';
import { companyProjects } from '@/lib/company/server';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { loadCargas, reasignarConsultas } from './cargas';

function setup(results: MockResult[]) {
  const admin = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}

beforeEach(() => {
  vi.mocked(companyProjects).mockReset().mockResolvedValue([{ id: 'p1', name: 'A', slug: 'a', published: true }, { id: 'p2', name: 'B', slug: 'b', published: true }]);
});

describe('loadCargas', () => {
  it('cuenta en la base (company_member_loads) con los proyectos de la empresa y la fecha de hoy', async () => {
    const admin = mockSupabase({ rpc: [{ data: [
      { assigned_to: 'u1', abiertas: 2, sin_responder: 1, vencidas: '3' }, { assigned_to: 'u2', abiertas: '0', sin_responder: 0, vencidas: 1 },
    ] }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await loadCargas('c1')).toEqual({ u1: { abiertas: 2, sinResponder: 1, vencidas: 3 }, u2: { abiertas: 0, sinResponder: 0, vencidas: 1 } });
    expect(admin.rpc).toHaveBeenCalledWith('company_member_loads', { p_project_ids: ['p1', 'p2'], p_today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('sin la función en la base: baja las filas; abiertas (ni descartadas ni cerradas), en Nuevo y con el paso vencido (cualquier etapa)', async () => {
    const admin = mockSupabase({ rpc: [{ error: { code: 'PGRST202' } }], results: [{ data: [
      { assigned_to: 'u1', status: 'nuevo', next_step_at: null },
      { assigned_to: 'u1', status: 'contactado', next_step_at: '2000-01-01' },
      { assigned_to: 'u2', status: 'cerrado', next_step_at: '2000-01-01' },
      { assigned_to: 'u2', status: 'negociacion', next_step_at: '2999-01-01' },
    ] }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await loadCargas('c1')).toEqual({ u1: { abiertas: 2, sinResponder: 1, vencidas: 1 }, u2: { abiertas: 1, sinResponder: 0, vencidas: 1 } });
    const q = admin.from.mock.results[0].value;
    expect(q.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    expect(q.is).toHaveBeenCalledWith('discarded_at', null);
    expect(q.or).toHaveBeenCalledWith(expect.stringMatching(/^status\.neq\.cerrado,next_step_at\.lt\.\d{4}-\d{2}-\d{2}$/));
  });

  it('si la función falla por otra cosa: al log y baja las filas', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const admin = mockSupabase({ rpc: [{ error: { code: '57014', message: 'timeout' } }], results: [{ data: [] }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await loadCargas('c1')).toEqual({});
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('sin proyectos: nada, sin consultar', async () => {
    vi.mocked(companyProjects).mockResolvedValue([]);
    const admin = setup([]);
    expect(await loadCargas('c1')).toEqual({});
    expect(admin.from).not.toHaveBeenCalled();
    expect(admin.rpc).not.toHaveBeenCalled();
  });
});

describe('reasignarConsultas', () => {
  it('pasa las abiertas de la empresa y anota el cambio en el historial de cada una', async () => {
    const admin = setup([{ data: [{ id: 'l1', project_id: 'p1' }, { id: 'l2', project_id: 'p2' }] }, { error: null }]);
    expect(await reasignarConsultas('c1', 'u2', 'u3', 'u1', 'Carla')).toBe(2);
    const [upd, ev] = admin.from.mock.results.map((r) => r.value);
    expect(upd.update).toHaveBeenCalledWith({ assigned_to: 'u3' });
    expect(upd.eq).toHaveBeenCalledWith('assigned_to', 'u2');
    expect(upd.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    expect(upd.neq).toHaveBeenCalledWith('status', 'cerrado');
    expect(ev.insert).toHaveBeenCalledWith([
      { lead_id: 'l1', project_id: 'p1', user_id: 'u1', kind: 'responsable', body: 'Responsable: Carla' },
      { lead_id: 'l2', project_id: 'p2', user_id: 'u1', kind: 'responsable', body: 'Responsable: Carla' },
    ]);
  });

  it('sin asignar, y sin historial si no había ninguna', async () => {
    const admin = setup([{ data: [] }]);
    expect(await reasignarConsultas('c1', 'u2', null, 'u1', 'sin asignar')).toBe(0);
    expect(admin.from.mock.results[0].value.update).toHaveBeenCalledWith({ assigned_to: null });
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('un error al pasarlas se tira', async () => {
    setup([{ error: { message: 'x' } }]);
    await expect(reasignarConsultas('c1', 'u2', null, 'u1', '')).rejects.toEqual({ message: 'x' });
  });
});
