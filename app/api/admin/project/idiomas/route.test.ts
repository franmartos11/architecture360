import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: vi.fn((cb: () => unknown) => cb()) }));
vi.mock('@/lib/i18n/contenido/ejecutar', () => ({ traducirProyecto: vi.fn().mockResolvedValue({ estado: 'ok' }) }));
vi.mock('@/lib/supabase/require-project-access', () => ({
  requireProjectAccess: vi.fn(),
  resolveRequestedProjectId: vi.fn(),
}));

import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { PATCH, maxDuration } from './route';
import { traducirProyecto } from '@/lib/i18n/contenido/ejecutar';

const req = (body: unknown) =>
  new Request('http://localhost/api/admin/project/idiomas?projectId=p1', { method: 'PATCH', body: JSON.stringify(body) });

describe('PATCH /api/admin/project/idiomas', () => {
  beforeEach(() => {
    vi.mocked(resolveRequestedProjectId).mockReset().mockResolvedValue('p1');
    vi.mocked(requireProjectAccess).mockReset();
  });

  it('sin proyecto: 404', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue(null);
    expect((await PATCH(req({ ingles: true }))).status).toBe(404);
  });

  it('activar el inglés es de administrador en adelante, y revalida el sitio', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await PATCH(req({ ingles: true }))).status).toBe(401);
    expect(requireProjectAccess).toHaveBeenCalledWith('p1', { minRole: 'administrador', revalidate: true });
  });

  it('cuerpo inválido: 400', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase: mockSupabase({ results: [] }) } as never);
    expect((await PATCH(req({ ingles: 'si' }))).status).toBe(400);
  });

  it.each([
    [true, ['es', 'en']],
    [false, ['es']],
  ])('ingles: %s → guarda %j', async (ingles, locales) => {
    const supabase = mockSupabase({ results: [{ data: { locales } }] });
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase } as never);
    const res = await PATCH(req({ ingles }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ locales });
    const q = supabase.from.mock.results[0].value;
    expect(supabase.from).toHaveBeenCalledWith('projects');
    expect(q.update).toHaveBeenCalledWith({ locales });
    expect(q.eq).toHaveBeenCalledWith('id', 'p1');
  });

  it('activar el inglés dispara la traducción del proyecto; desactivar no', async () => {
    vi.mocked(traducirProyecto).mockClear();
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase: mockSupabase({ results: [{ data: { locales: ['es', 'en'] } }] }) } as never);
    await PATCH(req({ ingles: true }));
    expect(traducirProyecto).toHaveBeenCalledWith('p1', { modo: 'panel' });

    vi.mocked(traducirProyecto).mockClear();
    vi.mocked(requireProjectAccess).mockResolvedValue({ supabase: mockSupabase({ results: [{ data: { locales: ['es'] } }] }) } as never);
    await PATCH(req({ ingles: false }));
    expect(traducirProyecto).not.toHaveBeenCalled();
  });

  it('le da tiempo a la primera traducción (corre en after)', () => {
    expect(maxDuration).toBe(300);
  });
});
