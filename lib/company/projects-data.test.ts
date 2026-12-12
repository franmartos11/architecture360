import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ getWorkingCompany: vi.fn() }));
vi.mock('@/lib/company/project-stats', () => ({ EMPTY_STATS: {}, loadProjectStats: vi.fn(async () => new Map()) }));
vi.mock('@/lib/project-domains', () => ({ getActiveDomains: vi.fn(async () => new Map()) }));
vi.mock('@/lib/supabase/require-project-access', () => ({ resolveActiveProjectId: vi.fn(async () => null) }));
vi.mock('@/lib/company/quota-request', () => ({ loadPendingQuotaRequest: vi.fn() }));
vi.mock('@/lib/company/primeros-pasos-data', () => ({ loadPrimerosPasos: vi.fn(async () => null) }));

import { getWorkingCompany } from '@/lib/company/server';
import { loadPendingQuotaRequest } from '@/lib/company/quota-request';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { loadProjects } from './projects-data';

const DAY = 86_400_000;
const empresa = (o: Record<string, unknown> = {}) => ({
  id: 'c1', name: 'Acme', status: 'approved', maxProjects: 1, role: 'administrador', trialEndsAt: null, ...o,
});
const run = () => loadProjects(mockSupabase({ results: [{ data: [] }] }) as never);
const pedido = { id: 'q1', requestedMax: 1, note: null, createdAt: '2026-12-12T00:00:00Z' };

beforeEach(() => {
  vi.mocked(loadPendingQuotaRequest).mockReset().mockResolvedValue(null);
});

describe('loadProjects: datos de la prueba para "Nuevo proyecto"', () => {
  it('prueba vigente: trial con expired false y el pedido de pasar a cliente (no el de cupo)', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({ company: empresa({ status: 'trial', trialEndsAt: new Date(Date.now() + 5 * DAY).toISOString() }) } as never);
    vi.mocked(loadPendingQuotaRequest).mockResolvedValue(pedido);
    const r = await run();
    expect(r.company).toMatchObject({ trial: { expired: false, pending: true } });
    expect(loadPendingQuotaRequest).toHaveBeenCalledTimes(1);
    expect(loadPendingQuotaRequest).toHaveBeenCalledWith('c1', 'pasar_a_cliente');
    expect(r.quotaRequest).toBeNull();
  });

  it('prueba vencida sin pedido: expired true, pending false', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({ company: empresa({ status: 'trial', trialEndsAt: new Date(Date.now() - DAY).toISOString() }) } as never);
    const r = await run();
    expect(r.company).toMatchObject({ trial: { expired: true, pending: false } });
  });

  it('prueba vista por un gestor: trial sin consultar pedidos', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({ company: empresa({ status: 'trial', role: 'gestor', trialEndsAt: new Date(Date.now() + DAY).toISOString() }) } as never);
    const r = await run();
    expect(r.company).toMatchObject({ trial: { expired: false, pending: false } });
    expect(loadPendingQuotaRequest).not.toHaveBeenCalled();
  });

  it('aprobada: sin trial y, con el cupo lleno, el pedido de cupo como siempre', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({ company: empresa({ maxProjects: 0 }) } as never);
    vi.mocked(loadPendingQuotaRequest).mockResolvedValue(pedido);
    const r = await run();
    expect(r.company).not.toHaveProperty('trial');
    expect(loadPendingQuotaRequest).toHaveBeenCalledWith('c1');
    expect(r.quotaRequest).toEqual(pedido);
  });
});
