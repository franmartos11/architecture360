import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/whatsapp-bot/host-default', () => ({ asignarHostPorDefecto: vi.fn(async () => null) }));
vi.mock('@/lib/supabase/require-project-access', () => ({
  requireProjectAccess: vi.fn(),
  resolveRequestedProjectId: vi.fn(),
}));

import { requireProjectAccess, resolveRequestedProjectId } from '@/lib/supabase/require-project-access';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { POST } from './route';

const req = (pedido: string) =>
  new Request('http://localhost/api/admin/whatsapp-bot/pedido', { method: 'POST', body: JSON.stringify({ pedido }) });

const acceso = (supabase: ReturnType<typeof mockSupabase>) =>
  vi.mocked(requireProjectAccess).mockResolvedValue({ supabase, user: { id: 'u1' }, role: 'administrador' } as never);

describe('POST /api/admin/whatsapp-bot/pedido', () => {
  beforeEach(() => {
    vi.mocked(resolveRequestedProjectId).mockResolvedValue('p1');
  });

  it("'conectar' con la empresa en prueba: 403 y no toca el bot", async () => {
    const supabase = mockSupabase({ results: [], rpc: [{ data: true }] });
    acceso(supabase);
    const res = await POST(req('conectar'));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Conectar tu WhatsApp está disponible al pasar a cliente.' });
    expect(supabase.rpc).toHaveBeenCalledWith('public_project_trial', { p_project_id: 'p1' });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("'conectar' con empresa aprobada: sigue andando", async () => {
    const supabase = mockSupabase({
      results: [{ data: { id: 'b', host_permitido: 'srv1' } }, { data: { id: 'b', pedido: 'conectar', pedido_at: 'x' } }],
      rpc: [{ data: false }],
    });
    acceso(supabase);
    const res = await POST(req('conectar'));
    expect(res.status).toBe(200);
    expect((await res.json()).pedido).toBe('conectar');
  });

  it("'desconectar' no consulta la prueba y sigue andando", async () => {
    const supabase = mockSupabase({
      results: [{ data: { id: 'b', host_permitido: 'srv1' } }, { data: { id: 'b', pedido: 'desconectar', pedido_at: 'x' } }],
    });
    acceso(supabase);
    const res = await POST(req('desconectar'));
    expect(res.status).toBe(200);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});
