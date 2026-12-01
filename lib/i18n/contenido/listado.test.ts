import { describe, it, expect } from 'vitest';
import { armarListado } from './listado';
import { huella, type Campo } from './campos';
import type { FilaTraduccion } from './repo';

const campo = (clave: string, texto: string): Campo => ({ clave, texto, seccion: 'proyecto', contexto: `ctx ${clave}` });
const fila = (clave: string, fuente: string, texto: string, extra: Partial<FilaTraduccion> = {}): FilaTraduccion =>
  ({ clave, fuente, fuente_hash: huella(fuente), texto, editada: false, revisar: false, ...extra });

describe('armarListado', () => {
  it('marca cada campo con su estado, en el orden de los campos', () => {
    const items = armarListado(
      [campo('a', 'Uno'), campo('b', 'Dos'), campo('c', 'Tres nuevo'), campo('d', 'Cuatro'), campo('e', 'Cinco')],
      [
        fila('d', 'Cuatro', 'Four', { revisar: true }),
        fila('c', 'Tres viejo', 'Three old', { editada: true }),
        fila('a', 'Uno', 'One', { editada: true }),
        fila('e', 'Cinco', 'Five'),
        fila('huerfana', 'Nada', 'Nothing'),
      ],
    );
    expect(items.map(i => [i.clave, i.estado, i.texto, i.editada])).toEqual([
      ['a', 'ok', 'One', true],
      ['b', 'sin-traducir', null, false],
      ['c', 'cambio-original', 'Three old', true],
      ['d', 'revisar', 'Four', false],
      ['e', 'ok', 'Five', false],
    ]);
    expect(items[0]).toEqual(expect.objectContaining({ fuente: 'Uno', contexto: 'ctx a', seccion: 'proyecto' }));
  });
});
