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
  it('cuenta por responsable las abiertas (ni descartadas ni cerradas) y cuántas siguen en Nuevo', async () => {
    const admin = setup([{ data: [
      { assigned_to: 'u1', status: 'nuevo' }, { assigned_to: 'u1', status: 'contactado' }, { assigned_to: 'u2', status: 'negociacion' },
    ] }]);
    expect(await loadCargas('c1')).toEqual({ u1: { abiertas: 2, sinResponder: 1 }, u2: { abiertas: 1, sinResponder: 0 } });
    const q = admin.from.mock.results[0].value;
    expect(q.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    expect(q.is).toHaveBeenCalledWith('discarded_at', null);
    expect(q.neq).toHaveBeenCalledWith('status', 'cerrado');
  });

  it('sin proyectos: nada, sin consultar', async () => {
    vi.mocked(companyProjects).mockResolvedValue([]);
    const admin = setup([]);
    expect(await loadCargas('c1')).toEqual({});
    expect(admin.from).not.toHaveBeenCalled();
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
