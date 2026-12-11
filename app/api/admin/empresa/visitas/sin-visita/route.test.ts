import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn(), companyProjects: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { GET } from './route';

const NOW = new Date('2026-12-10T15:00:00Z');
const lead = (id: string) => ({ id, project_id: 'p1', name: id, phone: '11', unit_name: 'D2-A', created_at: '2026-12-01T10:00:00Z' });
const setup = (results: MockResult[]) => { const a = mockSupabase({ results }); vi.mocked(createAdminClient).mockReturnValue(a as never); return a; };

describe('GET /api/admin/empresa/visitas/sin-visita', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    vi.mocked(requireSalesCompany).mockReset().mockResolvedValue({ working: { user: { id: 'u1' }, company: { id: 'c1' }, support: null } } as never);
    vi.mocked(companyProjects).mockReset().mockResolvedValue([{ id: 'p1', name: 'Torre', slug: 't', published: true }]);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('sin acceso: 403', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({ error: 'x' }, { status: 403 }) } as never);
    expect((await GET()).status).toBe(403);
  });
  it('deja afuera las consultas que ya tienen una visita próxima', async () => {
    const admin = setup([{ data: [lead('a'), lead('b'), lead('c')] }, { data: [{ lead_id: 'b' }] }]);
    const body = await (await GET()).json();
    expect(body.leads.map((l: { id: string }) => l.id)).toEqual(['a', 'c']);
    expect(body.leads[0]).toMatchObject({ projectId: 'p1', projectName: 'Torre', unitName: 'D2-A', phone: '11' });
    const q = admin.from.mock.results[1].value;
    expect(q.in).toHaveBeenCalledWith('lead_id', ['a', 'b', 'c']);
    expect(q.neq).toHaveBeenCalledWith('estado', 'cancelada');
    expect(q.gte).toHaveBeenCalledWith('fin', NOW.toISOString());
  });
  it('empresa sin proyectos: vacío', async () => {
    vi.mocked(companyProjects).mockResolvedValue([]);
    const admin = setup([]);
    expect(await (await GET()).json()).toEqual({ leads: [] });
    expect(admin.from).not.toHaveBeenCalled();
  });
});
