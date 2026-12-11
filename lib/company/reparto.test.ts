import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));

import { createAdminClient } from '@/lib/supabase/admin';
import { mockSupabase, type MockResult } from '@/lib/test-helpers/supabase-mock';
import { RepartoError, loadReparto, saveReparto, siguienteEnTurno } from './reparto';

const m = (user_id: string, recibe_consultas: boolean, ultima_consulta_at: string | null, created_at = '2026-01-01T00:00:00Z') => ({ user_id, recibe_consultas, ultima_consulta_at, created_at });

function setup(results: MockResult[]) {
  const admin = mockSupabase({ results });
  vi.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}

describe('siguienteEnTurno (la misma regla que el trigger)', () => {
  it('primero quien nunca recibió; después quien hace más que no recibe; solo los que reciben', () => {
    expect(siguienteEnTurno([m('a', true, '2026-12-10T10:00:00Z'), m('b', true, null), m('c', false, null)])).toBe('b');
    expect(siguienteEnTurno([m('a', true, '2026-12-10T10:00:00Z'), m('b', true, '2026-12-09T10:00:00Z')])).toBe('b');
    expect(siguienteEnTurno([m('a', false, null)])).toBeNull();
  });

  it('empate: el más antiguo en la empresa', () => {
    expect(siguienteEnTurno([m('a', true, null, '2026-05-01T00:00:00Z'), m('b', true, null, '2026-02-01T00:00:00Z')])).toBe('b');
  });
});

describe('loadReparto', () => {
  beforeEach(() => vi.mocked(createAdminClient).mockReset());

  it('lee si está prendido, quiénes reciben y a quién le toca, solo entre administradores y gestores', async () => {
    const admin = setup([{ data: { reparto_activo: true } }, { data: [m('u1', true, '2026-12-10T10:00:00Z'), m('u2', true, null), m('u3', false, null)] }]);
    expect(await loadReparto('c1')).toEqual({ activo: true, reciben: ['u1', 'u2'], siguiente: 'u2' });
    expect(admin.from.mock.results[1].value.in).toHaveBeenCalledWith('role', ['administrador', 'gestor']);
    expect(admin.from.mock.results[1].value.eq).toHaveBeenCalledWith('company_id', 'c1');
  });

  it('sin las columnas en la base (falta correr schema.sql): null, no rompe la página', async () => {
    setup([{ error: { code: '42703', message: 'column does not exist' } }, { data: [] }]);
    expect(await loadReparto('c1')).toBeNull();
  });

  it('otro error se tira', async () => {
    setup([{ error: { code: 'XX000', message: 'boom' } }, { data: [] }]);
    await expect(loadReparto('c1')).rejects.toMatchObject({ code: 'XX000' });
  });
});

describe('saveReparto', () => {
  beforeEach(() => vi.mocked(createAdminClient).mockReset());

  it('marca a los elegidos, desmarca al resto de ventas y prende el reparto', async () => {
    const admin = setup([
      { data: [{ user_id: 'u1' }, { user_id: 'u2' }, { user_id: 'u3' }] }, // administradores y gestores
      { error: null }, { error: null }, // marcar / desmarcar
      { error: null }, // companies
      { data: { reparto_activo: true } }, { data: [m('u1', true, null), m('u2', false, null), m('u3', true, null)] },
    ]);
    const r = await saveReparto('c1', { activo: true, reciben: ['u1', 'u3'] });
    expect(r).toEqual({ activo: true, reciben: ['u1', 'u3'], siguiente: 'u1' });
    const [, si, no, company] = admin.from.mock.results.map((x) => x.value);
    expect(si.update).toHaveBeenCalledWith({ recibe_consultas: true });
    expect(si.in).toHaveBeenCalledWith('user_id', ['u1', 'u3']);
    expect(no.update).toHaveBeenCalledWith({ recibe_consultas: false });
    expect(no.in).toHaveBeenCalledWith('user_id', ['u2']);
    expect(company.update).toHaveBeenCalledWith({ reparto_activo: true });
    expect(company.eq).toHaveBeenCalledWith('id', 'c1');
  });

  it('alguien que no es administrador ni gestor de la empresa: 400 sin escribir nada', async () => {
    const admin = setup([{ data: [{ user_id: 'u1' }] }]);
    const e = await saveReparto('c1', { reciben: ['u1', 'u9'] }).catch((x) => x);
    expect(e).toBeInstanceOf(RepartoError);
    expect(e.status).toBe(400);
    expect(admin.from).toHaveBeenCalledTimes(1);
  });

  it('sin las columnas: 409 con un mensaje claro', async () => {
    setup([{ error: { code: 'PGRST204', message: 'no column' } }]);
    const e = await saveReparto('c1', { activo: true }).catch((x) => x);
    expect(e).toBeInstanceOf(RepartoError);
    expect(e.status).toBe(409);
  });
});
