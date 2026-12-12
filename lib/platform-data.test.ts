import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ emailsOfUsers: vi.fn(), getSupportSession: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from '@/lib/supabase/admin';
import { emailsOfUsers } from '@/lib/company/server';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { loadPlatformConflictos, loadPlatformEmpresas, loadPlatformPersonas, loadPlatformUsoIa, isMissingColumn } from './platform-data';

// Cuenta las idas en serie a la base: cada pedido (from, listUsers, emailsOfUsers)
// queda esperando hasta que el test suelta la tanda entera de pedidos abiertos.
// Cada tanda es una ida (~200 ms desde la máquina del usuario); las de una misma
// tanda van en paralelo.
function tripCounter() {
  let open: (() => void)[] = [];
  const hold = <T,>(value: () => T | PromiseLike<T>): Promise<T> => new Promise<T>((resolve) => open.push(() => resolve(value())));
  // Envuelve el query builder encadenable: el await final espera su tanda.
  const gate = (q: Record<string | symbol, unknown>): unknown =>
    new Proxy({}, {
      get(_t, prop) {
        if (prop === 'then') return (res: (v: unknown) => void, rej: (e: unknown) => void) => hold(() => q as unknown as PromiseLike<unknown>).then(res, rej);
        return (...args: unknown[]) => gate((q[prop] as (...a: unknown[]) => Record<string | symbol, unknown>)(...args));
      },
    });
  const admin = (results: MockResult[], users: unknown[] = []) => {
    const base = mockSupabase({ results });
    return {
      from: vi.fn((t: string) => gate(base.from(t) as never)),
      auth: { admin: { listUsers: vi.fn(() => hold(() => ({ data: { users }, error: null }))) } },
    };
  };
  const trips = async (run: Promise<unknown>): Promise<number> => {
    let settled = false;
    run.then(() => { settled = true; }, () => { settled = true; });
    for (let n = 0; n < 50; ) {
      await new Promise((r) => setTimeout(r, 0));
      if (open.length === 0) {
        if (settled) return n;
        continue;
      }
      const batch = open;
      open = [];
      n++;
      batch.forEach((release) => release());
    }
    throw new Error('demasiadas idas');
  };
  return { hold, admin, trips };
}

beforeEach(() => vi.mocked(createAdminClient).mockReset());

