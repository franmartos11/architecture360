import { describe, it, expect } from 'vitest';
import { monthRange, currentMonth, summarizeAiUsage, aiUsageRows, type AiUsageSummary } from './platform-ai-usage';

describe('monthRange', () => {
  it('arma el mes en hora Argentina', () => {
    expect(monthRange('2026-12')).toEqual({ start: '2026-12-01T03:00:00.000Z', end: '2027-01-01T03:00:00.000Z' });
  });
  it('mes inválido: null', () => {
    expect(monthRange('2026-13')).toBeNull();
    expect(monthRange('x')).toBeNull();
    expect(monthRange('2026-00')).toBeNull();
  });
});

describe('currentMonth', () => {
  it('usa la hora de Argentina', () => {
    expect(currentMonth(new Date('2026-12-01T02:00:00Z'))).toBe('2026-11');
    expect(currentMonth(new Date('2026-12-01T03:00:00Z'))).toBe('2026-12');
  });
});

const row = (project_id: string, origen: string, modelo: string | null, input = 1_000_000, output = 0) => ({
  project_id, origen, modelo, input_tokens: input, output_tokens: output, cache_read_tokens: 0, cache_write_tokens: 0,
});

describe('summarizeAiUsage', () => {
  const projects = [
    { id: 'p1', name: 'Uno', companyId: 'c1' },
    { id: 'p2', name: 'Dos', companyId: 'c1' },
    { id: 'p3', name: 'Tres', companyId: 'c2' },
  ];
  const companies = [{ id: 'c1', name: 'Alfa' }, { id: 'c2', name: 'Beta' }];

  it('suma por empresa, proyecto y origen, ordena por costo y cuenta lo sin precio', () => {
    const r = summarizeAiUsage({
      rows: [
        row('p1', 'respuesta', 'claude-haiku-5-5'),
        row('p2', 'web', 'claude-haiku-5-5'),
        row('p3', 'seguimiento', 'claude-haiku-5-5', 1_000_000, 2_000_000),
        row('p3', 'respuesta', 'modelo-raro'),
        row('zz', 'respuesta', 'claude-haiku-5-5'),
      ],
      projects,
      companies,
    });
    expect(r.responses).toBe(4);
    expect(r.unpriced).toBe(1);
    expect(r.totalUsd).toBeCloseTo(0.1 + 0.1 + 1.1, 6);
    expect(r.companies.map((c) => c.id)).toEqual(['c2', 'c1']);
    const [beta, alfa] = r.companies;
    expect(beta).toMatchObject({ name: 'Beta', responses: 2, byOrigin: { seguimiento: 1, respuesta: 1 } });
    expect(beta.usd).toBeCloseTo(1.1, 6);
    expect(alfa.responses).toBe(2);
    expect(alfa.byOrigin).toEqual({ respuesta: 1, web: 1 });
    expect(alfa.projects.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(alfa.projects[0]).toMatchObject({ name: 'Uno', responses: 1 });
  });

  it('empresas sin respuestas no aparecen', () => {
    const r = summarizeAiUsage({ rows: [row('p1', 'respuesta', 'claude-haiku-5-5')], projects, companies });
    expect(r.companies.map((c) => c.id)).toEqual(['c1']);
  });
});

describe('aiUsageRows', () => {
  const company = (id: string, usd: number) => ({ id, name: id, usd, responses: usd > 0 ? 1 : 0, byOrigin: {}, projects: [] });

  it('reparte la parte del gasto y cuenta las empresas sin uso', () => {
    const summary: AiUsageSummary = { totalUsd: 4, responses: 2, unpriced: 0, companies: [company('a', 3), company('b', 1)] };
    const r = aiUsageRows(summary, [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
    expect(r.rows.map((x) => [x.id, x.share])).toEqual([['a', 0.75], ['b', 0.25]]);
    expect(r.others.count).toBe(2);
  });

  it('con total 0 la parte es 0 (sin NaN)', () => {
    const summary: AiUsageSummary = { totalUsd: 0, responses: 1, unpriced: 1, companies: [company('a', 0)] };
    const r = aiUsageRows(summary, [{ id: 'a' }]);
    expect(r.rows[0].share).toBe(0);
    expect(Number.isNaN(r.rows[0].share)).toBe(false);
    expect(r.others.count).toBe(0);
  });

  it('sin uso en el mes: sin filas y todas son "otras"', () => {
    const r = aiUsageRows({ totalUsd: 0, responses: 0, unpriced: 0, companies: [] }, [{ id: 'a' }, { id: 'b' }]);
    expect(r.rows).toEqual([]);
    expect(r.others.count).toBe(2);
  });
});
