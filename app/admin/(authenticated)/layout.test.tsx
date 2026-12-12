import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) })),
}));
vi.mock('@/lib/supabase/auth', () => ({ getSessionUser: vi.fn(async () => ({ id: 'u1', email: 'a@b.com' })) }));
vi.mock('@/lib/company/server', () => ({ getWorkingCompany: vi.fn(), getMyCompany: vi.fn() }));
vi.mock('@/lib/company/quota-request', () => ({ loadPendingQuotaRequest: vi.fn() }));
vi.mock('@/components/app/AppShell', () => ({ default: () => <header /> }));
vi.mock('@/components/admin/NumberPasteFix', () => ({ default: () => null }));
vi.mock('@/components/app/SupportBanner', () => ({ default: () => <div>soporte</div> }));
vi.mock('@/components/app/TrialBanner', () => ({
  default: (p: { expired: boolean; pending: boolean }) => <div>{`banda expired=${p.expired} pending=${p.pending}`}</div>,
}));

import { getWorkingCompany } from '@/lib/company/server';
import { loadPendingQuotaRequest } from '@/lib/company/quota-request';
import AuthenticatedAdminLayout from './layout';

const DAY = 24 * 60 * 60 * 1000;
const company = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1', email: 'a@b.com' },
  company: { id: 'c1', name: 'Acme', status: 'trial', maxProjects: 1, role: 'administrador', trialEndsAt: new Date(Date.now() + 10 * DAY).toISOString(), ...over },
  support: null,
});
const render = async () => renderToStaticMarkup(await AuthenticatedAdminLayout({ children: <p>hola</p> }));

beforeEach(() => {
  vi.mocked(loadPendingQuotaRequest).mockReset().mockResolvedValue(null);
});

describe('AuthenticatedAdminLayout: banda de la prueba', () => {
  it('administrador con empresa en prueba vigente: la banda aparece', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(company() as never);
    expect(await render()).toContain('banda expired=false pending=false');
    expect(loadPendingQuotaRequest).toHaveBeenCalledWith('c1', 'pasar_a_cliente');
  });

  it('vencida y con pedido pendiente', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(company({ trialEndsAt: new Date(Date.now() - DAY).toISOString() }) as never);
    vi.mocked(loadPendingQuotaRequest).mockResolvedValue({ id: 'r1' } as never);
    expect(await render()).toContain('banda expired=true pending=true');
  });

  it('si falla la lectura del pedido, la banda sigue (sin pendiente)', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(company() as never);
    vi.mocked(loadPendingQuotaRequest).mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await render()).toContain('pending=false');
  });

  it('gestor, empresa aprobada o modo soporte: sin banda', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue(company({ role: 'gestor' }) as never);
    expect(await render()).not.toContain('banda');
    vi.mocked(getWorkingCompany).mockResolvedValue(company({ status: 'approved' }) as never);
    expect(await render()).not.toContain('banda');
    vi.mocked(getWorkingCompany).mockResolvedValue({ ...company(), support: { companyName: 'Acme', companyStatus: 'trial', expiresAt: 'x' } } as never);
    const html = await render();
    expect(html).not.toContain('banda');
    expect(html).toContain('soporte');
    expect(loadPendingQuotaRequest).not.toHaveBeenCalled();
  });
});
