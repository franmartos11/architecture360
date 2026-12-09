import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requirePlatformAdmin: vi.fn(), emailsOfUsers: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requirePlatformAdmin, emailsOfUsers } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { GET, POST } from './route';

const row = (id: string, status: string, createdAt: string, requestedBy: string | null = null) => ({
  id, name: `Empresa ${id}`, status, max_projects: 3, requested_by: requestedBy, request_note: 'nota',
  approved_at: null, created_at: createdAt,
});

describe('GET /api/admin/plataforma/empresas', () => {
  beforeEach(() => {
    vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'admin' } as never);
    vi.mocked(emailsOfUsers).mockReset().mockResolvedValue(new Map([['u1', 'ana@acme.com']]));
  });

  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = mockSupabase();
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);
    expect((await GET()).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('pendientes primero, después por fecha desc, con conteos y solicitante', async () => {
    const supabase = mockSupabase({
      results: [
        { data: [row('a', 'approved', '2026-12-05'), row('b', 'pending', '2026-12-01', 'u1'), row('c', 'blocked', '2026-12-08'), row('d', 'pending', '2026-12-03')] },
        { data: [{ company_id: 'a' }, { company_id: 'a' }, { company_id: 'c' }, { company_id: null }] }, // projects
        { data: [{ company_id: 'a' }, { company_id: 'b' }, { company_id: 'a' }] }, // company_members
        { data: [{ id: 'i1', company_id: 'b', email: 'leo@acme.com', role: 'editor', created_at: '2026-12-02' }] }, // company_invitations
        { data: [{ id: 'u1', display_name: 'Ana' }] }, // profiles
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(200);
    const { companies } = await res.json();
    expect(companies.map((c: { id: string }) => c.id)).toEqual(['d', 'b', 'c', 'a']);
    const a = companies.find((c: { id: string }) => c.id === 'a');
    expect(a).toMatchObject({ projectCount: 2, memberCount: 2, maxProjects: 3, requestedBy: null });
    const b = companies.find((c: { id: string }) => c.id === 'b');
    expect(b.requestedBy).toEqual({ email: 'ana@acme.com', displayName: 'Ana' });
    expect(b.requestNote).toBe('nota');
    expect(b.invitations).toEqual([{ id: 'i1', email: 'leo@acme.com', role: 'editor', createdAt: '2026-12-02' }]);
    expect(a.invitations).toEqual([]);
    // Una consulta por tabla, no una por empresa.
    expect(supabase.from).toHaveBeenCalledTimes(5);
  });
});

describe('POST /api/admin/plataforma/empresas', () => {
  const post = (body: unknown) =>
    POST(new Request('http://localhost/api/admin/plataforma/empresas', { method: 'POST', body: JSON.stringify(body) }));

  beforeEach(() => {
    vi.mocked(requirePlatformAdmin).mockReset().mockResolvedValue({ id: 'admin' } as never);
  });

  it('sin admin global: 404 sin tocar la base', async () => {
    vi.mocked(requirePlatformAdmin).mockResolvedValue(null);
    const supabase = mockSupabase();
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);
    expect((await post({ name: 'Acme', maxProjects: 3 })).status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('sin nombre o con cupo inválido: 400', async () => {
    const supabase = mockSupabase();
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);
    expect((await post({ name: '  ', maxProjects: 3 })).status).toBe(400);
    expect((await post({ name: 'Acme', maxProjects: -1 })).status).toBe(400);
    expect((await post({ name: 'Acme', maxProjects: 1.5 })).status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('crea la empresa aprobada, con cupo y quién la aprobó', async () => {
    const supabase = mockSupabase({ results: [{ data: { id: 'nueva' } }] });
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);
    const res = await post({ name: ' Acme ', maxProjects: 4 });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 'nueva' });
    expect(supabase.from).toHaveBeenCalledWith('companies');
    const inserted = supabase.from.mock.results[0].value.insert.mock.calls[0][0];
    expect(inserted).toMatchObject({ name: 'Acme', status: 'approved', max_projects: 4, approved_by: 'admin' });
    expect(typeof inserted.approved_at).toBe('string');
  });
});
