import { costoEstimadoUsd } from '@/lib/whatsapp-bot/ia/uso';

// Gasto de IA por empresa para el panel de plataforma. Meses en hora Argentina (UTC-3).

const AR_OFFSET_HOURS = 3;

export type AiUsageRow = {
  project_id: string;
  origen: string;
  modelo: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
};

export type AiUsageCompany = {
  id: string;
  name: string;
  usd: number;
  responses: number;
  byOrigin: Record<string, number>;
  projects: { id: string; name: string; usd: number; responses: number }[];
};

export type AiUsageSummary = {
  totalUsd: number;
  responses: number;
  unpriced: number;
  companies: AiUsageCompany[];
};

export function monthRange(month: string): { start: string; end: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const year = Number(m[1]);
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12) return null;
  return {
    start: new Date(Date.UTC(year, mon - 1, 1, AR_OFFSET_HOURS)).toISOString(),
    end: new Date(Date.UTC(year, mon, 1, AR_OFFSET_HOURS)).toISOString(),
  };
}

export function currentMonth(now: Date): string {
  const ar = new Date(now.getTime() - AR_OFFSET_HOURS * 3_600_000);
  return `${ar.getUTCFullYear()}-${String(ar.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function summarizeAiUsage(input: {
  rows: AiUsageRow[];
  projects: { id: string; name: string; companyId: string }[];
  companies: { id: string; name: string }[];
}): AiUsageSummary {
  const projectById = new Map(input.projects.map((p) => [p.id, p]));
  const companyById = new Map(input.companies.map((c) => [c.id, c]));
  const byCompany = new Map<string, AiUsageCompany>();
  let totalUsd = 0;
  let responses = 0;
  let unpriced = 0;

  for (const r of input.rows) {
    const project = projectById.get(r.project_id);
    const company = project ? companyById.get(project.companyId) : undefined;
    if (!project || !company) continue;

    const cost = costoEstimadoUsd({
      modelo: r.modelo,
      inputTokens: r.input_tokens,
      outputTokens: r.output_tokens,
      cacheReadTokens: r.cache_read_tokens,
      cacheWriteTokens: r.cache_write_tokens,
    });
    const usd = cost ?? 0;
    if (cost === null) unpriced++;
    totalUsd += usd;
    responses++;

    let c = byCompany.get(company.id);
    if (!c) {
      c = { id: company.id, name: company.name, usd: 0, responses: 0, byOrigin: {}, projects: [] };
      byCompany.set(company.id, c);
    }
    c.usd += usd;
    c.responses++;
    c.byOrigin[r.origen] = (c.byOrigin[r.origen] ?? 0) + 1;
    let p = c.projects.find((x) => x.id === project.id);
    if (!p) {
      p = { id: project.id, name: project.name, usd: 0, responses: 0 };
      c.projects.push(p);
    }
    p.usd += usd;
    p.responses++;
  }

  const companies = [...byCompany.values()].sort((a, b) => b.usd - a.usd);
  for (const c of companies) c.projects.sort((a, b) => b.usd - a.usd || b.responses - a.responses);
  return { totalUsd, responses, unpriced, companies };
}

/**
 * Filas de "Por empresa": cada empresa con uso y su parte del gasto (0 a 1; 0 si
 * el total es 0). `others.count` son las empresas de `companies` sin uso en el mes.
 */
export function aiUsageRows(
  summary: AiUsageSummary,
  companies: { id: string }[],
): { rows: (AiUsageCompany & { share: number })[]; others: { count: number } } {
  const rows = summary.companies.map((c) => ({ ...c, share: summary.totalUsd > 0 ? c.usd / summary.totalUsd : 0 }));
  const used = new Set(summary.companies.map((c) => c.id));
  return { rows, others: { count: companies.filter((c) => !used.has(c.id)).length } };
}
