import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-project-access', () => ({ requireProjectAccess: vi.fn(), resolveRequestedProjectId: vi.fn() }));
vi.mock('@/data/project-repository', () => ({ loadProjectForTranslation: vi.fn() }));
vi.mock('@/lib/financing-server', () => ({ readFinancingPlans: vi.fn().mockResolvedValue([]) }));
vi.mock('@/lib/i18n/contenido/repo', () => ({ leerFilas: vi.fn(), guardarFilas: vi.fn(), borrarClaves: vi.fn() }));

import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { loadProjectForTranslation } from '@/data/project-repository';
import { leerFilas, guardarFilas, borrarClaves } from '@/lib/i18n/contenido/repo';
import { huella } from '@/lib/i18n/contenido/campos';
import { proyectoDePrueba } from '@/lib/test-helpers/proyecto-traducible';
import { GET, PATCH } from './route';

const URL_ = 'http://localhost/api/admin/traducciones?projectId=p1';
const patch = (body: unknown) => new Request(URL_, { method: 'PATCH', body: JSON.stringify(body) });
const sb = { fake: true };

beforeEach(() => {
  vi.mocked(resolveRequestedProjectId).mockReset().mockResolvedValue('p1');
  vi.mocked(requireProjectAccess).mockReset().mockResolvedValue({ supabase: sb } as never);
  vi.mocked(loadProjectForTranslation).mockReset().mockResolvedValue(proyectoDePrueba());
  vi.mocked(leerFilas).mockReset().mockResolvedValue([]);
  vi.mocked(guardarFilas).mockReset().mockResolvedValue(undefined);
  vi.mocked(borrarClaves).mockReset().mockResolvedValue(undefined);
});

describe('GET /api/admin/traducciones', () => {
  it('un editor ve el listado con su resumen', async () => {
    vi.mocked(leerFilas).mockResolvedValue([{ clave: 'proyecto:description', fuente: 'Un edificio frente al parque.', fuente_hash: huella('Un edificio frente al parque.'), texto: 'A building', editada: false, revisar: false }]);
    const res = await GET(new Request(URL_));
    expect(res.status).toBe(200);
    expect(requireProjectAccess).toHaveBeenCalledWith('p1');
    expect(loadProjectForTranslation).toHaveBeenCalledWith(sb, 'p1');
    const body = await res.json();
    expect(body.activo).toBe(true);
    expect(body.items[0]).toEqual(expect.objectContaining({ clave: 'proyecto:description', estado: 'ok', texto: 'A building' }));
    expect(body.resumen.total).toBe(body.items.length);
    expect(body.resumen.pendientes).toBe(body.items.length - 1);
  });

  it('sin acceso: 401', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await GET(new Request(URL_))).status).toBe(401);
  });

  it('sin proyecto: 404', async () => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue(null);
    expect((await GET(new Request(URL_))).status).toBe(404);
  });
});

describe('PATCH /api/admin/traducciones', () => {
  it('guarda la corrección como editada con la huella del castellano actual, y revalida el sitio', async () => {
    const res = await PATCH(patch({ clave: 'amenity:a1:description', texto: 'Open all year round' }));
    expect(res.status).toBe(200);
    expect(requireProjectAccess).toHaveBeenCalledWith('p1', { revalidate: true });
    expect(guardarFilas).toHaveBeenCalledWith(sb, 'p1', 'en', [{
      clave: 'amenity:a1:description', fuente: 'Abierta todo el año', fuente_hash: huella('Abierta todo el año'),
      texto: 'Open all year round', editada: true, revisar: false,
    }]);
    expect(await res.json()).toEqual(expect.objectContaining({ clave: 'amenity:a1:description', estado: 'ok', editada: true, texto: 'Open all year round' }));
  });

  it('vacío borra la fila y el campo vuelve a sin traducir', async () => {
    const res = await PATCH(patch({ clave: 'amenity:a1:description', texto: '   ' }));
    expect(borrarClaves).toHaveBeenCalledWith(sb, 'p1', 'en', ['amenity:a1:description']);
    expect(guardarFilas).not.toHaveBeenCalled();
    expect(await res.json()).toEqual(expect.objectContaining({ estado: 'sin-traducir', texto: null }));
  });

  it('clave que no existe: 404', async () => {
    expect((await PATCH(patch({ clave: 'amenity:zzz:name', texto: 'x' }))).status).toBe(404);
    expect(guardarFilas).not.toHaveBeenCalled();
  });

  it('cuerpo inválido: 400', async () => {
    expect((await PATCH(patch({ clave: '', texto: 'x' }))).status).toBe(400);
    expect((await PATCH(patch({ clave: 'a', texto: 'x'.repeat(20001) }))).status).toBe(400);
    expect((await PATCH(new Request(URL_, { method: 'PATCH', body: 'no json' }))).status).toBe(400);
  });

  it('sin acceso: 401', async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await PATCH(patch({ clave: 'proyecto:description', texto: 'x' }))).status).toBe(401);
  });
});
