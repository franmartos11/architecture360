import { normalizarTelefono } from '@/lib/whatsapp-bot/reglas';
import { isSiteSource, sourceLabel } from '@/lib/lead-sources';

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

/** La etapa de UNA consulta (chip de la tarjeta, botones del detalle); LEAD_STAGE_LABELS es para las pestañas. */
export const LEAD_STAGE_LABEL_ONE: Record<LeadStage, string> = {
  nuevo: 'Nuevo',
  contactado: 'Contactado',
  negociacion: 'En negociación',
  cerrado: 'Venta cerrada',
};

/**
 * En Consultas la etapa nuevo se llama "Sin responder" en todos lados (pestaña,
 * chip, botones del detalle y título): es lo que le importa a quien atiende.
 */
export const SIN_RESPONDER = 'Sin responder';
/** La etapa de una consulta en Consultas (nuevo → "Sin responder"). */
export const consultaStageLabel = (s: string): string => (s === 'nuevo' ? SIN_RESPONDER : (LEAD_STAGE_LABEL_ONE as Record<string, string>)[s] ?? s);
/** La pestaña de una etapa en Consultas (nuevo → "Sin responder"; "Negociación", corto, para que entren en dos renglones). */
export const consultaStageTab = (s: LeadStage): string => (s === 'nuevo' ? SIN_RESPONDER : s === 'negociacion' ? 'Negociación' : LEAD_STAGE_LABELS[s]);

export type FunnelKey = 'leads' | 'contacted' | 'negotiation' | 'closed';
export interface FunnelStep {
  key: FunnelKey;
  label: string;
  count: number;
  /** Porcentaje del primer paso (consultas), entero. 0 si no hay consultas. */
  pct: number;
}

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
    /** Consultas del período que llegaron desde el sitio (chat o formulario). */
    fromSite: number;
    units: { total: number; available: number; reserved: number; sold: number };
    soldValue: { currency: string; amount: number }[];
  };
  funnel: FunnelStep[];
  projects: DashboardProjectRow[];
}

export interface CompanyDashboardInput {
  projects: { id: string; name: string; slug: string; published: boolean }[];
  visitorsByProject: Map<string, number>;
  /** Consultas creadas en el período. */
  leadsInRange: { project_id: string; status: string | null; source?: string | null }[];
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

const STAGE_RANK: Record<string, number> = { nuevo: 0, contactado: 1, negociacion: 2, cerrado: 3 };

/**
 * Embudo de la consulta a la venta. Cada paso cuenta las consultas que llegaron
 * hasta ahí o más lejos. Empieza en las consultas y no en los visitantes del
 * sitio: las de WhatsApp o cargadas a mano no pasan por el sitio, y el paso
 * podía dar más del 100 %.
 */
export function buildFunnel(leadsInRange: { status: string | null }[]): FunnelStep[] {
  const reached = (rank: number) => leadsInRange.filter((l) => l.status !== null && (STAGE_RANK[l.status] ?? -1) >= rank).length;
  const raw: { key: FunnelKey; label: string; count: number }[] = [
    { key: 'leads', label: 'Consultas', count: leadsInRange.length },
    { key: 'contacted', label: 'Contactadas', count: reached(1) },
    { key: 'negotiation', label: 'En negociación', count: reached(2) },
    { key: 'closed', label: 'Venta cerrada', count: reached(3) },
  ];
  const first = raw[0].count;
  return raw.map((s) => ({ ...s, pct: first > 0 ? Math.round((s.count / first) * 100) : 0 }));
}

export interface InventorySummary {
  total: number;
  available: number;
  reserved: number;
  sold: number;
  soldValue: { currency: string; amount: number }[];
}

export function summarizeInventory(units: CompanyDashboardInput['units']): InventorySummary {
  const soldValue = new Map<string, number>();
  for (const u of units) {
    if (u.status !== 'sold' || u.price === null || !Number.isFinite(Number(u.price))) continue;
    const currency = u.currency || 'USD';
    soldValue.set(currency, (soldValue.get(currency) ?? 0) + Number(u.price));
  }
  const n = (status: string) => units.filter((u) => u.status === status).length;
  return {
    total: units.length,
    available: n('available'),
    reserved: n('reserved'),
    sold: n('sold'),
    soldValue: [...soldValue.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount })),
  };
}