describe('platform-data', () => {
  it('uso de IA con un mes inválido: null, sin tocar la base', async () => {
    expect(await loadPlatformUsoIa('2026-13')).toBeNull();
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it('error de la base: tira (la ruta lo vuelve 500, la página el aviso)', async () => {
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ data: null, error: { message: 'boom' } }] }) as never);
    await expect(loadPlatformConflictos()).rejects.toBeTruthy();
  });

  it('isMissingColumn reconoce el 42703', () => {
    expect(isMissingColumn({ code: '42703' })).toBe(true);
    expect(isMissingColumn({ message: 'otra cosa' })).toBe(false);
  });

  it('posible repetida por ubicación: compara el pin (lat/lng), no la etiqueta de ciudad', async () => {
    vi.mocked(emailsOfUsers).mockReset().mockResolvedValue(new Map());
    const empresa = (id: string, name: string) => ({ id, name, status: 'trial', max_projects: 1, requested_by: null, request_note: null, approved_at: null, created_at: '2026-12-01', trial_ends_at: '2027-01-01', verified_phone: null });
    const admin = mockSupabase({
      results: [
        { data: [empresa('a', 'Alfa'), empresa('b', 'Beta'), empresa('c', 'Ceta')] },
        {
          data: [
            // a y b: mismo pin; c: misma ciudad pero a cuadras; d (de c): sin coordenadas.
            { id: 'p1', name: 'Uno', slug: 'uno', published: true, company_id: 'a', latitude: -34.96281, longitude: -54.94981 },
            { id: 'p2', name: 'Dos', slug: 'dos', published: true, company_id: 'b', latitude: '-34.96282', longitude: '-54.94982' },
            { id: 'p3', name: 'Tres', slug: 'tres', published: true, company_id: 'c', latitude: -34.9581, longitude: -54.9372 },
            { id: 'p4', name: 'Cuatro', slug: 'cuatro', published: true, company_id: 'c', latitude: null, longitude: null },
          ],
        },
        { data: [] }, { data: [] }, { data: [] }, // leads, sin contactar, visitas
        { data: [] }, { data: [] }, { data: [] }, // members, invitaciones, pedidos de cupo
        { data: [] }, // notas
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    const { companies } = await loadPlatformEmpresas();
    const by = new Map(companies.map((c) => [c.id, c.posibleRepetida]));
    expect(by.get('a')).toEqual([{ motivo: 'direccion', otraId: 'b', otraName: 'Beta' }]);
    expect(by.get('b')).toEqual([{ motivo: 'direccion', otraId: 'a', otraName: 'Alfa' }]);
    expect(by.get('c')).toEqual([]);
    expect(admin.from.mock.results[1].value.select).toHaveBeenCalledWith('id, name, slug, published, company_id, latitude, longitude');
  });

  describe('idas en serie a la base (Resumen de Plataforma)', () => {
    it('empresas: 2 (las empresas, y después todo lo demás junto)', async () => {
      const t = tripCounter();
      vi.mocked(emailsOfUsers).mockReset().mockImplementation(() => t.hold(() => new Map([['u1', 'ana@acme.com']])));
      const admin = t.admin([
        { data: [{ id: 'a', name: 'A', status: 'pending', max_projects: 2, requested_by: 'u1', request_note: null, approved_at: null, created_at: '2026-12-01' }] },
        { data: [] }, { data: [] }, { data: [] }, { data: [] }, // projects, leads, sin contactar, visitas
        { data: [] }, { data: [] }, { data: [] }, // members, invitaciones, pedidos de cupo
        { data: [{ id: 'u1', display_name: 'Ana' }] }, // profiles
        { data: [] }, // notas
      ]);
      vi.mocked(createAdminClient).mockReturnValue(admin as never);
      const run = loadPlatformEmpresas();
      expect(await t.trips(run)).toBe(2);
      const { companies } = await run;
      expect(companies[0].requestedBy).toEqual({ email: 'ana@acme.com', displayName: 'Ana' });
    });

    it('personas: 1 (cuentas, perfiles, miembros y empresas juntos)', async () => {
      const t = tripCounter();
      const admin = t.admin(
        [{ data: [{ id: 'u1', display_name: 'Ana' }] }, { data: [{ user_id: 'u1', role: 'gestor', company_id: 'c1' }] }, { data: [{ id: 'c1', name: 'Acme' }] }],
        [{ id: 'u1', email: 'ana@acme.com', created_at: '2026-12-01', last_sign_in_at: null }],
      );
      vi.mocked(createAdminClient).mockReturnValue(admin as never);
      const run = loadPlatformPersonas();
      expect(await t.trips(run)).toBe(1);
      expect((await run).people[0]).toMatchObject({ displayName: 'Ana', company: { id: 'c1', name: 'Acme', role: 'gestor' } });
    });

    it('conflictos: 2 (los conflictos, y después proyectos, empresas y mails juntos)', async () => {
      const t = tripCounter();
      vi.mocked(emailsOfUsers).mockReset().mockImplementation(() => t.hold(() => new Map([['u1', 'ana@acme.com']])));
      const admin = t.admin([
        { data: [{ user_id: 'u1', project_id: 'p1', company_id: 'c1', previous_role: 'editor', created_at: '2026-12-01' }] },
        { data: [{ id: 'p1', name: 'Torre' }] },
        { data: [{ id: 'c1', name: 'Acme' }] },
      ]);
      vi.mocked(createAdminClient).mockReturnValue(admin as never);
      const run = loadPlatformConflictos();
      expect(await t.trips(run)).toBe(2);
      expect((await run).conflicts[0]).toMatchObject({ email: 'ana@acme.com', projectName: 'Torre', companyName: 'Acme' });
    });
  });
});
