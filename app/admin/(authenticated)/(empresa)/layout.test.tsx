import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/company/server', () => ({
  getWorkingCompany: vi.fn(),
  countUncontactedLeads: vi.fn(async () => 0),
}));
vi.mock('@/components/app/SideNav', () => ({
  default: ({ title }: { title: string }) => <nav>{title}</nav>,
}));

import { getWorkingCompany } from '@/lib/company/server';
import CompanyLayout from './layout';

describe('CompanyLayout', () => {
  it('con la empresa en prueba muestra el menú con su nombre', async () => {
    vi.mocked(getWorkingCompany).mockResolvedValue({
      user: { id: 'u1', email: 'a@b.com' },
      company: { id: 'c1', name: 'Acme', status: 'trial', maxProjects: 1, role: 'administrador', trialEndsAt: null },
      support: null,
    } as never);
    const html = renderToStaticMarkup(await CompanyLayout({ children: <p>hola</p> }));
    expect(html).toContain('<nav>Acme</nav>');
  });
});
