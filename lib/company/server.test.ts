import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/auth', () => ({ getSessionUser: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('server-only', () => ({}));
// Sin contexto de render, cache de React no memoiza: se marca el envoltorio para comprobar que está puesto.
const cacheCalls = vi.hoisted(() => [] as unknown[]);
vi.mock('react', async (orig) => {
  const actual = await orig<typeof import('react')>();
  return {
    ...actual,
    cache: (fn: (...a: never[]) => unknown) => {
      cacheCalls.push(fn);
      return Object.assign((...a: never[]) => fn(...a), { __cached: true });
    },
  };
});

import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getMyCompany,
  requireCompanyAdmin,
  requirePlatformAdmin,
  mapQuotaError,
  emailsOfUsers,
  getSupportSession,
  getWorkingCompany,
  requireSalesCompany,
  companyProjects,
  countUncontactedLeads,
} from '@/lib/company/server';

function row(role: string, status: string) {
  return { data: { role, company: { id: 'c1', name: 'Acme', status, max_projects: 5 } } };
}

function setup(user: { id: string; email?: string } | null, results: { data?: unknown }[] = []) {
  const supabase = mockSupabase({ user, results });
  vi.mocked(createClient).mockResolvedValue(supabase as never);
  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  return supabase;
}

beforeEach(() => {
  vi.mocked(createClient).mockReset();
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(createAdminClient).mockReset();
});