/** Cambio contra el período anterior: "+20 %", "−15 %", "igual"; sin base (antes 0), null. */
export function cambioPct(ahora: number, antes: number): { text: string; tone: 'up' | 'down' | 'same' } | null {
  if (antes === 0) return ahora === 0 ? { text: 'igual', tone: 'same' } : null;
  const pct = Math.round(((ahora - antes) / antes) * 100);
  if (pct === 0) return { text: 'igual', tone: 'same' };
  return pct > 0 ? { text: `+${pct} %`, tone: 'up' } : { text: `−${Math.abs(pct)} %`, tone: 'down' };
}

export const SIN_ORIGEN = 'Sin origen';
export interface OrigenCount { label: string; count: number }

/**
 * Consultas por origen (leads.source en palabras, lib/lead-sources). Dos códigos
 * con el mismo nombre (sitio / web) suman juntos. De más a menos; "Sin origen"
 * siempre al final.
 */
export function countOrigins(leads: { source: string | null }[]): OrigenCount[] {
  const by = countBy(leads, (l) => sourceLabel(l.source) ?? SIN_ORIGEN);
  return [...by.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => Number(a.label === SIN_ORIGEN) - Number(b.label === SIN_ORIGEN) || b.count - a.count || a.label.localeCompare(b.label, 'es'));
}

const AR_TZ = 'America/Argentina/Buenos_Aires';
const AR_OFFSET = '-03:00'; // Argentina no tiene horario de verano.
const WEEKDAY_INDEX: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

const shiftDay = (key: string, days: number) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Semana de lunes 00:00 a domingo 23:59:59.999 (hora Argentina) que contiene a `now`. */
export function weekBounds(now: Date): { start: string; end: string; days: string[]; today: string } {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: AR_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: AR_TZ, weekday: 'short' }).format(now);
  const monday = shiftDay(today, -(WEEKDAY_INDEX[weekday] ?? 0));
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(monday, i));
  return {
    start: new Date(`${monday}T00:00:00.000${AR_OFFSET}`).toISOString(),
    end: new Date(`${days[6]}T23:59:59.999${AR_OFFSET}`).toISOString(),
    days,
    today,
  };
}

/** Desde cuántos días sin respuesta una consulta nueva se marca en rojo (Consultas y Tablero). */
export const UNANSWERED_ALERT_DAYS = 7;

/**
 * "Para hacer" del Tablero: junta las consultas con el próximo paso vencido y
 * las más viejas sin responder, sin repetir, hasta `limit`. Ninguna lista tapa
 * a la otra: cada una tiene al menos la mitad si le alcanza, y lo que una no
 * usa lo completa la otra. Primero las vencidas.
 */
export function mergeAttention<T extends { id: string }>(overdue: T[], oldest: T[], limit: number): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  const add = (x: T) => {
    if (out.length >= limit || seen.has(x.id)) return;
    seen.add(x.id);
    out.push(x);
  };
  const overdueShare = Math.min(overdue.length, Math.max(Math.ceil(limit / 2), limit - oldest.length));
  overdue.slice(0, overdueShare).forEach(add);
  oldest.forEach(add);
  overdue.slice(overdueShare).forEach(add);
  return out;
}

/** Días enteros desde que se creó la consulta hasta `now` (nunca negativo). */
export function leadAgeDays(createdAt: string, now: Date): number {
  const ms = now.getTime() - new Date(createdAt).getTime();
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 86_400_000) : 0;
}

/** Link de WhatsApp. Usa el normalizador del bot (agrega 549 a los argentinos sin código de país); null si no hay un número válido. */
export function waLink(phone: string | null | undefined): string | null {
  const digits = normalizarTelefono(phone);
  return digits ? `https://wa.me/${digits}` : null;
}

export function buildCompanyDashboard(input: CompanyDashboardInput): CompanyDashboardNumbers {
  const leadsBy = countBy(input.leadsInRange, (l) => l.project_id);
  const uncontactedBy = countBy(input.uncontacted, (l) => l.project_id);
  const upcomingBy = countBy(input.upcomingVisits, (v) => v.project_id);
  const unitsBy = countBy(input.units, (u) => u.projectId);
  const soldBy = countBy(input.units.filter((u) => u.status === 'sold'), (u) => u.projectId);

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
  const inventory = summarizeInventory(input.units);

  return {
    totals: {
      leads,
      conversion: visitors > 0 ? leads / visitors : null,
      uncontacted: input.uncontacted.length,
      upcomingVisits: input.upcomingVisits.length,
      visitsDone: input.visitsDone,
      visitors,
      fromSite: input.leadsInRange.filter((l) => isSiteSource(l.source)).length,
      units: { total: inventory.total, available: inventory.available, reserved: inventory.reserved, sold: inventory.sold },
      soldValue: inventory.soldValue,
    },
    funnel: buildFunnel(input.leadsInRange),
    projects,
  };
}
