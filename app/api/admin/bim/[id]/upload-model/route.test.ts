import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/data/bim-repository', () => ({ mapBimModelRow: vi.fn((row: { id: string }) => ({ id: row.id })) }));
vi.mock('@/lib/supabase/require-project-access', () => ({
  resolveProjectIdFromBimModel: vi.fn(),
  requireProjectAccess: vi.fn(),
}));

import { createAdminClient } from '@/lib/supabase/admin';
import { resolveProjectIdFromBimModel, requireProjectAccess } from '@/lib/supabase/require-project-access';
import { mockSupabase, jsonRequest } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const ctx = { params: Promise.resolve({ id: 'model-1' }) };
const post = (body: unknown) => POST(jsonRequest('http://localhost/api/admin/bim/model-1/upload-model', body), ctx);

function adminStorage(overrides: Record<string, unknown> = {}) {
  const storage = {
    from: vi.fn(() => ({
      createSignedUploadUrl: vi.fn((path: string) => Promise.resolve({ data: { signedUrl: 'https://signed.example/up?token=t', path }, error: null })),
      getPublicUrl: vi.fn((path: string) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/bim-models/${path}` } })),
      remove: vi.fn().mockResolvedValue({ error: null }),
      ...overrides,
    })),
  };
  vi.mocked(createAdminClient).mockReturnValue({ storage } as never);
  return storage;
}

function asOwner(results: { data?: unknown; error?: unknown }[] = []) {
  vi.mocked(resolveProjectIdFromBimModel).mockResolvedValue('project-1');
  const supabase = mockSupabase({ results });
  vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'user-1' } } as never);
  return supabase;
}

beforeEach(() => {
  vi.mocked(resolveProjectIdFromBimModel).mockReset();
  vi.mocked(requireProjectAccess).mockReset();
  vi.mocked(createAdminClient).mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/bim/[id]/upload-model', () => {
  it('pieza inexistente: 404', async () => {
    vi.mocked(resolveProjectIdFromBimModel).mockResolvedValue(null);
    expect((await post({ action: 'get-url', ext: 'glb' })).status).toBe(404);
  });

  it('sin acceso al proyecto: 401', async () => {
    vi.mocked(resolveProjectIdFromBimModel).mockResolvedValue('project-1');
    vi.mocked(requireProjectAccess).mockResolvedValue(null);
    expect((await post({ action: 'get-url', ext: 'glb' })).status).toBe(401);
  });

  it('un body que no es JSON o no es un objeto: 400 (antes era un 500)', async () => {
    asOwner();
    expect((await POST(new Request('http://localhost/x', { method: 'POST', body: '{roto' }), ctx)).status).toBe(400);
    expect((await post([1, 2])).status).toBe(400);
  });

  describe('get-url', () => {
    it('extensión válida: URL firmada a una ruta nueva en cada subida (se puede cachear un año) y no borra nada todavía', async () => {
      asOwner();
      const storage = adminStorage();
      const a = await (await post({ action: 'get-url', ext: 'glb' })).json();
      const b = await (await post({ action: 'get-url', ext: 'glb' })).json();
      expect(a.signedUrl).toBe('https://signed.example/up?token=t');
      expect(a.path).toMatch(/^model-1\/model-\d+-[a-z0-9]+\.glb$/);
      expect(b.path).not.toBe(a.path);
      expect(storage.from.mock.results.every(r => (r.value as { remove: ReturnType<typeof vi.fn> }).remove.mock.calls.length === 0)).toBe(true);
    });

    it.each(['exe', 'glb/../../otro', '', 'GLB'])('extensión %j: 400', async ext => {
      asOwner();
      const res = await post({ action: 'get-url', ext });
      expect(res.status).toBe(400);
    });

    it('ext que no es texto: 400', async () => {
      asOwner();
      expect((await post({ action: 'get-url', ext: { x: 1 } })).status).toBe(400);
      expect((await post({ action: 'get-url' })).status).toBe(400);
    });

    it('si el storage falla: 500 genérico, sin filtrar el mensaje', async () => {
      asOwner();
      adminStorage({ createSignedUploadUrl: vi.fn().mockResolvedValue({ data: null, error: { message: 'bucket "bim-models" policy violation' } }) });
      const res = await post({ action: 'get-url', ext: 'glb' });
      expect(res.status).toBe(500);
      expect(JSON.stringify(await res.json())).not.toMatch(/bucket|policy/);
    });
  });

  describe('complete', () => {
    const PUBLIC = 'https://x.supabase.co/storage/v1/object/public/bim-models/';
    const removed = (storage: ReturnType<typeof adminStorage>) =>
      storage.from.mock.results.flatMap(r => (r.value as { remove: ReturnType<typeof vi.fn> }).remove.mock.calls.map(c => c[0]));

    it('con la ruta de get-url: guarda esa URL y recién ahí borra el modelo anterior', async () => {
      const supabase = asOwner([{ data: { geometry_url: `${PUBLIC}model-1/model.glb` } }, { data: { id: 'model-1' } }]);
      const storage = adminStorage();
      const res = await post({ action: 'complete', ext: 'glb', path: 'model-1/model-1796857838620-o6zt34.glb' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ model: { id: 'model-1' } });
      const update = supabase.from.mock.results[1].value.update.mock.calls[0][0];
      expect(update.geometry_url).toBe(`${PUBLIC}model-1/model-1796857838620-o6zt34.glb`);
      expect(update.status).toBe('ready');
      expect(removed(storage)).toEqual([['model-1/model.glb']]);
    });

    it('si no se pudo guardar, no borra el anterior', async () => {
      asOwner([{ data: { geometry_url: `${PUBLIC}model-1/model.glb` } }, { error: { message: 'x' } }]);
      const storage = adminStorage();
      const res = await post({ action: 'complete', ext: 'glb', path: 'model-1/model-1796857838620-o6zt34.glb' });
      expect(res.status).toBe(500);
      expect(removed(storage)).toEqual([]);
    });

    it('editor abierto desde antes (sin ruta): la ruta fija de siempre, y no se borra a sí mismo', async () => {
      const supabase = asOwner([{ data: { geometry_url: `${PUBLIC}model-1/model.glb` } }, { data: { id: 'model-1' } }]);
      const storage = adminStorage();
      expect((await post({ action: 'complete', ext: 'glb' })).status).toBe(200);
      expect(supabase.from.mock.results[1].value.update.mock.calls[0][0].geometry_url).toBe(`${PUBLIC}model-1/model.glb`);
      expect(removed(storage)).toEqual([]);
    });

    it.each([
      'model-2/model-1796857838620-o6zt34.glb', // de otra pieza
      'model-1/../model-2/model-1-a.glb',
      'model-1/otra-cosa.glb',
      'model-1/model-1-a.exe',
      42,
    ])('ruta %j: 400 y no toca la base', async path => {
      const supabase = asOwner();
      adminStorage();
      expect((await post({ action: 'complete', ext: 'glb', path })).status).toBe(400);
      expect(supabase.from).not.toHaveBeenCalled();
    });

    it.each(['exe', '../../otra-pieza/model.glb', '', undefined])('extensión %j: 400 y no toca la base (antes armaba la ruta con cualquier texto)', async ext => {
      const supabase = asOwner();
      adminStorage();
      const res = await post({ action: 'complete', ext });
      expect(res.status).toBe(400);
      expect(supabase.from).not.toHaveBeenCalled();
    });
  });

  it('acción inválida: 400', async () => {
    asOwner();
    adminStorage();
    expect((await post({ action: 'borrar-todo', ext: 'glb' })).status).toBe(400);
  });
});
