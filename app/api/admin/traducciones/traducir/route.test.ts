import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({ requireProjectAccess: vi.fn(), resolveRequestedProjectId: vi.fn() }));
vi.mock('@/lib/i18n/contenido/ejecutar', () => ({ traducirProyecto: vi.fn() }));

import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { traducirProyecto } from '@/lib/i18n/contenido/ejecutar';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const post = (body: unknown = {}) => new Request('http://localhost/api/admin/traducciones/traducir?projectId=p1', { method: 'POST', body: JSON.stringify(body) });
const conIdiomas = (locales: string[]) =>
  vi.mocked(requireProjectAccess).mockResolvedValue({ supabase: mockSupabase({ results: [{ data: { locales } }] }) } as never);

beforeEach(() => {
  vi.mocked(resolveRequestedProjectId).mockReset().mockResolvedValue('p1');
  vi.mocked(requireProjectAccess).mockReset();
  vi.mocked(traducirProyecto).mockReset().mockResolvedValue({ estado: 'ok', traducidos: 3, fallidos: 0, pendientes: 0 });
});

describe('POST /api/admin/traducciones/traducir', () => {
  it('es de administrador en adelante', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await POST(post())).status).toBe(401);
    expect(requireProjectAccess).toHaveBeenCalledWith('p1', { minRole: 'administrador' });
  });

  it('sin inglés activado: 409', async () => {
    conIdiomas(['es']);
    const res = await POST(post());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Activá el sitio en inglés primero.' });
    expect(traducirProyecto).not.toHaveBeenCalled();
  });

  it('traduce y devuelve el resumen', async () => {
    conIdiomas(['es', 'en']);
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ estado: 'ok', traducidos: 3, fallidos: 0, pendientes: 0 });
    expect(traducirProyecto).toHaveBeenCalledWith('p1', { modo: 'panel', reTraducir: undefined });
  });

  it('ocupado: 409 con el mensaje', async () => {
    conIdiomas(['es', 'en']);
    vi.mocked(traducirProyecto).mockResolvedValue({ estado: 'ocupado', traducidos: 0, fallidos: 0, pendientes: 0 });
    const res = await POST(post());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Ya hay una traducción en curso. Probá en un rato.' });
  });

  it('si la corrida falla: 500', async () => {
    conIdiomas(['es', 'en']);
    vi.mocked(traducirProyecto).mockResolvedValue({ estado: 'error', traducidos: 0, fallidos: 0, pendientes: 0 });
    expect((await POST(post())).status).toBe(500);
  });

  it('pasa las claves a re-traducir', async () => {
    conIdiomas(['es', 'en']);
    await POST(post({ claves: ['proyecto:description'] }));
    expect(traducirProyecto).toHaveBeenCalledWith('p1', { modo: 'panel', reTraducir: ['proyecto:description'] });
  });

  it('cuerpo inválido: 400', async () => {
    conIdiomas(['es', 'en']);
    expect((await POST(post({ claves: 'todo' }))).status).toBe(400);
  });
});
