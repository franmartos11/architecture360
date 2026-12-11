import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn(), countUncontactedLeads: vi.fn() }));

import { NextResponse } from 'next/server';
import { countUncontactedLeads, requireSalesCompany } from '@/lib/company/server';
import { GET } from './route';

const working = (companyId: string, support: unknown = null) => ({
  working: { user: { id: 'u1' }, company: { id: companyId, name: 'Acme', status: 'approved', maxProjects: 5, role: 'administrador' }, support },
});
const denied = (status: number) => ({ response: NextResponse.json({ error: 'x' }, { status }) });

describe('GET /api/admin/empresa/sin-contactar', () => {
  beforeEach(() => {
    vi.mocked(requireSalesCompany).mockReset();
    vi.mocked(countUncontactedLeads).mockReset().mockResolvedValue(7);
  });

  it('sin sesión: 401, sin contar nada', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue(denied(401) as never);
    const res = await GET();
    expect(res.status).toBe(401);
    expect(countUncontactedLeads).not.toHaveBeenCalled();
  });

  it('administrador o gestor: el número de su empresa', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue(working('c1') as never);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 7 });
    expect(countUncontactedLeads).toHaveBeenCalledWith('c1');
  });

  it('modo soporte: cuenta las de la empresa atendida', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue(working('c9', { id: 's1', companyId: 'c9' }) as never);
    await GET();
    expect(countUncontactedLeads).toHaveBeenCalledWith('c9');
  });

  it('editor o empresa sin aprobar (403): 0, sin contar nada', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue(denied(403) as never);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 0 });
    expect(countUncontactedLeads).not.toHaveBeenCalled();
  });
});
