import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireCompanyAdmin: vi.fn() }));
vi.mock('@/lib/company/reparto', async (orig) => ({ ...(await orig<typeof import('@/lib/company/reparto')>()), saveReparto: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { requireCompanyAdmin } from '@/lib/company/server';
import { RepartoError, saveReparto } from '@/lib/company/reparto';
import { PATCH } from './route';

const U1 = '11111111-1111-4111-8111-111111111111';
const patch = (body: unknown) => PATCH(new Request('http://localhost/api/admin/empresa/reparto', { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }));

describe('PATCH /api/admin/empresa/reparto', () => {
  beforeEach(() => {
    vi.mocked(requireCompanyAdmin).mockReset().mockResolvedValue({ user: { id: U1 }, company: { id: 'c1' } } as never);
    vi.mocked(saveReparto).mockReset().mockResolvedValue({ activo: true, reciben: [U1], siguiente: U1 });
  });

  it('solo administradores: 403 antes de mirar el body', async () => {
    vi.mocked(requireCompanyAdmin).mockResolvedValue(null);
    expect((await patch({ activo: true })).status).toBe(403);
    expect(saveReparto).not.toHaveBeenCalled();
  });

  it('guarda en la empresa de quien pide y devuelve cómo quedó', async () => {
    const res = await patch({ activo: true, reciben: [U1] });
    expect(await res.json()).toEqual({ activo: true, reciben: [U1], siguiente: U1 });
    expect(saveReparto).toHaveBeenCalledWith('c1', { activo: true, reciben: [U1] });
  });

  it('body inválido o vacío: 400', async () => {
    for (const body of [{}, { activo: 'si' }, { reciben: ['no-uuid'] }]) {
      expect((await patch(body)).status).toBe(400);
    }
    expect(saveReparto).not.toHaveBeenCalled();
  });

  it('un error del reparto sale con su mensaje y estado', async () => {
    vi.mocked(saveReparto).mockRejectedValue(new RepartoError('Falta actualizar la base para usar el reparto.', 409));
    const res = await patch({ activo: true });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Falta actualizar la base para usar el reparto.' });
  });
});
