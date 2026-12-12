// Resumen del panel global (/admin/plataforma): números de toda la plataforma,
// empresas en el límite del cupo, empresas sin consultas y los proyectos de
// cada empresa. Puro: la ruta GET /api/admin/plataforma/empresas junta las filas.
// Spec: docs/superpowers/specs/2026-12-09-plataforma-resumen-proyectos-design.md

import { waLink } from '@/lib/company-dashboard';
import { TRIAL_WARN_DAYS } from '@/lib/trial';

export const OVERVIEW_DAYS = 30;

export interface PlatformOverviewInput {
  companies: { id: string; name: string; status: string; maxProjects: number; trialEndsAt?: string | null }[];
  projects: { id: string; name: string; slug: string; published: boolean; companyId: string }[];
  /** Consultas de los últimos OVERVIEW_DAYS días. */
  leads: { project_id: string }[];
  /** Consultas en estado "nuevo" (de cualquier fecha). */
  uncontacted: { project_id: string }[];
  /** Visitas agendadas o confirmadas que todavía no pasaron. */
  upcomingVisits: { project_id: string }[];
}

export interface PlatformProjectRow {
  id: string;
  name: string;
  slug: string;
  published: boolean;
  leads: number;
  uncontacted: number;
  upcomingVisits: number;
}

export interface PlatformSummary {
  totals: {
    companies: { approved: number; pending: number; blocked: number };
    projects: number;
    published: number;
    leads: number;
    uncontacted: number;
    upcomingVisits: number;
    /** Pruebas no vencidas. */
    pruebasActivas: number;
    /** Pruebas no vencidas que vencen dentro de TRIAL_WARN_DAYS días. */
    vencenEstaSemana: number;
  };
  atLimit: { id: string; name: string; projectCount: number; maxProjects: number }[];
  quiet: { id: string; name: string; projectCount: number }[];
}

export interface PlatformOverview extends PlatformSummary {
  projectsByCompany: Record<string, PlatformProjectRow[]>;
}

function countByProject(rows: { project_id: string }[], known: Set<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (!known.has(r.project_id)) continue;
    counts.set(r.project_id, (counts.get(r.project_id) ?? 0) + 1);
  }
  return counts;
}

const sum = (counts: Map<string, number>) => [...counts.values()].reduce((a, b) => a + b, 0);

export function buildPlatformOverview(input: PlatformOverviewInput, now: Date = new Date()): PlatformOverview {
  const known = new Set(input.projects.map((p) => p.id));
  const leads = countByProject(input.leads, known);
  const uncontacted = countByProject(input.uncontacted, known);
  const upcoming = countByProject(input.upcomingVisits, known);

  const projectsByCompany: Record<string, PlatformProjectRow[]> = {};
  for (const c of input.companies) projectsByCompany[c.id] = [];
  for (const p of input.projects) {
    (projectsByCompany[p.companyId] ??= []).push({
      id: p.id,
      name: p.name,
      slug: p.slug,
      published: p.published,
      leads: leads.get(p.id) ?? 0,
      uncontacted: uncontacted.get(p.id) ?? 0,
      upcomingVisits: upcoming.get(p.id) ?? 0,
    });
  }
  for (const rows of Object.values(projectsByCompany)) {
    rows.sort((a, b) => Number(b.published) - Number(a.published) || a.name.localeCompare(b.name, 'es'));
  }

  const statusCount = { approved: 0, pending: 0, blocked: 0 };
  const atLimit: PlatformSummary['atLimit'] = [];
  const quiet: PlatformSummary['quiet'] = [];
  let pruebasActivas = 0;
  let vencenEstaSemana = 0;
  const weekMs = TRIAL_WARN_DAYS * 86_400_000;
  for (const c of input.companies) {
    if (c.status === 'trial' && c.trialEndsAt) {
      const left = Date.parse(c.trialEndsAt) - now.getTime();
      if (left > 0) {
        pruebasActivas++;
        if (left <= weekMs) vencenEstaSemana++;
      }
    }
    if (c.status === 'approved' || c.status === 'pending' || c.status === 'blocked') statusCount[c.status]++;
    if (c.status !== 'approved') continue;
    const rows = projectsByCompany[c.id] ?? [];
    if (rows.length >= c.maxProjects) atLimit.push({ id: c.id, name: c.name, projectCount: rows.length, maxProjects: c.maxProjects });
    if (rows.every((r) => r.leads === 0)) quiet.push({ id: c.id, name: c.name, projectCount: rows.length });
  }

  return {
    totals: {
      companies: statusCount,
      projects: input.projects.length,
      published: input.projects.filter((p) => p.published).length,
      leads: sum(leads),
      uncontacted: sum(uncontacted),
      upcomingVisits: sum(upcoming),
      pruebasActivas,
      vencenEstaSemana,
    },
    atLimit,
    quiet,
    projectsByCompany,
  };
}

/** Ingreso más reciente de cada empresa (null si nadie entró nunca). Ignora personas sin empresa. */
export function lastSignInByCompany(
  people: { company: { id: string } | null; lastSignInAt: string | null }[],
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const p of people) {
    if (!p.company) continue;
    const id = p.company.id;
    const cur = out[id] ?? null;
    if (!(id in out)) out[id] = null;
    if (p.lastSignInAt && (cur === null || Date.parse(p.lastSignInAt) > Date.parse(cur))) out[id] = p.lastSignInAt;
  }
  return out;
}

/** Días enteros (hacia abajo) desde `iso` hasta `now`; null si no hay fecha. */
export function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now.getTime() - t) / 86_400_000));
}

export type CompanySignal = 'inactive' | 'quiet' | 'full' | 'uncontacted';

/** Señales de una empresa para el Resumen de Plataforma (en este orden). */
export function companySignals(c: {
  status: string;
  projectCount: number;
  maxProjects: number;
  leads30: number;
  uncontacted: number;
  daysSinceLogin: number | null;
}): CompanySignal[] {
  const out: CompanySignal[] = [];
  const approved = c.status === 'approved';
  if (approved && (c.daysSinceLogin === null || c.daysSinceLogin >= OVERVIEW_DAYS)) out.push('inactive');
  if (approved && c.projectCount > 0 && c.leads30 === 0) out.push('quiet');
  if (c.maxProjects > 0 && c.projectCount >= c.maxProjects) out.push('full');
  if (c.uncontacted > 0) out.push('uncontacted');
  return out;
}

/** Cómo escribirle a una empresa: WhatsApp al teléfono de las notas; si no, mail de contacto; si no, mail de quien pidió el alta. */
export function contactLink(
  notes: { contactPhone?: string | null; contactEmail?: string | null } | null,
  requesterEmail: string | null,
): { kind: 'whatsapp' | 'mail'; href: string } | null {
  // Mismo link que el resto del panel: normaliza los números locales de AR ("11 5555-1234" → 549…).
  const wa = waLink(notes?.contactPhone);
  if (wa) return { kind: 'whatsapp', href: wa };
  const mail = (notes?.contactEmail ?? '').trim() || (requesterEmail ?? '').trim();
  return mail ? { kind: 'mail', href: `mailto:${mail}` } : null;
}
