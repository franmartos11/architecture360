import { describe, it, expect } from 'vitest';
import { buildPlatformOverview, companySignals, contactLink, daysSince, lastSignInByCompany, type PlatformOverviewInput } from './platform-overview';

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

  it('pruebas: cuenta aparte las vigentes y las que vencen en 7 días; las vencidas no cuentan', () => {
    const now = new Date('2026-12-12T12:00:00Z');
    const trial = (id: string, trialEndsAt: string | null) => ({ ...company(id, 'trial', 1), trialEndsAt });
    const { totals } = buildPlatformOverview({
      ...base,
      companies: [
        trial('t1', '2026-12-15T12:00:00Z'), // vence en 3 días
        trial('t2', '2027-01-05T12:00:00Z'), // vence en 24 días
        trial('t3', '2026-12-19T12:00:00Z'), // justo 7 días
        trial('t4', '2026-12-01T12:00:00Z'), // vencida
        trial('t5', null),
        company('a', 'approved', 2),
      ],
      projects: [],
    }, now);
    expect(totals).toMatchObject({ pruebasActivas: 3, vencenEstaSemana: 2 });
    expect(totals.companies).toEqual({ approved: 1, pending: 0, blocked: 0 });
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

describe('companySignals', () => {
  const base = { status: 'approved', projectCount: 1, maxProjects: 3, leads30: 2, uncontacted: 0, daysSinceLogin: 3 };
  it('empresa sana: sin señales', () => {
    expect(companySignals(base)).toEqual([]);
  });
  it('inactive: aprobada que nunca entró o hace 30 días o más', () => {
    expect(companySignals({ ...base, daysSinceLogin: null })).toContain('inactive');
    expect(companySignals({ ...base, daysSinceLogin: 30 })).toContain('inactive');
    expect(companySignals({ ...base, daysSinceLogin: 29 })).not.toContain('inactive');
  });
  it('inactive y quiet no aplican a pendientes o bloqueadas', () => {
    const s = companySignals({ ...base, status: 'pending', daysSinceLogin: null, leads30: 0 });
    expect(s).not.toContain('inactive');
    expect(s).not.toContain('quiet');
  });
  it('una prueba (vigente o vencida) nunca es inactiva ni sin consultas', () => {
    expect(companySignals({ status: 'trial', projectCount: 1, maxProjects: 5, leads30: 0, uncontacted: 0, daysSinceLogin: null })).toEqual([]);
    expect(companySignals({ status: 'trial', projectCount: 1, maxProjects: 5, leads30: 0, uncontacted: 0, daysSinceLogin: 90 })).toEqual([]);
  });
  it('quiet: aprobada con proyectos y 0 consultas; sin proyectos no', () => {
    expect(companySignals({ ...base, leads30: 0 })).toContain('quiet');
    expect(companySignals({ ...base, leads30: 0, projectCount: 0 })).not.toContain('quiet');
  });
  it('full: proyectos >= cupo (y cupo mayor a 0)', () => {
    expect(companySignals({ ...base, projectCount: 3 })).toContain('full');
    expect(companySignals({ ...base, projectCount: 4 })).toContain('full');
    expect(companySignals({ ...base, projectCount: 2 })).not.toContain('full');
  });
  it('full: un cupo de 0 no cuenta como lleno', () => {
    expect(companySignals({ ...base, projectCount: 0, maxProjects: 0 })).not.toContain('full');
    expect(companySignals({ ...base, projectCount: 1, maxProjects: 0 })).not.toContain('full');
  });
  it('uncontacted: más de 0 sin contactar', () => {
    expect(companySignals({ ...base, uncontacted: 1 })).toContain('uncontacted');
  });
  it('mantiene el orden inactive, quiet, full, uncontacted', () => {
    expect(companySignals({ ...base, daysSinceLogin: null, leads30: 0, projectCount: 3, uncontacted: 2 })).toEqual(['inactive', 'quiet', 'full', 'uncontacted']);
  });
});

describe('contactLink', () => {
  it('teléfono con espacios y +54: deja solo los dígitos', () => {
    expect(contactLink({ contactPhone: '+54 9 11 5555-1234' }, null)).toEqual({ kind: 'whatsapp', href: 'https://wa.me/5491155551234' });
  });
  it('número local de AR ("11 5555-1234"): lo normaliza con el 549 adelante', () => {
    expect(contactLink({ contactPhone: '11 5555-1234' }, null)).toEqual({ kind: 'whatsapp', href: 'https://wa.me/5491155551234' });
  });
  it('el teléfono gana sobre los mails', () => {
    expect(contactLink({ contactPhone: '1155551234', contactEmail: 'a@b.com' }, 'c@d.com')?.kind).toBe('whatsapp');
  });
  it('sin teléfono: mail de contacto, y si no, el de quien pidió el alta', () => {
    expect(contactLink({ contactEmail: ' a@b.com ' }, 'c@d.com')).toEqual({ kind: 'mail', href: 'mailto:a@b.com' });
    expect(contactLink({ contactPhone: '', contactEmail: '' }, 'c@d.com')).toEqual({ kind: 'mail', href: 'mailto:c@d.com' });
    expect(contactLink(null, 'c@d.com')).toEqual({ kind: 'mail', href: 'mailto:c@d.com' });
  });
  it('un teléfono sin dígitos se ignora', () => {
    expect(contactLink({ contactPhone: 'sin dato' }, 'c@d.com')?.kind).toBe('mail');
  });
  it('sin datos: null', () => {
    expect(contactLink(null, null)).toBeNull();
    expect(contactLink({}, '')).toBeNull();
  });
});
