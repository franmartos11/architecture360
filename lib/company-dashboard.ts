// Tablero de la empresa: suma lo de todos sus proyectos (consultas, visitas,
// visitantes y unidades). Puro: la ruta /api/admin/empresa/tablero junta las
// filas y esto arma los números. Spec: docs/superpowers/specs/2026-12-09-tablero-empresa-design.md

export const LEAD_STAGES = ['nuevo', 'contactado', 'negociacion', 'cerrado'] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  nuevo: 'Nuevos',
  contactado: 'Contactados',
  negociacion: 'En negociación',
  cerrado: 'Venta cerrada',
};

export interface DashboardProjectRow {
  id: string;
  name: string;
  slug: string;
  published: boolean;
  visitors: number;
  leads: number;
  uncontacted: number;
  upcomingVisits: number;
  unitsSold: number;
  unitsTotal: number;
}

export interface CompanyDashboardNumbers {
  totals: {
    leads: number;
    conversion: number | null;
    uncontacted: number;
    upcomingVisits: number;
    visitsDone: number;
    visitors: number;
    units: { total: number; available: number; reserved: number; sold: number };
    soldValue: { currency: string; amount: number }[];
  };
  funnel: Record<LeadStage, number>;
  projects: DashboardProjectRow[];
}

export interface CompanyDashboardInput {
  projects: { id: string; name: string; slug: string; published: boolean }[];
  visitorsByProject: Map<string, number>;
  /** Consultas creadas en el período. */
  leadsInRange: { project_id: string; status: string | null }[];
  /** Consultas sin contactar (status nuevo), de cualquier fecha. */
  uncontacted: { project_id: string }[];
  /** Visitas agendadas o confirmadas que todavía no terminaron. */
  upcomingVisits: { project_id: string }[];
  visitsDone: number;
  units: { projectId: string; status: string; price: number | null; currency: string | null }[];
}

const countBy = <T,>(rows: T[], key: (r: T) => string) => {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
  return m;
};

export function buildCompanyDashboard(input: CompanyDashboardInput): CompanyDashboardNumbers {
  const leadsBy = countBy(input.leadsInRange, (l) => l.project_id);
  const uncontactedBy = countBy(input.uncontacted, (l) => l.project_id);
  const upcomingBy = countBy(input.upcomingVisits, (v) => v.project_id);
  const unitsBy = countBy(input.units, (u) => u.projectId);
  const soldBy = countBy(input.units.filter((u) => u.status === 'sold'), (u) => u.projectId);

  const funnel = Object.fromEntries(LEAD_STAGES.map((s) => [s, 0])) as Record<LeadStage, number>;
  for (const l of input.leadsInRange) {
    if (l.status && (LEAD_STAGES as readonly string[]).includes(l.status)) funnel[l.status as LeadStage] += 1;
  }

  const soldValue = new Map<string, number>();
  for (const u of input.units) {
    if (u.status !== 'sold' || u.price === null || !Number.isFinite(Number(u.price))) continue;
    const currency = u.currency || 'USD';
    soldValue.set(currency, (soldValue.get(currency) ?? 0) + Number(u.price));
  }

  const projects = input.projects.map((p) => ({
    ...p,
    visitors: input.visitorsByProject.get(p.id) ?? 0,
    leads: leadsBy.get(p.id) ?? 0,
    uncontacted: uncontactedBy.get(p.id) ?? 0,
    upcomingVisits: upcomingBy.get(p.id) ?? 0,
    unitsSold: soldBy.get(p.id) ?? 0,
    unitsTotal: unitsBy.get(p.id) ?? 0,
  }));

  const visitors = projects.reduce((n, p) => n + p.visitors, 0);
  const leads = input.leadsInRange.length;

  return {
    totals: {
      leads,
      conversion: visitors > 0 ? leads / visitors : null,
      uncontacted: input.uncontacted.length,
      upcomingVisits: input.upcomingVisits.length,
      visitsDone: input.visitsDone,
      visitors,
      units: {
        total: input.units.length,
        available: input.units.filter((u) => u.status === 'available').length,
        reserved: input.units.filter((u) => u.status === 'reserved').length,
        sold: input.units.filter((u) => u.status === 'sold').length,
      },
      soldValue: [...soldValue.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount })),
    },
    funnel,
    projects,
  };
}
