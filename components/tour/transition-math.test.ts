import { describe, it, expect } from 'vitest';
import {
  normalizeYaw, shortestYawTarget, easeInOutCubic, smoothstep, planKeyFor, arrivalView,
  PREVIEW_SWAP_MS, LOADING_HINT_MS, REDUCED_FADE_MS, PREVIEW_BLUR_PX, NEIGHBOR_MAX, MAX_FOV, WIDE_MAX_FOV,
} from './transition-math';
import type { TourNode } from '@/types';
import type { MiniMapModel } from '@/lib/tour-minimap';

const deg = (d: number) => (d * Math.PI) / 180;

describe('constantes del diseño', () => {
  it('valores del spec', () => {
    expect([PREVIEW_SWAP_MS, LOADING_HINT_MS, REDUCED_FADE_MS, PREVIEW_BLUR_PX, NEIGHBOR_MAX]).toEqual([300, 2500, 1000, 6, 3]);
    expect(MAX_FOV).toBeCloseTo(deg(100));
    expect(WIDE_MAX_FOV).toBeGreaterThan(MAX_FOV);
  });
});

describe('smoothstep', () => {
  it('empieza en 0, termina en 1 y nunca retrocede', () => {
    expect(smoothstep(0)).toBe(0);
    expect(smoothstep(1)).toBe(1);
    let prev = -1;
    for (let t = 0; t <= 1.0001; t += 0.05) { expect(smoothstep(t)).toBeGreaterThanOrEqual(prev); prev = smoothstep(t); }
  });
});

describe('normalizeYaw', () => {
  it('deja en (−π, π]', () => {
    expect(normalizeYaw(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(normalizeYaw(-Math.PI)).toBeCloseTo(Math.PI);
    expect(normalizeYaw(deg(370))).toBeCloseTo(deg(10));
  });
});

describe('shortestYawTarget', () => {
  it('cruza ±π por el lado corto', () => {
    expect(shortestYawTarget(3.0, -3.0)).toBeCloseTo(-3.0 + 2 * Math.PI);
    expect(shortestYawTarget(-3.0, 3.0)).toBeCloseTo(3.0 - 2 * Math.PI);
  });
  it('sin cruce, igual', () => expect(shortestYawTarget(0.2, 1.0)).toBeCloseTo(1.0));
  it('nunca más de π de distancia', () => {
    for (const [a, b] of [[0, deg(200)], [deg(170), deg(-170)], [deg(-90), deg(95)]]) {
      expect(Math.abs(shortestYawTarget(a, b) - a)).toBeLessThanOrEqual(Math.PI + 1e-9);
    }
  });
});

describe('easeInOutCubic', () => {
  it('extremos y mitad', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
  });
});

describe('planKeyFor', () => {
  const model: MiniMapModel = {
    floors: [],
    nodes: { 'cap::a': { floorKey: 'base', roomId: 'r', roomName: 'R', index: 0, count: 1, label: null }, b: { floorKey: 'alta', roomId: 'r', roomName: 'R', index: 0, count: 1, label: null } },
  };
  it('capítulo + planta', () => expect(planKeyFor('cap::a', model)).toBe('cap|base'));
  it('sin capítulo', () => expect(planKeyFor('b', model)).toBe('|alta'));
  it('sin datos en el minimapa → null', () => {
    expect(planKeyFor('cap::z', model)).toBeNull();
    expect(planKeyFor('cap::a', null)).toBeNull();
  });
});

describe('arrivalView', () => {
  const node = (heading?: number): TourNode => ({ id: 'n', name: 'n', imageUrl: 'u', planPoint: heading == null ? undefined : { x: 0, y: 0, heading } });
  it('targetYaw/targetPitch del admin mandan', () => {
    expect(arrivalView({ hotspot: { yaw: 0, pitch: 0, targetNodeId: 't', targetYaw: 1, targetPitch: 0.2 }, from: node(0), to: node(0), samePlan: true }))
      .toEqual({ yaw: 1, pitch: 0.2 });
  });
  it('solo targetYaw: pitch 0', () => {
    expect(arrivalView({ hotspot: { yaw: 0, pitch: 0, targetNodeId: 't', targetYaw: 1 }, from: node(), to: node(), samePlan: false }))
      .toEqual({ yaw: 1, pitch: 0 });
  });
  it('mismo plano y las dos calibradas: rumbo del viaje menos la dirección del destino', () => {
    // S apunta al norte (0°), la flecha está 90° a la derecha → rumbo 90°; T tiene heading 45° → llega mirando a 45°.
    const v = arrivalView({ hotspot: { yaw: deg(90), pitch: 0.3, targetNodeId: 't' }, from: node(0), to: node(45), samePlan: true });
    expect(v!.yaw).toBeCloseTo(deg(45));
    expect(v!.pitch).toBe(0);
  });
  it('normaliza el resultado', () => {
    const v = arrivalView({ hotspot: { yaw: deg(170), pitch: 0, targetNodeId: 't' }, from: node(90), to: node(-90), samePlan: true });
    expect(v!.yaw).toBeCloseTo(normalizeYaw(deg(170 + 90 + 90)));
  });
  it('sin dirección calibrada pero con flecha de vuelta: de espaldas a ella (se sigue mirando hacia donde se iba)', () => {
    const to: TourNode = { ...node(), id: 't', linkHotspots: [{ yaw: deg(30), pitch: 0.4, targetNodeId: 'n' }] };
    const v = arrivalView({ hotspot: { yaw: 0, pitch: 0, targetNodeId: 't' }, from: node(), to, samePlan: false });
    expect(v!.yaw).toBeCloseTo(normalizeYaw(deg(30) + Math.PI));
    expect(v!.pitch).toBe(0);
  });
  it('las direcciones calibradas mandan sobre la flecha de vuelta', () => {
    const to: TourNode = { ...node(45), id: 't', linkHotspots: [{ yaw: deg(30), pitch: 0, targetNodeId: 'n' }] };
    const v = arrivalView({ hotspot: { yaw: deg(90), pitch: 0, targetNodeId: 't' }, from: node(0), to, samePlan: true });
    expect(v!.yaw).toBeCloseTo(deg(45));
  });
  it('otro plano → null (se usa el initialView)', () => {
    expect(arrivalView({ hotspot: { yaw: 0, pitch: 0, targetNodeId: 't' }, from: node(0), to: node(0), samePlan: false })).toBeNull();
  });
  it('sin dirección en alguna → null', () => {
    expect(arrivalView({ hotspot: { yaw: 0, pitch: 0, targetNodeId: 't' }, from: node(), to: node(0), samePlan: true })).toBeNull();
  });
  it('sin flecha (salto directo) → null', () => {
    expect(arrivalView({ hotspot: null, from: node(0), to: node(0), samePlan: true })).toBeNull();
  });
});
