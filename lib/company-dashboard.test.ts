import { describe, it, expect } from 'vitest';
import { buildCompanyDashboard } from './company-dashboard';

const projects = [
  { id: 'p1', name: 'Torre I', slug: 'torre-i', published: true },
  { id: 'p2', name: 'Duplex', slug: 'duplex', published: false },
];

describe('buildCompanyDashboard', () => {
  it('suma por empresa y por proyecto', () => {
    const d = buildCompanyDashboard({
      projects,
      visitorsByProject: new Map([['p1', 100], ['p2', 50]]),
      leadsInRange: [
        { project_id: 'p1', status: 'nuevo' },
        { project_id: 'p1', status: 'contactado' },
        { project_id: 'p1', status: 'cerrado' },
        { project_id: 'p2', status: 'negociacion' },
        { project_id: 'p2', status: 'raro' },
      ],
      uncontacted: [{ project_id: 'p1' }, { project_id: 'p1' }, { project_id: 'p2' }],
      upcomingVisits: [{ project_id: 'p2' }],
      visitsDone: 4,
      units: [
        { projectId: 'p1', status: 'sold', price: 100000, currency: 'USD' },
        { projectId: 'p1', status: 'sold', price: 50000, currency: 'USD' },
        { projectId: 'p1', status: 'reserved', price: 70000, currency: 'USD' },
        { projectId: 'p2', status: 'sold', price: 9000000, currency: 'ARS' },
        { projectId: 'p2', status: 'sold', price: null, currency: 'USD' },
        { projectId: 'p2', status: 'available', price: 1, currency: 'USD' },
      ],
    });

    expect(d.totals).toEqual({
      leads: 5,
      conversion: 5 / 150,
      uncontacted: 3,
      upcomingVisits: 1,
      visitsDone: 4,
      visitors: 150,
      units: { total: 6, available: 1, reserved: 1, sold: 4 },
      soldValue: [{ currency: 'ARS', amount: 9000000 }, { currency: 'USD', amount: 150000 }],
    });
    expect(d.funnel).toEqual({ nuevo: 1, contactado: 1, negociacion: 1, cerrado: 1 });
    expect(d.projects).toEqual([
      { id: 'p1', name: 'Torre I', slug: 'torre-i', published: true, visitors: 100, leads: 3, uncontacted: 2, upcomingVisits: 0, unitsSold: 2, unitsTotal: 3 },
      { id: 'p2', name: 'Duplex', slug: 'duplex', published: false, visitors: 50, leads: 2, uncontacted: 1, upcomingVisits: 1, unitsSold: 2, unitsTotal: 3 },
    ]);
  });

  it('sin visitantes la conversión es null y sin datos todo en cero', () => {
    const d = buildCompanyDashboard({
      projects,
      visitorsByProject: new Map(),
      leadsInRange: [],
      uncontacted: [],
      upcomingVisits: [],
      visitsDone: 0,
      units: [],
    });
    expect(d.totals.conversion).toBeNull();
    expect(d.totals.leads).toBe(0);
    expect(d.totals.soldValue).toEqual([]);
    expect(d.projects[0]).toMatchObject({ visitors: 0, leads: 0, unitsTotal: 0 });
  });
});
