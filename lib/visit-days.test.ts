import { describe, it, expect } from 'vitest';
import { groupVisitsByDay, weekDays, dayLayout, mondayOf, weekOf, visitasQuery } from './visit-days';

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

describe('weekDays', () => {
  it('7 días de lunes a domingo con etiqueta corta', () => {
    const d = weekDays('2026-12-07', 'America/Argentina/Buenos_Aires');
    expect(d).toHaveLength(7);
    expect(d[0]).toEqual({ date: '2026-12-07', label: 'lun 7' });
    expect(d[6]).toEqual({ date: '2026-12-13', label: 'dom 13' });
  });

  it('cruza el fin de mes', () => {
    const d = weekDays('2026-11-30', 'America/Argentina/Buenos_Aires');
    expect(d.map((x) => x.date)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(d[1].label).toBe('mar 1');
    expect(d[2].label).toBe('mié 2');
  });
});

describe('mondayOf', () => {
  it('devuelve el lunes de cualquier día de la semana', () => {
    expect(mondayOf('2026-12-10')).toBe('2026-12-07');
    expect(mondayOf('2026-12-13')).toBe('2026-12-07');
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
    expect(mondayOf('2026-12-01')).toBe('2026-11-30');
  });
});

describe('dayLayout', () => {
  // 13:00Z = 10:00 en Argentina
  const vis = (id: string, start: string, end: string) => ({ id, start, end });
  it('posiciona por hora de Argentina: 10:00 está 1 fila (44 px) bajo las 9:00', () => {
    const [a] = dayLayout([vis('a', '2026-12-11T13:00:00Z', '2026-12-11T14:00:00Z')]);
    expect(a.top).toBe(44);
    expect(a.height).toBe(44);
    expect([a.col, a.cols]).toEqual([0, 1]);
  });
  it('las que se pisan quedan una al lado de la otra; las que no, a ancho completo', () => {
    const out = dayLayout([
      vis('a', '2026-12-11T13:00:00Z', '2026-12-11T14:00:00Z'),
      vis('b', '2026-12-11T13:30:00Z', '2026-12-11T14:30:00Z'),
      vis('c', '2026-12-11T16:00:00Z', '2026-12-11T16:30:00Z'),
    ]);
    expect(out.map((x) => [x.col, x.cols])).toEqual([[0, 2], [1, 2], [0, 1]]);
  });
  it('antes de las 9 va a la primera fila y después de las 19 a la última: nunca se oculta', () => {
    const [early, late] = dayLayout([
      vis('e', '2026-12-11T10:00:00Z', '2026-12-11T10:30:00Z'), // 07:00
      vis('l', '2026-12-12T00:30:00Z', '2026-12-12T01:00:00Z'), // 21:30 del 11
    ]);
    expect(early.top).toBe(0);
    expect(early.outside).toBe(true);
    expect(late.top + late.height).toBeLessThanOrEqual(11 * 44);
    expect(late.outside).toBe(true);
  });
  it('dentro de la grilla no se marca como fuera de horario', () => {
    expect(dayLayout([vis('a', '2026-12-11T13:00:00Z', '2026-12-11T13:30:00Z')])[0].outside).toBe(false);
  });
});

describe('weekOf / visitasQuery (lo mismo en la página del servidor y en la vista)', () => {
  it('?semana= válida: el lunes de esa semana; ausente o inválida: el de hoy', () => {
    expect(weekOf('2026-12-17', '2026-12-10')).toBe('2026-12-14');
    expect(weekOf(null, '2026-12-10')).toBe('2026-12-07');
    expect(weekOf('cualquiera', '2026-12-10')).toBe('2026-12-07');
    expect(weekOf('2026-02-30', '2026-12-10')).toBe('2026-12-07');
  });
  it('semana: desde/hasta de lunes a domingo; lista: when; el proyecto si hay', () => {
    expect(visitasQuery({ vista: 'semana', monday: '2026-12-07', when: 'proximas', project: '' }).toString()).toBe('desde=2026-12-07&hasta=2026-12-13');
    expect(visitasQuery({ vista: 'lista', monday: '2026-12-07', when: 'pasadas', project: 'p1' }).toString()).toBe('when=pasadas&project=p1');
  });
});
