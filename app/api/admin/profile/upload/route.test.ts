import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/require-admin', () => ({ requireAdminUser: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitOrRespond: vi.fn().mockResolvedValue(null) }));

import { requireAdminUser } from '@/lib/supabase/require-admin';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

// Subida de foto/portada de "Mi perfil". Vive bajo /api/admin/profile, que el
// corte por empresa deja pasar: la usa también quien todavía no tiene empresa aprobada.
const req = (fields: Record<string, unknown>) =>
  new Request('http://localhost/api/admin/profile/upload', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(fields),
  });
const png = { name: 'yo.png', type: 'image/png', size: 10 };

describe('POST /api/admin/profile/upload', () => {
  beforeEach(() => {
    vi.mocked(requireAdminUser).mockReset().mockResolvedValue({ id: 'user-1' } as never);
    vi.mocked(createAdminClient).mockReset();
    vi.mocked(rateLimitOrRespond).mockReset().mockResolvedValue(null);
  });

  it('sin sesión: 401', async () => {
    vi.mocked(requireAdminUser).mockResolvedValue(null);
    expect((await POST(req({ ...png, folder: 'profiles' }))).status).toBe(401);
    expect(rateLimitOrRespond).not.toHaveBeenCalled();
  });

  it('otra carpeta (o ninguna): 400 sin pedir URL firmada', async () => {
    for (const folder of ['units', 'tours', undefined]) {
      const res = await POST(req({ ...png, folder }));
      expect(res.status, String(folder)).toBe(400);
    }
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it('un archivo que no es imagen: 400', async () => {
    const res = await POST(req({ name: 'clip.mp4', type: 'video/mp4', size: 10, folder: 'profiles' }));
    expect(res.status).toBe(400);
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it('imagen en profiles: devuelve la URL firmada en profiles/ con el mismo rate limit que /api/admin/upload', async () => {
    const supabase = mockSupabase();
    vi.mocked(createAdminClient).mockReturnValue(supabase as never);
    const res = await POST(req({ ...png, folder: 'profiles' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.path).toMatch(/^profiles\/\d+-[a-z0-9]+\.png$/);
    expect(body.signedUrl).toContain(body.path);
    expect(body.contentType).toBe('image/png');
    expect(rateLimitOrRespond).toHaveBeenCalledWith(
      { key: 'upload:user:user-1', windowSeconds: 60, max: 60 },
      expect.any(String)
    );
  });
});
