import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/auth', () => ({ getRequestUser: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { getRequestUser } from '@/lib/supabase/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, jsonRequest, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const ID = '2f0c6f0e-6f8e-4a53-9a43-0d6c3f0f0a11';
const call = () =>
  POST(jsonRequest(`http://localhost/api/admin/acceso/invitaciones/${ID}/aceptar`, {}), { params: Promise.resolve({ id: ID }) });

const invitacion = { id: ID, company_id: 'c1', role: 'gestor', email: 'juan@gmail.com' };

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

describe('POST /api/admin/acceso/invitaciones/[id]/aceptar', () => {
  beforeEach(() => {
    vi.mocked(getRequestUser)
      .mockReset()
      .mockResolvedValue({ id: 'u1', email: 'Juan@Gmail.com', email_confirmed_at: '2026-12-01T00:00:00Z' } as never);
  });

  it('mail sin confirmar: 403 sin tocar la base', async () => {
    vi.mocked(getRequestUser).mockResolvedValue({ id: 'u1', email: 'juan@gmail.com', email_confirmed_at: null } as never);
    const supabase = setup([]);
    const res = await call();
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Confirmá tu mail antes de aceptar la invitación.');
    expect(supabase.from).not.toHaveBeenCalled();

    vi.mocked(getRequestUser).mockResolvedValue({ id: 'u1', email: 'juan@gmail.com' } as never);
    expect((await call()).status).toBe(403);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(getRequestUser).mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it('mail con mayúsculas en la sesión: acepta, inserta miembro y marca accepted', async () => {
    const supabase = setup([{ data: invitacion }, { data: null }, { error: null }, { error: null }]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(supabase.from.mock.results[2].value.insert.mock.calls[0][0]).toEqual({ company_id: 'c1', user_id: 'u1', role: 'gestor' });
    expect(supabase.from.mock.results[3].value.update.mock.calls[0][0]).toEqual({ status: 'accepted' });
  });

  it('invitación de otro mail: 404', async () => {
    const supabase = setup([{ data: { ...invitacion, email: 'otra@gmail.com' } }]);
    expect((await call()).status).toBe(404);
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it('invitación inexistente o no pendiente: 404', async () => {
    setup([{ data: null }]);
    expect((await call()).status).toBe(404);
  });

  it('ya en otra empresa: 409 sin tocar company_members', async () => {
    const supabase = setup([{ data: invitacion }, { data: { id: 'm1' } }]);
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(
      'Ya pertenecés a otra empresa. Para sumarte a esta, primero tienen que sacarte de la actual.'
    );
    expect(supabase.from).toHaveBeenCalledTimes(2);
    expect(supabase.from.mock.results[1].value.select).toHaveBeenCalledWith('user_id');
    // La única llamada a company_members fue la lectura: no hubo insert.
    expect(supabase.from.mock.calls.map(([t]) => t)).toEqual(['company_invitations', 'company_members']);
    expect(supabase.from.mock.results[1].value.insert).not.toHaveBeenCalled();
  });

  it('carrera (unique de user_id): 409 y la invitación sigue pendiente', async () => {
    const supabase = setup([{ data: invitacion }, { data: null }, { error: { code: '23505' } }]);
    expect((await call()).status).toBe(409);
    expect(supabase.from).toHaveBeenCalledTimes(3);
  });
});
