import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/platform-data', () => ({
  loadPlatformEmpresas: vi.fn(),
  loadPlatformPersonas: vi.fn(),
  loadPlatformConflictos: vi.fn(),
  loadPlatformSoporte: vi.fn(),
  loadPlatformUsoIa: vi.fn(),
}));

import * as pd from '@/lib/platform-data';
import { loadPlatformInitial } from './load-initial';

const user = { id: 'a1', email: 'x@y.z' };

beforeEach(() => {
  vi.mocked(pd.loadPlatformEmpresas).mockReset().mockResolvedValue({ companies: [], summary: {} } as never);
  vi.mocked(pd.loadPlatformPersonas).mockReset().mockResolvedValue({ people: [] } as never);
  vi.mocked(pd.loadPlatformConflictos).mockReset().mockResolvedValue({ conflicts: [] } as never);
  vi.mocked(pd.loadPlatformSoporte).mockReset().mockResolvedValue({ active: null, log: [] } as never);
  vi.mocked(pd.loadPlatformUsoIa).mockReset();
});

describe('loadPlatformInitial', () => {
  it('con soporte: lo incluye; la IA no se carga ni viaja (undefined)', async () => {
    const r = await loadPlatformInitial(user, true);
    expect(r.soporte).toEqual({ active: null, log: [] });
    expect(r.ia).toBeUndefined();
    expect(pd.loadPlatformUsoIa).not.toHaveBeenCalled();
  });

  it('withSupport=false: ni lo pide ni lo incluye', async () => {
    const r = await loadPlatformInitial(user, false);
    expect('soporte' in r).toBe(false);
    expect(pd.loadPlatformSoporte).not.toHaveBeenCalled();
  });

  it('soporte falla: null, y el resto llega', async () => {
    vi.mocked(pd.loadPlatformSoporte).mockRejectedValue(new Error('x'));
    const r = await loadPlatformInitial(user, true);
    expect(r.soporte).toBeNull();
    expect(r.personas).toEqual([]);
    expect(r.error).toBeUndefined();
  });

  it('una carga central falla: solo { error }', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(pd.loadPlatformPersonas).mockRejectedValue(new Error('boom'));
    expect(await loadPlatformInitial(user, true)).toEqual({ error: 'No se pudo cargar el panel. Probá de nuevo en un rato.' });
    spy.mockRestore();
  });
});
