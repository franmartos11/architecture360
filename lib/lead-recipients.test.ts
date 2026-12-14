import { describe, it, expect, vi } from 'vitest';
import { consultasEmailDe, extraSiFalta, leadRecipientIds } from './lead-recipients';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';

describe('leadRecipientIds', () => {
  it('incluye al dueño primero y a gestores/administradores aceptados', () => {
    expect(leadRecipientIds('o', [
      { user_id: 'e', role: 'editor', status: 'accepted' },
      { user_id: 'g', role: 'gestor', status: 'accepted' },
      { user_id: 'a', role: 'administrador', status: 'accepted' },
      { user_id: 'p', role: 'gestor', status: 'pending' },
    ])).toEqual(['o', 'g', 'a']);
  });

  it('no duplica al dueño ni a un miembro repetido', () => {
    expect(leadRecipientIds('o', [
      { user_id: 'o', role: 'administrador', status: 'accepted' },
      { user_id: 'g', role: 'gestor', status: 'accepted' },
      { user_id: 'g', role: 'gestor', status: 'accepted' },
    ])).toEqual(['o', 'g']);
  });
});

describe('consultasEmailDe', () => {
  it('devuelve el correo del proyecto normalizado', async () => {
    const sb = mockSupabase({ results: [{ data: { consultas_email: 'Ventas@Ejemplo.com' } }] });
    expect(await consultasEmailDe(sb as never, 'p1')).toBe('ventas@ejemplo.com');
  });
  it('con el interruptor apagado: null aunque haya correo', async () => {
    const sb = mockSupabase({ results: [{ data: { consultas_email: 'a@b.com', consultas_email_activo: false } }] });
    expect(await consultasEmailDe(sb as never, 'p1')).toBeNull();
  });
  it('sin la columna todavía (42703): null y sin log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sb = mockSupabase({ results: [{ error: { code: '42703', message: 'column does not exist' } }] });
    expect(await consultasEmailDe(sb as never, 'p1')).toBeNull();
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
  it('si la lectura falla o tira, null (nunca rechaza)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await consultasEmailDe(mockSupabase({ results: [{ error: { message: 'caído' } }] }) as never, 'p1')).toBeNull();
    expect(await consultasEmailDe({ from: () => { throw new Error('x'); } } as never, 'p1')).toBeNull();
    log.mockRestore();
  });
});

describe('extraSiFalta', () => {
  it('no repite un correo que ya recibió el equipo (sin distinguir mayúsculas)', () => {
    expect(extraSiFalta('a@b.com', ['A@B.com'])).toBeNull();
    expect(extraSiFalta('a@b.com', ['c@d.com'])).toBe('a@b.com');
    expect(extraSiFalta(null, [])).toBeNull();
  });
});
