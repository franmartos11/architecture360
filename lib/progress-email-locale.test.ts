import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { huella } from '@/lib/i18n/contenido/campos';
import type { FilaTraduccion } from '@/lib/i18n/contenido/repo';
import { novedadEnIngles } from './progress-email-locale';

const progress = { stages: [], updates: [], percent: 40, deliveryEstimate: 'Dic 2027' };
const update = { id: 'u1', date: '2026-10-01', title: 'Losa terminada', body: 'Hormigonamos.', images: [] };
const fila = (clave: string, fuente: string, texto: string): FilaTraduccion => ({ clave, fuente, fuente_hash: huella(fuente), texto, editada: false, revisar: false });

const todas = [
  fila('obra:novedad:u1:title', 'Losa terminada', 'Slab finished'),
  fila('obra:novedad:u1:body', 'Hormigonamos.', 'We poured concrete.'),
  fila('obra:entrega', 'Dic 2027', 'Dec 2027'),
];

describe('novedadEnIngles', () => {
  it('con todas las vigentes reemplaza título, cuerpo y entrega', () => {
    const r = novedadEnIngles(progress, update, todas)!;
    expect(r.update.title).toBe('Slab finished');
    expect(r.update.body).toBe('We poured concrete.');
    expect(r.progress.deliveryEstimate).toBe('Dec 2027');
  });

  it('con la del título vieja (huella de otro texto) da null', () => {
    const vieja = [fila('obra:novedad:u1:title', 'Otro título', 'Old'), ...todas.slice(1)];
    expect(novedadEnIngles(progress, update, vieja)).toBeNull();
  });

  it('falta la del cuerpo o la de la entrega: null', () => {
    expect(novedadEnIngles(progress, update, [todas[0], todas[2]])).toBeNull();
    expect(novedadEnIngles(progress, update, todas.slice(0, 2))).toBeNull();
  });

  it('sin cuerpo y sin entrega alcanza con el título', () => {
    const r = novedadEnIngles({ ...progress, deliveryEstimate: undefined }, { ...update, body: undefined }, [todas[0]])!;
    expect(r.update.title).toBe('Slab finished');
    expect(r.update.body).toBeUndefined();
  });

  it('título vacío (novedad solo con fotos): sale en inglés igual', () => {
    const r = novedadEnIngles(progress, { ...update, title: '' }, [todas[1], todas[2]])!;
    expect(r).not.toBeNull();
    expect(r.update.title).toBe('');
    expect(r.update.body).toBe('We poured concrete.');
  });

  it('entrega sin letras ("2027") se copia y no se exige traducción', () => {
    const r = novedadEnIngles({ ...progress, deliveryEstimate: '2027' }, update, todas.slice(0, 2))!;
    expect(r).not.toBeNull();
    expect(r.progress.deliveryEstimate).toBe('2027');
    expect(r.update.title).toBe('Slab finished');
  });
});
