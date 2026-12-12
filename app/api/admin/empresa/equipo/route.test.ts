import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requireSalesCompany } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const getUserById = vi.fn();
// Sin company_member_accounts en la base (rpc PGRST202): cae a una lectura de Auth por miembro.
function setup(results: MockResult[]) {
  const admin = mockSupabase({ results, rpc: [{ data: null, error: { code: 'PGRST202', message: 'no existe' } }] });
  (admin.auth as Record<string, unknown>).admin = { getUserById };
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}
const working = (companyId: string, support: unknown = null) => ({ working: { user: { id: 'u1' }, company: { id: companyId, role: 'administrador' }, support } });

describe('GET /api/admin/empresa/equipo', () => {
  beforeEach(() => {
    vi.mocked(requireSalesCompany).mockReset().mockResolvedValue(working('c1') as never);
    vi.mocked(createAdminClient).mockReset();
    getUserById.mockReset();
  });

  it('sin acceso: devuelve la respuesta de requireSalesCompany sin tocar la base', async () => {
    const admin = setup([]);
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({ error: 'x' }, { status: 401 }) } as never);
    expect((await GET()).status).toBe(401);
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({ error: 'x' }, { status: 403 }) } as never);
    expect((await GET()).status).toBe(403);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('solo administradores y gestores, con el nombre del perfil y sin leer Auth', async () => {
    const admin = setup([
      { data: [{ user_id: 'u1', role: 'administrador' }, { user_id: 'u2', role: 'gestor' }, { user_id: 'u3', role: 'editor' }] },
      { data: [{ id: 'u1', display_name: 'Ana', handle: 'ana' }, { id: 'u2', display_name: null, handle: 'beto' }] },
    ]);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toEqual([
      { userId: 'u1', name: 'Ana', role: 'administrador' },
      { userId: 'u2', name: 'beto', role: 'gestor' },
    ]);
    const members = admin.from.mock.results[0].value;
    expect(admin.from.mock.calls[0][0]).toBe('company_members');
    expect(members.eq).toHaveBeenCalledWith('company_id', 'c1');
    expect(members.in).toHaveBeenCalledWith('role', ['administrador', 'gestor']);
    expect(admin.from.mock.results[1].value.in).toHaveBeenCalledWith('id', ['u1', 'u2']);
    expect(getUserById).not.toHaveBeenCalled();
  });

  it('sin nombre en el perfil: lo de antes de la @ del mail, buscando en Auth solo a esos', async () => {
    setup([
      { data: [{ user_id: 'u1', role: 'administrador' }, { user_id: 'u4', role: 'gestor' }, { user_id: 'u5', role: 'gestor' }] },
      { data: [{ id: 'u1', display_name: 'Ana', handle: 'ana' }, { id: 'u5', display_name: '', handle: null }] },
    ]);
    getUserById.mockImplementation(async (id: string) => ({ data: { user: { id, email: `${id}.ventas@acme.com` } }, error: null }));
    const body = await (await GET()).json();
    expect(body.members).toEqual([
      { userId: 'u1', name: 'Ana', role: 'administrador' },
      { userId: 'u4', name: 'u4.ventas', role: 'gestor' },
      { userId: 'u5', name: 'u5.ventas', role: 'gestor' },
    ]);
    expect(getUserById.mock.calls.map((c) => c[0])).toEqual(['u4', 'u5']);
  });

  it('si la lectura de Auth falla (error o rechazo), queda "Sin nombre" y el resto sigue', async () => {
    setup([
      { data: [{ user_id: 'u4', role: 'gestor' }, { user_id: 'u5', role: 'gestor' }, { user_id: 'u6', role: 'gestor' }] },
      { data: [] },
    ]);
    getUserById.mockImplementation(async (id: string) => {
      if (id === 'u4') throw new Error('red');
      if (id === 'u5') return { data: { user: null }, error: { message: 'boom' } };
      return { data: { user: { id, email: 'caro@acme.com' } }, error: null };
    });
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.members).toEqual([
      { userId: 'u6', name: 'caro', role: 'gestor' },
      { userId: 'u4', name: 'Sin nombre', role: 'gestor' },
      { userId: 'u5', name: 'Sin nombre', role: 'gestor' },
    ]);
  });

  it('modo soporte: el equipo de la empresa atendida', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue(working('c-atendida', { id: 's1' }) as never);
    const admin = setup([{ data: [] }]);
    const body = await (await GET()).json();
    expect(body.members).toEqual([]);
    expect(admin.from.mock.results[0].value.eq).toHaveBeenCalledWith('company_id', 'c-atendida');
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('error de la base: 500', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ data: null, error: { message: 'boom' } }]);
    expect((await GET()).status).toBe(500);
    spy.mockRestore();
  });
});
