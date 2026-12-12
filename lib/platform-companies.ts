import { companySignals, type CompanySignal } from './platform-overview';

export type Estado = 'activas' | 'pendientes' | 'bloqueadas' | 'prueba';
export const ESTADOS: Estado[] = ['activas', 'pendientes', 'bloqueadas', 'prueba'];
const SENALES: CompanySignal[] = ['inactive', 'quiet', 'full', 'uncontacted'];

export const parseEstado = (v: string | null | undefined): Estado | null => (ESTADOS as string[]).includes(v ?? '') ? (v as Estado) : null;
export const parseSenal = (v: string | null | undefined): CompanySignal | null => (SENALES as string[]).includes(v ?? '') ? (v as CompanySignal) : null;

export function companyEstado(status: string): Estado {
  return status === 'pending' ? 'pendientes' : status === 'blocked' ? 'bloqueadas' : status === 'trial' ? 'prueba' : 'activas';
}

export interface CompanyListRow {
  id: string;
  name: string;
  status: string;
  signals: CompanySignal[];
}

export function countByEstado(rows: { status: string }[]): Record<Estado, number> {
  const out: Record<Estado, number> = { activas: 0, pendientes: 0, bloqueadas: 0, prueba: 0 };
  for (const r of rows) out[companyEstado(r.status)]++;
  return out;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Empresas de la lista: por estado, señal y nombre (sin tildes ni mayúsculas), ordenadas por nombre. */
export function filterCompanies<T extends CompanyListRow>(rows: T[], f: { estado: Estado; senal?: CompanySignal | null; q?: string }): T[] {
  const q = norm(f.q ?? '');
  return rows
    .filter((r) => companyEstado(r.status) === f.estado)
    .filter((r) => !f.senal || r.signals.includes(f.senal))
    .filter((r) => !q || norm(r.name).includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export interface CompanyRowInput {
  id: string;
  name: string;
  status: string;
  projectCount: number;
  maxProjects: number;
  projects: { leads: number; uncontacted: number }[];
}

/**
 * Una fila por empresa con consultas, sin contactar, días sin entrar y señales.
 * `daysSinceLogin` null = todavía no se sabe el último ingreso: no se marca "sin ingresar".
 */
export function buildCompanyRows<C extends CompanyRowInput>(
  companies: C[],
  daysSinceLogin: ((companyId: string) => number | null) | null,
) {
  return companies.map((company) => {
    const leads30 = company.projects.reduce((n, p) => n + p.leads, 0);
    const uncontacted = company.projects.reduce((n, p) => n + p.uncontacted, 0);
    const days = daysSinceLogin ? daysSinceLogin(company.id) : null;
    const signals = companySignals({
      status: company.status,
      projectCount: company.projectCount,
      maxProjects: company.maxProjects,
      leads30,
      uncontacted,
      daysSinceLogin: daysSinceLogin ? days : 0,
    });
    return { id: company.id, name: company.name, status: company.status, company, leads30, uncontacted, days, signals };
  });
}
