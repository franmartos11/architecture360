import { describe, it, expect } from 'vitest';
import { posiblesRepetidas, puntoDeProyecto } from './platform-duplicates';

const co = (id: string, name: string, adminEmail: string | null = null, projectPoints: string[] = []) => ({ id, name, adminEmail, projectPoints });
const pin = (lat: unknown, lng: unknown) => { const p = puntoDeProyecto(lat, lng); return p ? [p] : []; };

describe('posiblesRepetidas', () => {
  it('mismo dominio de mail: se marca en las dos empresas', () => {
    const r = posiblesRepetidas([co('a', 'Alfa', 'ana@constructoralp.com'), co('b', 'Beta', 'leo@ConstructoraLP.com')]);
    expect(r.get('a')).toEqual([{ motivo: 'dominio', otraId: 'b' }]);
    expect(r.get('b')).toEqual([{ motivo: 'dominio', otraId: 'a' }]);
  });

  it('dominios genéricos no cuentan', () => {
    const r = posiblesRepetidas([co('a', 'Alfa', 'ana@gmail.com'), co('b', 'Beta', 'leo@gmail.com'), co('c', 'Ceta', 'x@yahoo.com.ar'), co('d', 'Deta', 'y@yahoo.com.ar')]);
    expect(r.size).toBe(0);
  });

  it('mismo nombre sin acentos ni mayúsculas ni espacios de más', () => {
    const r = posiblesRepetidas([co('a', 'Constructora Álvarez'), co('b', '  constructora   alvarez ')]);
    expect(r.get('a')).toEqual([{ motivo: 'nombre', otraId: 'b' }]);
    expect(r.get('b')).toEqual([{ motivo: 'nombre', otraId: 'a' }]);
  });

  it('mismo pin de un proyecto (redondeado a 4 decimales, ~11 m)', () => {
    const r = posiblesRepetidas([co('a', 'Alfa', null, pin(-34.962812, -54.94981)), co('b', 'Beta', null, pin('-34.96283', '-54.94979'))]);
    expect(r.get('a')).toEqual([{ motivo: 'direccion', otraId: 'b' }]);
    expect(r.get('b')).toEqual([{ motivo: 'direccion', otraId: 'a' }]);
  });

  it('misma ciudad con pines distintos: no coinciden', () => {
    // Los dos proyectos dicen "Punta del Este, Uruguay", pero están a cuadras.
    const r = posiblesRepetidas([co('a', 'Alfa', null, pin(-34.9628, -54.9498)), co('b', 'Beta', null, pin(-34.9581, -54.9372))]);
    expect(r.size).toBe(0);
  });

  it('sin las dos coordenadas no hay pin y nunca coincide', () => {
    expect(puntoDeProyecto(null, -54.9)).toBeNull();
    expect(puntoDeProyecto(-34.9, null)).toBeNull();
    expect(puntoDeProyecto(null, null)).toBeNull();
    expect(puntoDeProyecto('', '')).toBeNull();
    const r = posiblesRepetidas([co('a', 'Alfa', null, pin(null, null)), co('b', 'Beta', null, pin(null, null))]);
    expect(r.size).toBe(0);
  });

  it('vacíos no coinciden y una empresa no se marca con sí misma', () => {
    const r = posiblesRepetidas([co('a', '  ', 'sin-arroba', ['']), co('b', '', null, [''])]);
    expect(r.size).toBe(0);
  });

  it('varios motivos con la misma empresa se informan todos', () => {
    const r = posiblesRepetidas([co('a', 'Alfa', 'a@x.com'), co('b', 'alfa', 'b@x.com')]);
    expect(r.get('a')).toEqual([{ motivo: 'dominio', otraId: 'b' }, { motivo: 'nombre', otraId: 'b' }]);
  });
});
