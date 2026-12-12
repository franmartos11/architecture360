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

  const proj = (id: string, companyId: string, published = true) => ({ id, name: `P${id}`, slug: `p${id}`, published, company_id: companyId });

  it('pendientes primero, después por fecha desc, con conteos, proyectos y solicitante', async () => {
    const supabase = mockSupabase({
      results: [
        { data: [row('a', 'approved', '2026-12-05'), row('b', 'pending', '2026-12-01', 'u1'), row('c', 'blocked', '2026-12-08'), row('d', 'pending', '2026-12-03')] },
        { data: [proj('1', 'a'), proj('2', 'a', false), proj('3', 'c')] }, // projects
        { data: [{ project_id: '1' }, { project_id: '1' }, { project_id: '3' }] }, // leads de 30 días
        { data: [{ project_id: '2' }] }, // leads sin contactar
        { data: [{ project_id: '1' }] }, // wa_visitas próximas
        { data: [{ company_id: 'a' }, { company_id: 'b' }, { company_id: 'a' }] }, // company_members
        { data: [{ id: 'i1', company_id: 'b', email: 'leo@acme.com', role: 'editor', created_at: '2026-12-02' }] }, // company_invitations
        { data: [{ id: 'q1', company_id: 'a', requested_max: 6, tipo: 'pasar_a_cliente', note: 'crecemos', created_at: '2026-12-09' }] }, // company_quota_requests pendientes
        { data: [{ id: 'u1', display_name: 'Ana' }] }, // profiles
        { data: [{ company_id: 'a', contact_name: 'Luz', contact_email: 'luz@acme.com', contact_phone: null, notes: 'VIP', updated_at: '2026-12-09T10:00:00Z' }] }, // company_admin_notes
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);

    const res = await GET();
    expect(res.status).toBe(200);
    const { companies, summary } = await res.json();
    expect(companies.map((c: { id: string }) => c.id)).toEqual(['d', 'b', 'c', 'a']);
    const a = companies.find((c: { id: string }) => c.id === 'a');
    expect(a).toMatchObject({ projectCount: 2, memberCount: 2, maxProjects: 3, requestedBy: null });
    expect(a.projects).toEqual([
      { id: '1', name: 'P1', slug: 'p1', published: true, leads: 2, uncontacted: 0, upcomingVisits: 1 },
      { id: '2', name: 'P2', slug: 'p2', published: false, leads: 0, uncontacted: 1, upcomingVisits: 0 },
    ]);
    const b = companies.find((c: { id: string }) => c.id === 'b');
    expect(b.requestedBy).toEqual({ email: 'ana@acme.com', displayName: 'Ana' });
    expect(b.requestNote).toBe('nota');
    expect(b.projects).toEqual([]);
    expect(b.invitations).toEqual([{ id: 'i1', email: 'leo@acme.com', role: 'editor', createdAt: '2026-12-02' }]);
    expect(a.invitations).toEqual([]);
    expect(a.quotaRequest).toEqual({ id: 'q1', requestedMax: 6, tipo: 'pasar_a_cliente', note: 'crecemos', createdAt: '2026-12-09' });
    expect(b.quotaRequest).toBeNull();
    expect(a.adminNotes).toEqual({ contactName: 'Luz', contactEmail: 'luz@acme.com', contactPhone: '', notes: 'VIP', updatedAt: '2026-12-09T10:00:00Z' });
    expect(b.adminNotes).toBeNull();
    expect(supabase.from).toHaveBeenCalledWith('company_admin_notes');
    expect(supabase.from).toHaveBeenCalledWith('company_quota_requests');
    expect(supabase.from.mock.results[7].value.eq).toHaveBeenCalledWith('status', 'pending');

    expect(summary).toEqual({
      days: 30,
      totals: { companies: { approved: 1, pending: 2, blocked: 1 }, projects: 3, published: 2, leads: 3, uncontacted: 1, upcomingVisits: 1, pruebasActivas: 0, vencenEstaSemana: 0 },
      atLimit: [],
      quiet: [],
      quotaRequests: [{ companyId: 'a', companyName: 'Empresa a', requestedMax: 6 }],
    });
    // Una consulta por tabla, no una por empresa.
    expect(supabase.from).toHaveBeenCalledTimes(10);
  });

  it('pruebas: trae vencimiento y teléfono verificado, y marca las posibles repetidas (solo en las pruebas)', async () => {
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const trial = (id: string, name: string, requestedBy: string | null) => ({ ...row(id, 'trial', '2026-12-10', requestedBy), name, trial_ends_at: soon, verified_phone: '+5491155551234' });
    vi.mocked(emailsOfUsers).mockResolvedValue(new Map([['u1', 'ana@constructoralp.com'], ['u2', 'leo@constructoralp.com']]));
    const supabase = mockSupabase({
      results: [
        { data: [trial('t', 'Nueva SA', 'u1'), { ...row('c', 'approved', '2026-11-01', 'u2'), name: 'Vieja SRL' }, row('z', 'approved', '2026-11-02')] },
        { data: [{ id: '1', name: 'P1', slug: 'p1', published: true, company_id: 't', latitude: -34.60371, longitude: -58.38158 }, { id: '2', name: 'P2', slug: 'p2', published: true, company_id: 'z', latitude: '-34.60372', longitude: '-58.38161' }] },
        { data: [] }, { data: [] }, { data: [] },
        { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] },
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);
    const { companies, summary } = await (await GET()).json();
    const t = companies.find((c: { id: string }) => c.id === 't');
    expect(t).toMatchObject({ status: 'trial', trialEndsAt: soon, verifiedPhone: '+5491155551234' });
    expect(t.posibleRepetida).toEqual([
      { motivo: 'dominio', otraId: 'c', otraName: 'Vieja SRL' },
      { motivo: 'direccion', otraId: 'z', otraName: 'Empresa z' },
    ]);
    expect(companies.find((c: { id: string }) => c.id === 'c').posibleRepetida).toEqual([]);
    expect(summary.totals).toMatchObject({ pruebasActivas: 1, vencenEstaSemana: 1 });
  });

  it('si falla una consulta de los números: 500', async () => {
    const supabase = mockSupabase({
      results: [
        { data: [row('a', 'approved', '2026-12-05')] },
        { data: [] },
        { data: null, error: { message: 'boom' } },
        { data: [] },
        { data: [] },
        // Todo lo que depende solo de las empresas sale junto: también se piden estas.
        { data: [] }, { data: [] }, { data: [] }, { data: [] }, // members, invitaciones, pedidos de cupo, notas
      ],
    });
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);
    expect((await GET()).status).toBe(500);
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

  it('con trial: true crea una prueba de 30 días con un proyecto, sin aprobar', async () => {
    const supabase = mockSupabase({ results: [{ data: { id: 'prueba' } }] });
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);
    const before = Date.now();
    const res = await post({ name: 'Acme', maxProjects: 4, trial: true });
    expect(res.status).toBe(201);
    const inserted = supabase.from.mock.results[0].value.insert.mock.calls[0][0];
    expect(inserted).toMatchObject({ name: 'Acme', status: 'trial', max_projects: 1 });
    expect(inserted).not.toHaveProperty('approved_at');
    expect(inserted).not.toHaveProperty('approved_by');
    const ends = Date.parse(inserted.trial_ends_at);
    expect(ends).toBeGreaterThanOrEqual(before + 30 * 86_400_000);
    expect(ends).toBeLessThanOrEqual(Date.now() + 30 * 86_400_000);
  });

  it('con trial: false sigue creando la empresa aprobada', async () => {
    const supabase = mockSupabase({ results: [{ data: { id: 'x' } }] });
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);
    await post({ name: 'Acme', maxProjects: 2, trial: false });
    const inserted = supabase.from.mock.results[0].value.insert.mock.calls[0][0];
    expect(inserted).toMatchObject({ status: 'approved', max_projects: 2 });
    expect(inserted).not.toHaveProperty('trial_ends_at');
  });
});
