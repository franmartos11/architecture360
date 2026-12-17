import { describe, it, expect } from 'vitest';
import { planLegs } from './tour-path';
import type { TourData, TourNode } from '@/types';

// A → B → C → D → E, en línea. Cada flecha a yaw = índice.
const ids = ['A', 'B', 'C', 'D', 'E'];
const line = (extra: Partial<Record<string, TourNode['linkHotspots']>> = {}): TourData => ({
  initialNodeId: 'A',
  nodes: ids.map((id, i) => ({
    id, name: id, imageUrl: `${id}.jpg`,
    linkHotspots: extra[id] ?? (i + 1 < ids.length ? [{ yaw: i, pitch: 0, targetNodeId: ids[i + 1] }] : []),
  })),
});

describe('planLegs', () => {
  it('vecina (hay flecha directa): un tramo con esa flecha → transición animada', () => {
    const legs = planLegs(line(), 'B', 'C', { reducedMotion: false });
    expect(legs).toEqual([{ toNodeId: 'C', via: { yaw: 1, pitch: 0 }, hotspot: { yaw: 1, pitch: 0, targetNodeId: 'C' } }]);
  });
  it('a más de una flecha: directo, sin caminar por las intermedias (cambio simple)', () => {
    expect(planLegs(line(), 'A', 'C', { reducedMotion: false })).toEqual([{ toNodeId: 'C', via: null, hotspot: null }]);
    expect(planLegs(line(), 'A', 'E', { reducedMotion: false })).toEqual([{ toNodeId: 'E', via: null, hotspot: null }]);
  });
  it('sin flecha de ida (solo de vuelta): directo', () => {
    expect(planLegs(line(), 'C', 'B', { reducedMotion: false })).toEqual([{ toNodeId: 'B', via: null, hotspot: null }]);
  });
  it('movimiento reducido → directo aun siendo vecina', () => {
    expect(planLegs(line(), 'A', 'B', { reducedMotion: true })).toEqual([{ toNodeId: 'B', via: null, hotspot: null }]);
  });
});
