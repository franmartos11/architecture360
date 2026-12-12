import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import type { MyCompany } from '@/lib/company/server';
import { loadPrimerosPasos } from './primeros-pasos-data';

const company = (over: Partial<MyCompany> = {}): MyCompany =>
  ({ id: 'c1', name: 'Acme', status: 'trial', maxProjects: 1, role: 'administrador', trialEndsAt: null, ...over });
const proyectos = [{ id: 'p1', published: false, readiness: false }];

function setup(results: MockResult[]) {
  const supabase = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(supabase as never);
  return supabase;
}

beforeEach(() => { vi.mocked(createAdminClient).mockReset(); });

describe('loadPrimerosPasos', () => {
  it('no administrador o en soporte: null sin consultar', async () => {
    const supabase = setup([]);
    expect(await loadPrimerosPasos(company({ role: 'gestor' }), { support: false, projects: proyectos })).toBeNull();
    expect(await loadPrimerosPasos(company(), { support: true, projects: proyectos })).toBeNull();
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('empresa anterior al corte u oculta: null tras leer solo la empresa', async () => {
    const supabase = setup([{ data: { created_at: '2026-12-01T00:00:00Z', onboarding_hidden_at: null } }]);
    expect(await loadPrimerosPasos(company(), { support: false, projects: proyectos })).toBeNull();
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it('empresa nueva: tilda el chat con wa_bots y el equipo con las invitaciones', async () => {
    setup([
      { data: { created_at: '2026-12-20T00:00:00Z', onboarding_hidden_at: null } },
      { data: [{ estado: 'desconectado', chat_web: true }] },
      { count: 1 },
      { count: 1 },
    ]);
    const r = await loadPrimerosPasos(company(), { support: false, projects: proyectos });
    expect(Object.fromEntries(r!.pasos.map((p) => [p.key, p.done]))).toEqual({ proyecto: true, obligatorio: false, publicar: false, chat: true, equipo: true });
  });

  it('si la base falla: null y lo registra, sin tirar', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup([{ error: { message: 'no existe la columna' } }]);
    expect(await loadPrimerosPasos(company(), { support: false, projects: proyectos })).toBeNull();
    expect(log).toHaveBeenCalled();
  });
});
