import { describe, it, expect } from 'vitest';
import { mockSupabase } from '@/lib/test-helpers/supabase-mock';
import { buscarRelacionadas, claveEmail, claveTelefono, contarRepetidas, mismoContacto } from './lead-duplicados';

const c = (id: string, phone: string | null, email: string | null, created_at = '2026-12-01T00:00:00Z') => ({ id, phone, email, created_at });

describe('mismo contacto', () => {
  it('el mismo celular escrito de distintas formas es la misma persona', () => {
    expect(claveTelefono('+54 9 351 555-1234')).toBe(claveTelefono('0351 15 555-1234'));
    expect(claveTelefono('351 5551234')).toBe(claveTelefono('5493515551234'));
    expect(mismoContacto(c('a', '+54 9 351 555-1234', null), c('b', '0351 15 555-1234', null))).toBe(true);
  });

  it('el mail sin mayúsculas ni espacios', () => {
    expect(claveEmail('  Ana@Mail.com ')).toBe('ana@mail.com');
    expect(mismoContacto(c('a', null, 'Ana@Mail.com'), c('b', null, 'ana@mail.com'))).toBe(true);
  });

  it('sin datos para comparar, o datos distintos, no es la misma', () => {
    expect(claveTelefono('123')).toBeNull();
    expect(claveEmail('no-es-mail')).toBeNull();
    expect(mismoContacto(c('a', null, null), c('b', null, null))).toBe(false);
    expect(mismoContacto(c('a', '3515551234', 'a@x.com'), c('b', '3515559999', 'b@x.com'))).toBe(false);
  });
});

describe('buscarRelacionadas', () => {
  it('busca por los últimos 6 dígitos y por mail (tal cual y en minúsculas), y compara fino acá', async () => {
    const sb = mockSupabase({
      results: [
        // por teléfono: la misma persona y alguien que solo comparte los 6 dígitos
        { data: [c('a', '3515551234', null), c('b', '+54 9 351 555-1234', null, '2026-12-05T00:00:00Z'), c('x', '1145551234', null)] },
        // por mail
        { data: [c('d', null, 'ana@mail.com', '2026-12-03T00:00:00Z')] },
      ],
    });
    const mapa = await buscarRelacionadas(sb as never, ['p1', 'p2'], [c('a', '3515551234', null), c('e', null, 'Ana@Mail.com')], 'id, phone, email, created_at');
    expect(mapa.get('a')?.map((r) => r.id)).toEqual(['b']);
    expect(mapa.get('e')?.map((r) => r.id)).toEqual(['d']);
    expect(mapa.has('x')).toBe(false);

    const [porTel, porMail] = sb.from.mock.results.map((r) => r.value);
    expect(porTel.in).toHaveBeenCalledWith('project_id', ['p1', 'p2']);
    expect(porTel.in).toHaveBeenCalledWith('phone_tail', ['551234']);
    expect(porMail.in).toHaveBeenCalledWith('email', ['Ana@Mail.com', 'ana@mail.com']);
  });

  it('de la más nueva a la más vieja, y sin pedir nada si no hay con qué buscar', async () => {
    const sb = mockSupabase({ results: [{ data: [c('b', '3515551234', null, '2026-11-01T00:00:00Z'), c('c', '3515551234', null, '2026-12-09T00:00:00Z')] }] });
    const mapa = await buscarRelacionadas(sb as never, ['p1'], [c('a', '3515551234', null)], 'id');
    expect(mapa.get('a')?.map((r) => r.id)).toEqual(['c', 'b']);

    const vacio = mockSupabase();
    expect((await buscarRelacionadas(vacio as never, ['p1'], [c('a', null, null)], 'id')).size).toBe(0);
    expect((await buscarRelacionadas(vacio as never, [], [c('a', '3515551234', null)], 'id')).size).toBe(0);
    expect(vacio.from).not.toHaveBeenCalled();
  });

  it('un error de la base se tira', async () => {
    const sb = mockSupabase({ results: [{ error: { message: 'x' } }] });
    await expect(buscarRelacionadas(sb as never, ['p1'], [c('a', '3515551234', null)], 'id')).rejects.toEqual({ message: 'x' });
  });

  it('contarRepetidas: cuántas otras por id', async () => {
    const sb = mockSupabase({ results: [{ data: [c('a', '3515551234', null), c('b', '3515551234', null), c('c', '3515551234', null)] }] });
    expect(await contarRepetidas(sb as never, ['p1'], [c('a', '3515551234', null), c('z', '3519999999', null)])).toEqual({ a: 2 });
  });
});
