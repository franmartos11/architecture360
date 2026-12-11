import { describe, it, expect } from 'vitest';
import { filterPeople, countPeople, parsePersonFilter, supportDurationMinutes, type PersonLike } from './platform-people';

const p = (id: string, email: string | null, name: string | null, company: PersonLike['company']): PersonLike & { id: string } => ({
  id, email, displayName: name, createdAt: '2026-11-01T12:00:00Z', lastSignInAt: null, company,
});
const people = [
  p('1', 'ana@x.com', 'Ana Gil', { id: 'c1', name: 'Alfa', role: 'administrador' }),
  p('2', 'beto@x.com', null, { id: 'c1', name: 'Alfa', role: 'editor' }),
  p('3', 'cris@x.com', 'Cristina', null),
  p('4', null, 'Sin mail', null),
];

describe('filterPeople', () => {
  it('todas', () => expect(filterPeople(people, 'todas', '').map((x) => x.id)).toEqual(['1', '2', '3', '4']));
  it('sin empresa', () => expect(filterPeople(people, 'sin-empresa', '').map((x) => x.id)).toEqual(['3', '4']));
  it('por rol', () => {
    expect(filterPeople(people, 'administradores', '').map((x) => x.id)).toEqual(['1']);
    expect(filterPeople(people, 'editores', '').map((x) => x.id)).toEqual(['2']);
  });
  it('busca por mail o nombre sin importar mayúsculas ni espacios', () => {
    expect(filterPeople(people, 'todas', '  CRIS ').map((x) => x.id)).toEqual(['3']);
    expect(filterPeople(people, 'todas', 'gil').map((x) => x.id)).toEqual(['1']);
  });
  it('combina filtro y búsqueda', () => expect(filterPeople(people, 'sin-empresa', 'ana')).toEqual([]));
});

describe('countPeople', () => {
  it('cuenta las sin empresa', () => expect(countPeople(people).sinEmpresa).toBe(2));
});

describe('parsePersonFilter', () => {
  it('acepta los valores válidos y cae en todas', () => {
    expect(parsePersonFilter('sin-empresa')).toBe('sin-empresa');
    expect(parsePersonFilter('x')).toBe('todas');
    expect(parsePersonFilter(null)).toBe('todas');
  });
});

describe('supportDurationMinutes', () => {
  const s = '2026-12-10T10:00:00Z';
  const exp = '2026-12-10T12:00:00Z';
  it('sesión cerrada antes: hasta que salió', () => expect(supportDurationMinutes(s, exp, '2026-12-10T10:30:00Z', new Date('2026-12-11T00:00:00Z'))).toBe(30));
  it('vencida sin cerrar: las 2 h', () => expect(supportDurationMinutes(s, exp, null, new Date('2026-12-11T00:00:00Z'))).toBe(120));
  it('en curso: hasta ahora', () => expect(supportDurationMinutes(s, exp, null, new Date('2026-12-10T10:45:00Z'))).toBe(45));
  it('cerrada después de vencer: tope en el vencimiento', () => expect(supportDurationMinutes(s, exp, '2026-12-10T15:00:00Z', new Date('2026-12-11T00:00:00Z'))).toBe(120));
});
