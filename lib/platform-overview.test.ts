import { describe, it, expect } from 'vitest';
import { buildPlatformOverview, daysSince, lastSignInByCompany, type PlatformOverviewInput } from './platform-overview';

const company = (id: string, status: string, maxProjects: number) => ({ id, name: `Empresa ${id}`, status, maxProjects });
const project = (id: string, companyId: string, published = true) => ({
  id, name: `Proyecto ${id}`, slug: `p-${id}`, published, companyId,
});

const base: PlatformOverviewInput = {
  companies: [company('a', 'approved', 2), company('b', 'approved', 3), company('c', 'pending', 1), company('d', 'blocked', 1), company('e', 'approved', 1)],
  projects: [project('1', 'a'), project('2', 'a', false), project('3', 'b'), project('4', 'd')],
  leads: [{ project_id: '1' }, { project_id: '1' }, { project_id: '2' }, { project_id: '4' }],
  uncontacted: [{ project_id: '1' }, { project_id: '4' }],
  upcomingVisits: [{ project_id: '3' }],
};

describe('buildPlatformOverview', () => {
  it('cuenta empresas por estado y proyectos, publicados aparte', () => {
    const { totals } = buildPlatformOverview(base);
    expect(totals.companies).toEqual({ approved: 3, pending: 1, blocked: 1 });
    expect(totals.projects).toBe(4);
    expect(totals.published).toBe(3);
  });

  it('suma consultas, sin contactar y visitas de todas las empresas', () => {
    const { totals } = buildPlatformOverview(base);
    expect(totals).toMatchObject({ leads: 4, uncontacted: 2, upcomingVisits: 1 });
  });

  it('en el límite: solo aprobadas con proyectos >= cupo', () => {
    const { atLimit } = buildPlatformOverview(base);
    // a: 2/2. d está bloqueada aunque esté 1/1. e tiene 0/1.
    expect(atLimit).toEqual([{ id: 'a', name: 'Empresa a', projectCount: 2, maxProjects: 2 }]);
  });

  it('cupo 0 sin proyectos también está en el límite', () => {
    const { atLimit } = buildPlatformOverview({ ...base, companies: [company('z', 'approved', 0)], projects: [] });
    expect(atLimit).toEqual([{ id: 'z', name: 'Empresa z', projectCount: 0, maxProjects: 0 }]);
  });

  it('sin consultas: aprobadas sin ninguna consulta en el período, incluidas las sin proyectos', () => {
    const { quiet } = buildPlatformOverview(base);
    expect(quiet).toEqual([
      { id: 'b', name: 'Empresa b', projectCount: 1 },
      { id: 'e', name: 'Empresa e', projectCount: 0 },
    ]);
  });

  it('proyectos por empresa, con sus números, publicados primero y después por nombre', () => {
    const { projectsByCompany } = buildPlatformOverview(base);
    expect(projectsByCompany.a).toEqual([
      { id: '1', name: 'Proyecto 1', slug: 'p-1', published: true, leads: 2, uncontacted: 1, upcomingVisits: 0 },
      { id: '2', name: 'Proyecto 2', slug: 'p-2', published: false, leads: 1, uncontacted: 0, upcomingVisits: 0 },
    ]);
    expect(projectsByCompany.b).toEqual([
      { id: '3', name: 'Proyecto 3', slug: 'p-3', published: true, leads: 0, uncontacted: 0, upcomingVisits: 1 },
    ]);
    expect(projectsByCompany.e).toEqual([]);
  });

  it('ignora filas de proyectos que no están en la lista', () => {
    const { totals, projectsByCompany } = buildPlatformOverview({ ...base, leads: [{ project_id: 'x' }, { project_id: '3' }] });
    expect(totals.leads).toBe(1);
    expect(projectsByCompany.b[0].leads).toBe(1);
  });
});

describe('lastSignInByCompany', () => {
  it('toma el ingreso más nuevo de cada empresa', () => {
    const r = lastSignInByCompany([
      { company: { id: 'a' }, lastSignInAt: '2026-12-01T10:00:00Z' },
      { company: { id: 'a' }, lastSignInAt: '2026-12-05T10:00:00Z' },
    ]);
    expect(r).toEqual({ a: '2026-12-05T10:00:00Z' });
  });

  it('si uno nunca entró y otro sí, vale el del que entró', () => {
    const r = lastSignInByCompany([
      { company: { id: 'a' }, lastSignInAt: null },
      { company: { id: 'a' }, lastSignInAt: '2026-12-02T10:00:00Z' },
    ]);
    expect(r).toEqual({ a: '2026-12-02T10:00:00Z' });
  });

  it('empresa donde nadie entró nunca queda en null; personas sin empresa se ignoran', () => {
    const r = lastSignInByCompany([
      { company: { id: 'b' }, lastSignInAt: null },
      { company: null, lastSignInAt: '2026-12-02T10:00:00Z' },
    ]);
    expect(r).toEqual({ b: null });
  });
});

describe('daysSince', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  it('null si nunca', () => expect(daysSince(null, now)).toBeNull());
  it('hace 36 horas es 1 día', () => expect(daysSince('2026-12-09T00:00:00Z', now)).toBe(1));
  it('hace menos de un día es 0', () => expect(daysSince('2026-12-10T01:00:00Z', now)).toBe(0));
  it('hace 30 días justos es 30', () => expect(daysSince('2026-11-10T12:00:00Z', now)).toBe(30));
});
