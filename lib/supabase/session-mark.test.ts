import { describe, it, expect } from 'vitest';
import { readSessionMark, signSessionMark } from './session-mark';

const user = { id: 'u-1', email: 'ana@acme.com' };

describe('marca de sesión', () => {
  it('firma y lee el mismo usuario', async () => {
    const mark = await signSessionMark(user, 'secreto');
    expect(mark).toMatch(/^[\w-]+\.[\w-]+$/);
    expect(await readSessionMark(mark, 'secreto')).toEqual(user);
  });

  it('sin mail: lo lee como undefined', async () => {
    expect(await readSessionMark(await signSessionMark({ id: 'u-2', email: undefined }, 's'), 's')).toEqual({ id: 'u-2', email: undefined });
  });

  it('con otra clave no vale', async () => {
    expect(await readSessionMark(await signSessionMark(user, 'una'), 'otra')).toBeNull();
  });

  it('cambiar el usuario sin volver a firmar no vale', async () => {
    const mark = (await signSessionMark(user, 's'))!;
    const otro = Buffer.from(JSON.stringify({ id: 'admin', email: 'admin@acme.com' })).toString('base64url');
    expect(await readSessionMark(`${otro}.${mark.split('.')[1]}`, 's')).toBeNull();
  });

  it('firma tocada, vacía, mal armada o ausente: null', async () => {
    const mark = (await signSessionMark(user, 's'))!;
    const [payload, sig] = mark.split('.');
    expect(await readSessionMark(`${payload}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`, 's')).toBeNull();
    for (const v of [`${payload}.`, `.${sig}`, payload, '', null, undefined, 'a.b.c']) expect(await readSessionMark(v, 's')).toBeNull();
  });

  it('sin clave en el servidor no marca ni lee nada', async () => {
    expect(await signSessionMark(user, undefined)).toBeNull();
    expect(await readSessionMark(await signSessionMark(user, 's'), undefined)).toBeNull();
  });
});
