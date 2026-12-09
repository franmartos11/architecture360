import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/auth', () => ({ getRequestUser: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('server-only', () => ({}));

import { createClient } from '@/lib/supabase/server';
import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getMyCompany,
  requireCompanyAdmin,
  requirePlatformAdmin,
  mapQuotaError,
  emailsOfUsers,
} from '@/lib/company/server';

function row(role: string, status: string) {
  return { data: { role, company: { id: 'c1', name: 'Acme', status, max_projects: 5 } } };
}

function setup(user: { id: string; email?: string } | null, results: { data?: unknown }[] = []) {
  const supabase = mockSupabase({ user, results });
  vi.mocked(createClient).mockResolvedValue(supabase as never);
  vi.mocked(getRequestUser).mockResolvedValue(user as never);
  return supabase;
}

beforeEach(() => {
  vi.mocked(createClient).mockReset();
  vi.mocked(getRequestUser).mockReset();
  vi.mocked(createAdminClient).mockReset();
});

describe('getMyCompany', () => {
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
    expect(res?.company).toEqual({ id: 'c1', name: 'Acme', status: 'approved', maxProjects: 5, role: 'gestor' });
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
