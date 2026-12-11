import { describe, it, expect } from 'vitest';
import { afterCursor, leadCursorOf, parseLeadCursor } from './lead-cursor';

const ID = '22222222-2222-4222-8222-222222222222';

describe('lead-cursor', () => {
  it('ida y vuelta: fecha de la base (con microsegundos y zona) + id', () => {
    const at = '2026-12-09T10:00:00.123456+00:00';
    expect(parseLeadCursor(leadCursorOf({ created_at: at, id: ID }))).toEqual({ at, id: ID });
  });
  it('rechaza lo que podría romper el filtro', () => {
    for (const c of ['', 'x', `2026-12-09|${ID}`, '2026-12-09T10:00:00Z|nope', `2026-12-09T10:00:00Z),id.gt.(x|${ID}`]) {
      expect(parseLeadCursor(c)).toBeNull();
    }
  });
  it('sigue en el sentido del orden, con desempate por id', () => {
    const c = { at: '2026-12-09T10:00:00Z', id: ID };
    expect(afterCursor(c, true)).toBe(`created_at.gt."2026-12-09T10:00:00Z",and(created_at.eq."2026-12-09T10:00:00Z",id.gt.${ID})`);
    expect(afterCursor(c, false)).toBe(`created_at.lt."2026-12-09T10:00:00Z",and(created_at.eq."2026-12-09T10:00:00Z",id.lt.${ID})`);
  });
});