describe('getMyCompany', () => {
  it('lee trial_ends_at', async () => {
    setup({ id: 'u1' }, [{ data: { role: 'administrador', company: { id: 'c1', name: 'Acme', status: 'trial', max_projects: 1, trial_ends_at: '2027-01-01T00:00:00Z' } } }]);
    expect((await getMyCompany())?.company?.trialEndsAt).toBe('2027-01-01T00:00:00Z');
  });

  it('sin sesión: null', async () => {
    const supabase = setup(null);
    expect(await getMyCompany()).toBeNull();
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('sin fila en company_members: company null', async () => {
    setup({ id: 'u1' }, [{ data: null }]);
    const res = await getMyCompany();
    expect(res?.user.id).toBe('u1');
    expect(res?.company).toBeNull();
  });

  it('devuelve la empresa y el rol, en una sola consulta', async () => {
    const supabase = setup({ id: 'u1' }, [row('gestor', 'approved')]);
    const res = await getMyCompany();
    expect(res?.company).toEqual({ id: 'c1', name: 'Acme', status: 'approved', maxProjects: 5, role: 'gestor', trialEndsAt: null });
    expect(supabase.from).toHaveBeenCalledTimes(1);
    expect(supabase.from).toHaveBeenCalledWith('company_members');
  });

  it('acepta el embed como arreglo de un elemento', async () => {
    setup({ id: 'u1' }, [
      { data: { role: 'editor', company: [{ id: 'c1', name: 'Acme', status: 'pending', max_projects: 0 }] } },
    ]);
    expect((await getMyCompany())?.company?.status).toBe('pending');
  });
});

describe('requireCompanyAdmin', () => {
  it('administrador en empresa aprobada: devuelve user y company', async () => {
    setup({ id: 'u1' }, [row('administrador', 'approved')]);
    const res = await requireCompanyAdmin();
    expect(res?.company.id).toBe('c1');
  });

  it('editor en empresa aprobada: null', async () => {
    setup({ id: 'u1' }, [row('editor', 'approved')]);
    expect(await requireCompanyAdmin()).toBeNull();
  });

  it('administrador en empresa pending: null', async () => {
    setup({ id: 'u1' }, [row('administrador', 'pending')]);
    expect(await requireCompanyAdmin()).toBeNull();
  });

  it('sin sesión o sin empresa: null', async () => {
    setup(null);
    expect(await requireCompanyAdmin()).toBeNull();
    setup({ id: 'u1' }, [{ data: null }]);
    expect(await requireCompanyAdmin()).toBeNull();
  });
});

describe('requirePlatformAdmin', () => {
  it('mail en mayúsculas: devuelve el user', async () => {
    setup({ id: 'u1', email: 'FranMartos11@Gmail.com' });
    expect((await requirePlatformAdmin())?.id).toBe('u1');
  });

  it('otro mail o sin sesión: null', async () => {
    setup({ id: 'u2', email: 'otro@x.com' });
    expect(await requirePlatformAdmin()).toBeNull();
    setup(null);
    expect(await requirePlatformAdmin()).toBeNull();
  });
});

describe('mapQuotaError', () => {
  it('PRUEBA_VENCIDA: 403 con el texto exacto', async () => {
    const res = mapQuotaError({ message: 'PRUEBA_VENCIDA' });
    expect(res?.status).toBe(403);
    expect(await res?.json()).toEqual({ error: 'Tu prueba venció. Escribinos para seguir.' });
  });

  it('CUPO_AGOTADO: 403 con el texto exacto', async () => {
    const res = mapQuotaError({ message: 'CUPO_AGOTADO' });
    expect(res?.status).toBe(403);
    expect(await res?.json()).toEqual({ error: 'Llegaste al límite de proyectos de tu empresa. Escribinos para ampliarlo.' });
  });

  it('CUPO_AGOTADO con el cupo: el texto dice el número', async () => {
    const res = mapQuotaError({ message: 'CUPO_AGOTADO' }, 4);
    expect(res?.status).toBe(403);
    expect(await res?.json()).toEqual({ error: 'Llegaste al límite de 4 proyectos de tu empresa. Escribinos para ampliarlo.' });
  });

  it('EMPRESA_NO_APROBADA: 403, también dentro de un mensaje más largo', async () => {
    const res = mapQuotaError({ message: 'P0001: EMPRESA_NO_APROBADA (contexto)' });
    expect(res?.status).toBe(403);
    expect(await res?.json()).toEqual({ error: 'Tu empresa todavía no está aprobada.' });
  });

  it('otro error, sin mensaje o null: null', () => {
    expect(mapQuotaError({ message: 'otro' })).toBeNull();
    expect(mapQuotaError({})).toBeNull();
    expect(mapQuotaError(null)).toBeNull();
  });
});

describe('emailsOfUsers', () => {
  it('sin usuarios: Map vacío sin llamar a la API', async () => {
    const res = await emailsOfUsers([]);
    expect(res.size).toBe(0);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it('mapea id a mail y omite los que fallan', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const getUserById = vi.fn(async (id: string) =>
      id === 'u1'
        ? { data: { user: { id, email: 'a@x.com' } }, error: null }
        : { data: { user: null }, error: { message: 'not found' } }
    );
    vi.mocked(createAdminClient).mockReturnValue({ auth: { admin: { getUserById } } } as never);
    const res = await emailsOfUsers(['u1', 'u2']);
    expect([...res.entries()]).toEqual([['u1', 'a@x.com']]);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('modo soporte', () => {
  const ADMIN = { id: 'fran', email: 'franmartos11@gmail.com' };
  const session = { id: 's1', company_id: 'c9', expires_at: '2026-12-10T15:00:00Z', company: { name: 'Otra', status: 'blocked', max_projects: 4 } };

  it('getSupportSession: cualquiera que no sea admin global no consulta nada', async () => {
    const admin = mockSupabase();
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await getSupportSession({ id: 'u1', email: 'ana@acme.com' })).toBeNull();
    expect(await getSupportSession(null)).toBeNull();
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('getSupportSession: sesión abierta del admin global', async () => {
    const admin = mockSupabase({ results: [{ data: session }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await getSupportSession(ADMIN)).toEqual({
      id: 's1', companyId: 'c9', companyName: 'Otra', companyStatus: 'blocked', maxProjects: 4, trialEndsAt: null, expiresAt: '2026-12-10T15:00:00Z',
    });
    const q = admin.from.mock.results[0].value;
    expect(admin.from).toHaveBeenCalledWith('platform_support_sessions');
    expect(q.eq).toHaveBeenCalledWith('user_id', 'fran');
    expect(q.is).toHaveBeenCalledWith('ended_at', null);
    expect(q.gt).toHaveBeenCalledWith('expires_at', expect.any(String));
  });

  it('getSupportSession: si la tabla no existe todavía, no hay sesión', async () => {
    const admin = mockSupabase({ results: [{ data: null, error: { code: '42P01', message: 'relation does not exist' } }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await getSupportSession(ADMIN)).toBeNull();
  });

  it('getWorkingCompany: sin soporte devuelve la empresa propia', async () => {
    setup({ id: 'u1', email: 'ana@acme.com' }, [row('editor', 'approved')]);
    const working = await getWorkingCompany();
    expect(working?.support).toBeNull();
    expect(working?.company).toMatchObject({ id: 'c1', role: 'editor' });
  });

  it('getWorkingCompany: con soporte devuelve la empresa de la sesión como administrador', async () => {
    setup(ADMIN, [row('administrador', 'approved')]);
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ data: session }] }) as never);
    const working = await getWorkingCompany();
    expect(working?.company).toEqual({ id: 'c9', name: 'Otra', status: 'blocked', maxProjects: 4, role: 'administrador', trialEndsAt: null });
    expect(working?.support?.id).toBe('s1');
  });

  it('getWorkingCompany: la empresa propia y la sesión de soporte se piden en paralelo', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const own = mockSupabase({ user: ADMIN, results: [row('administrador', 'approved')] });
    vi.mocked(getSessionUser).mockResolvedValue(ADMIN as never);
    // La empresa propia queda colgada hasta soltarla.
    vi.mocked(createClient).mockImplementation(async () => { await gate; return own as never; });
    const admin = mockSupabase({ results: [{ data: session }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    const pending = getWorkingCompany();
    await new Promise((r) => setTimeout(r, 0));
    expect(admin.from).toHaveBeenCalledWith('platform_support_sessions'); // sin esperar a la empresa propia
    release();
    const working = await pending;
    expect(working?.support?.id).toBe('s1');
    expect(working?.company).toMatchObject({ id: 'c9', role: 'administrador' });
  });

  it('getWorkingCompany: sin sesión, null sin consultar el soporte', async () => {
    setup(null);
    const admin = mockSupabase();
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await getWorkingCompany()).toBeNull();
    expect(admin.from).not.toHaveBeenCalled();
  });
});

describe('requireSalesCompany', () => {
  const ADMIN = { id: 'fran', email: 'franmartos11@gmail.com' };
  const supportRow = { id: 's1', company_id: 'c9', expires_at: '2026-12-10T15:00:00Z', company: { name: 'Otra', status: 'blocked', max_projects: 4 } };

  it('sin sesión: 401', async () => {
    setup(null);
    const res = await requireSalesCompany();
    expect('response' in res && res.response.status).toBe(401);
    expect('response' in res && (await res.response.json())).toEqual({ error: 'No autorizado' });
  });

  it('editor: 403', async () => {
    setup({ id: 'u1', email: 'ana@acme.com' }, [row('editor', 'approved')]);
    const res = await requireSalesCompany();
    expect('response' in res && res.response.status).toBe(403);
    expect('response' in res && (await res.response.json())).toEqual({ error: 'Esto es para administradores y gestores de la empresa.' });
  });

  it('sin empresa: 403', async () => {
    setup({ id: 'u1', email: 'ana@acme.com' }, [{ data: null }]);
    const res = await requireSalesCompany();
    expect('response' in res && res.response.status).toBe(403);
  });

  it('administrador de una empresa bloqueada, sin soporte: 403', async () => {
    setup({ id: 'u1', email: 'ana@acme.com' }, [row('administrador', 'blocked')]);
    const res = await requireSalesCompany();
    expect('response' in res && res.response.status).toBe(403);
  });

  it('gestor de una empresa aprobada: working', async () => {
    setup({ id: 'u1', email: 'ana@acme.com' }, [row('gestor', 'approved')]);
    const res = await requireSalesCompany();
    expect('working' in res && res.working.company.role).toBe('gestor');
    expect('working' in res && res.working.support).toBeNull();
  });

  it('gestor de una empresa en prueba: working', async () => {
    setup({ id: 'u1', email: 'ana@acme.com' }, [row('gestor', 'trial')]);
    const res = await requireSalesCompany();
    expect('working' in res && res.working.company.role).toBe('gestor');
  });

  it('soporte en una empresa bloqueada: working', async () => {
    setup(ADMIN, [row('administrador', 'approved')]);
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ data: supportRow }] }) as never);
    const res = await requireSalesCompany();
    expect('working' in res && res.working.company.id).toBe('c9');
    expect('working' in res && res.working.support?.id).toBe('s1');
  });
});

describe('companyProjects', () => {
  it('lee los proyectos de la empresa con service role, ordenados por nombre', async () => {
    const admin = mockSupabase({ results: [{ data: [{ id: 'p1', name: 'Torre', slug: 'torre', published: false }, { id: 'p2', name: 'Zeta', slug: 'zeta', published: null }] }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await companyProjects('c1')).toEqual([
      { id: 'p1', name: 'Torre', slug: 'torre', published: false },
      { id: 'p2', name: 'Zeta', slug: 'zeta', published: true },
    ]);
    const q = admin.from.mock.results[0].value;
    expect(admin.from).toHaveBeenCalledWith('projects');
    expect(q.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(q.order).toHaveBeenCalledWith('name', { ascending: true });
  });

  it('tira el error de la base', async () => {
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ data: null, error: new Error('boom') }] }) as never);
    await expect(companyProjects('c1')).rejects.toThrow('boom');
  });
});

describe('countUncontactedLeads', () => {
  it('sin proyectos: 0 y no consulta leads', async () => {
    const admin = mockSupabase({ results: [{ data: [] }] });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await countUncontactedLeads('c1')).toBe(0);
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('con proyectos: cuenta las consultas nuevas de esos proyectos', async () => {
    const admin = mockSupabase({
      results: [{ data: [{ id: 'p1', name: 'A', slug: 'a', published: true }, { id: 'p2', name: 'B', slug: 'b', published: true }] }, { count: 7 }],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await countUncontactedLeads('c1')).toBe(7);
    const q = admin.from.mock.results[1].value;
    expect(admin.from).toHaveBeenNthCalledWith(2, 'leads');
    expect(q.select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
    expect(q.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    expect(q.eq).toHaveBeenCalledWith('status', 'nuevo');
    expect(q.is).toHaveBeenCalledWith('discarded_at', null); // las descartadas no cuentan
  });

  it('error de la base: 0', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const admin = mockSupabase({
      results: [{ data: [{ id: 'p1', name: 'A', slug: 'a', published: true }] }, { count: null, error: new Error('boom') }],
    });
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    expect(await countUncontactedLeads('c1')).toBe(0);
    spy.mockRestore();
  });

  it('error al leer los proyectos: 0', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(createAdminClient).mockReturnValue(mockSupabase({ results: [{ data: null, error: new Error('boom') }] }) as never);
    expect(await countUncontactedLeads('c1')).toBe(0);
    spy.mockRestore();
  });
});

describe('memoización por request', () => {
  it('envuelve con cache las cuatro lecturas', () => {
    expect(cacheCalls.length).toBe(4);
    for (const f of [getMyCompany, getWorkingCompany, companyProjects]) {
      expect((f as unknown as { __cached?: boolean }).__cached).toBe(true);
    }
  });

  it('getSupportSession delega en una función cacheada con (id, email) como clave', () => {
    // El interior cacheado recibe strings, no el objeto usuario (que cambia de identidad).
    expect(cacheCalls.some((f) => (f as (...a: unknown[]) => unknown).length === 2)).toBe(true);
  });
});
