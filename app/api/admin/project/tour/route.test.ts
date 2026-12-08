import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({
  requireProjectAccess: vi.fn(),
  resolveRequestedProjectId: vi.fn(),
}));
vi.mock('@/data/project-repository', () => ({ loadProjectForTranslation: vi.fn() }));

import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { loadProjectForTranslation } from '@/data/project-repository';
import { GET } from './route';
import type { Project, TourData } from '@/types';

const tour = (p: string, n: number): TourData => ({
  initialNodeId: `${p}-1`,
  nodes: Array.from({ length: n }, (_, i) => ({ id: `${p}-${i + 1}`, name: `${p}${i}`, imageUrl: `https://a.com/${p}-${i + 1}.jpg`, ...(i === 0 ? { previewUrl: `https://a.com/${p}-1-preview.jpg` } : {}) })),
});
const unit = (id: string, nodes: number) => ({ id, dbId: `db-${id}`, modelName: 'Studio', buildingId: 'torre-a', floor: 1, totalArea: 40, status: 'available', tourData: nodes ? tour(id, nodes) : undefined });

const project = {
  slug: 'torre',
  projectType: 'edificio',
  saleMode: 'venta',
  commonAreasTour: tour('c', 3),
  buildings: [{ id: 'torre-a', name: 'Torre A', amenitiesTour: tour('am', 1) }],
  units: [unit('B', 1), unit('A', 2)],
  projectTourSettings: { hidden: ['amenities-torre-a'] },
} as unknown as Project;

describe('GET /api/admin/project/tour', () => {
  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockReset();
    vi.mocked(resolveRequestedProjectId).mockReset();
    vi.mocked(loadProjectForTranslation).mockReset();
  });

  it('sin sesión: 401', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    const res = await GET(new Request('http://localhost/api/admin/project/tour'));
    expect(res.status).toBe(401);
  });

  it('devuelve los capítulos con oculto, vistas, miniatura y candidatas de la tipología', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase: {}, user: { id: 'u' }, role: 'editor' } as never);
    vi.mocked(loadProjectForTranslation).mockResolvedValue(project);

    const res = await GET(new Request('http://localhost/api/admin/project/tour'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.settings).toEqual({ hidden: ['amenities-torre-a'] });
    expect(body.chapters.map((c: { id: string }) => c.id)).toEqual(['espacios-comunes', 'amenities-torre-a', 'studio']);
    expect(body.chapters[0]).toMatchObject({ kind: 'common', title: 'Espacios comunes', hidden: false, nodeCount: 3, thumbUrl: 'https://a.com/c-1-preview.jpg' });
    expect(body.chapters[1].hidden).toBe(true);
    expect(body.chapters[2].typology).toEqual({
      key: 'torre-a:studio',
      unitDbId: 'db-A',
      autoUnitDbId: 'db-A',
      autoCode: 'A',
      candidates: [{ dbId: 'db-A', code: 'A' }, { dbId: 'db-B', code: 'B' }],
    });
  });

  it('proyecto que no se puede cargar: 404', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('project-1');
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase: {}, user: { id: 'u' }, role: 'editor' } as never);
    vi.mocked(loadProjectForTranslation).mockResolvedValue(undefined);
    const res = await GET(new Request('http://localhost/api/admin/project/tour'));
    expect(res.status).toBe(404);
  });
});
