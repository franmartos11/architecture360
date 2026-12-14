import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactElement } from 'react';
import type { Project } from '@/types';

vi.mock('server-only', () => ({}));
vi.mock('@/data/project-repository', () => ({ getSiteProjectBySlug: vi.fn() }));
vi.mock('@/lib/project-base-path', () => ({ getProjectBasePath: vi.fn(async () => '/proyecto/dx') }));
vi.mock('@/lib/i18n/server', () => ({ getLocale: vi.fn(async () => 'es'), getT: vi.fn(async () => (k: string) => k) }));
vi.mock('@/lib/i18n/alternates', () => ({ alternatesFor: vi.fn(async () => ({})) }));
vi.mock('@/components/units/UnitsListView', () => ({ default: () => null }));
// En Next real redirect/notFound lanzan: se imita con un centinela.
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => { throw new Error('NEXT_NOT_FOUND'); }),
  redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT:${to}`); }),
}));

import { getSiteProjectBySlug } from '@/data/project-repository';
import UnitsListView from '@/components/units/UnitsListView';
import UnidadesPage from './page';

const project = (floors: unknown[], siteDisplay: unknown) =>
  ({
    id: 'p', slug: 'dx', name: 'Dx', projectType: 'duplex', saleMode: 'venta', siteDisplay,
    buildings: [{ id: 'b1', floors }], units: [],
  }) as unknown as Project;

const render = (query: Record<string, string> = {}) =>
  UnidadesPage({ params: Promise.resolve({ slug: 'dx' }), searchParams: Promise.resolve(query) });

beforeEach(() => vi.mocked(getSiteProjectBySlug).mockReset());

describe('/unidades con el listado apagado', () => {
  it('con el listado apagado redirige a /edificio/<id> (la query de filtros se descarta)', async () => {
    vi.mocked(getSiteProjectBySlug).mockResolvedValue(project([{ planImage: 'p.jpg' }], { unitsList: false }));
    await expect(render({ modelo: 'A', estado: 'available' })).rejects.toThrow('NEXT_REDIRECT:/proyecto/dx/edificio/b1');
  });

  it('sin plano cargado renderiza el listado', async () => {
    vi.mocked(getSiteProjectBySlug).mockResolvedValue(project([{ planImage: null }], { unitsList: false }));
    const el = await render({ modelo: 'A' }) as ReactElement<Record<string, unknown>>;
    expect(el.type).toBe(UnitsListView);
    expect(el.props.initialQuery).toBe('modelo=A');
  });

  it('con el listado prendido lo renderiza', async () => {
    vi.mocked(getSiteProjectBySlug).mockResolvedValue(project([{ planImage: 'p.jpg' }], null));
    const el = await render() as ReactElement<Record<string, unknown>>;
    expect(el.type).toBe(UnitsListView);
  });
});
