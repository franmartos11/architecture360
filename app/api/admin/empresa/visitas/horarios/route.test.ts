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
const get = (qs: string) => GET(new Request(`http://localhost/api/admin/empresa/visitas/horarios${qs}`));
const setup = (results: MockResult[]) => { const a = mockSupabase({ results }); vi.mocked(createAdminClient).mockReturnValue(a as never); return a; };

describe('GET /api/admin/empresa/visitas/horarios', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    vi.mocked(requireSalesCompany).mockReset().mockResolvedValue({ working: { user: { id: 'u1' }, company: { id: 'c1' }, support: null } } as never);
    vi.mocked(companyProjects).mockReset().mockResolvedValue([{ id: 'p1', name: 'Torre', slug: 't', published: true }]);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('sin acceso: la respuesta de requireSalesCompany', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({ error: 'x' }, { status: 403 }) } as never);
    expect((await get('?project=p1&date=2026-12-15')).status).toBe(403);
  });
  it('proyecto ajeno: 404; fecha mala: 400', async () => {
    setup([]);
    expect((await get('?project=x&date=2026-12-15')).status).toBe(404);
    expect((await get('?project=p1&date=hoy')).status).toBe(400);
  });
  it('sin agenda del bot: 9 a 18:30, con los ocupados marcados', async () => {
    setup([{ data: null }, { data: [{ inicio: '2026-12-15T13:00:00Z', fin: '2026-12-15T13:45:00Z' }] }]);
    const res = await get('?project=p1&date=2026-12-15');
    const { slots } = await res.json();
    expect(slots).toHaveLength(20);
    expect(slots.find((s: { time: string }) => s.time === '10:00').taken).toBe(true);
    expect(slots.find((s: { time: string }) => s.time === '10:30').taken).toBe(true);
    expect(slots.find((s: { time: string }) => s.time === '11:00').taken).toBe(false);
  });
  it('con agenda del bot activa: solo sus franjas', async () => {
    setup([{ data: { visitas: { activo: true, duracion_min: 45, franjas: { '1': [['10:00', '11:00']] } } } }, { data: [] }]);
    const { slots } = await (await get('?project=p1&date=2026-12-14')).json();
    expect(slots.map((s: { time: string }) => s.time)).toEqual(['10:00', '10:30']);
  });
  it('hoy: no ofrece horarios que ya pasaron', async () => {
    setup([{ data: null }, { data: [] }]);
    const { slots } = await (await get('?project=p1&date=2026-12-10')).json();
    expect(slots[0].time).toBe('12:30');
  });
});
