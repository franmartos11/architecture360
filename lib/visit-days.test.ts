import { describe, it, expect } from 'vitest';
import { groupVisitsByDay } from './visit-days';

const NOW = new Date('2026-12-10T15:00:00Z');
const v = (start: string, id = start) => ({ id, start });

describe('groupVisitsByDay', () => {
  it('23:30 del 10 en Argentina (02:30Z del 11) cae en Hoy, no en Mañana', () => {
    const g = groupVisitsByDay([v('2026-12-11T02:30:00Z')], NOW);
    expect(g).toHaveLength(1);
    expect(g[0].label).toBe('Hoy');
    expect(g[0].key).toBe('2026-12-10');
  });

  it('Mañana y Ayer', () => {
    expect(groupVisitsByDay([v('2026-12-11T13:00:00Z')], NOW)[0].label).toBe('Mañana');
    expect(groupVisitsByDay([v('2026-12-09T13:00:00Z')], NOW)[0].label).toBe('Ayer');
  });

  it('otro día: fecha larga en es-AR', () => {
    const g = groupVisitsByDay([v('2026-12-12T13:00:00Z')], NOW);
    expect(g[0].label).toBe('sábado 12 de diciembre');
    expect(g[0].key).toBe('2026-12-12');
  });

  it('dos visitas del mismo día quedan juntas, en el orden recibido', () => {
    const g = groupVisitsByDay([v('2026-12-12T15:00:00Z', 'b'), v('2026-12-12T13:00:00Z', 'a'), v('2026-12-13T13:00:00Z', 'c')], NOW);
    expect(g).toHaveLength(2);
    expect(g[0].visits.map((x) => x.id)).toEqual(['b', 'a']);
  });
});
