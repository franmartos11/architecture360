import { describe, it, expect } from 'vitest';
import { buildCompanyDashboard, buildFunnel, cambioPct, countOrigins, weekBounds, leadAgeDays, waLink, mergeAttention, UNANSWERED_ALERT_DAYS } from './company-dashboard';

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
        { project_id: 'p1', status: 'nuevo', source: 'chat_web' },
        { project_id: 'p1', status: 'contactado', source: 'whatsapp_bot' },
        { project_id: 'p1', status: 'cerrado' },
        { project_id: 'p2', status: 'negociacion' },
        { project_id: 'p2', status: 'raro' },
      ],
      uncontacted: [{ project_id: 'p1' }, { project_id: 'p1' }, { project_id: 'p2' }],
      upcomingVisits: [{ project_id: 'p2' }],
      visitsDone: 4,
      units: [
        { projectId: 'p1', status: 'sold' },
        { projectId: 'p1', status: 'sold' },
        { projectId: 'p1', status: 'reserved' },
        { projectId: 'p2', status: 'sold' },
        { projectId: 'p2', status: 'sold' },
        { projectId: 'p2', status: 'available' },
      ],
    });

    expect(d.totals).toEqual({
      leads: 5,
      uncontacted: 3,
      upcomingVisits: 1,
      visitsDone: 4,
      visitors: 150,
      fromSite: 1,
    });
    expect(d.funnel.map((f) => [f.key, f.count, f.pct])).toEqual([
      ['leads', 5, 100],
      ['contacted', 3, 60],
      ['negotiation', 2, 40],
      ['closed', 1, 20],
    ]);
    expect(d.projects).toEqual([
      { id: 'p1', name: 'Torre I', slug: 'torre-i', published: true, visitors: 100, leads: 3, uncontacted: 2, upcomingVisits: 0, unitsSold: 2, unitsTotal: 3 },
      { id: 'p2', name: 'Duplex', slug: 'duplex', published: false, visitors: 50, leads: 2, uncontacted: 1, upcomingVisits: 1, unitsSold: 2, unitsTotal: 3 },
    ]);
  });

  it('sin datos todo en cero', () => {
    const d = buildCompanyDashboard({
      projects,
      visitorsByProject: new Map(),
      leadsInRange: [],
      uncontacted: [],
      upcomingVisits: [],
      visitsDone: 0,
      units: [],
    });
    expect(d.totals.leads).toBe(0);
    expect(d.projects[0]).toMatchObject({ visitors: 0, leads: 0, unitsTotal: 0 });
  });
});

describe('conteos ya agrupados (n)', () => {
  it('cada fila vale por su n: totales, proyectos, embudo y orígenes', () => {
    const d = buildCompanyDashboard({
      projects,
      visitorsByProject: new Map(),
      leadsInRange: [{ project_id: 'p1', status: 'nuevo', source: 'chat_web', n: 3 }, { project_id: 'p2', status: 'cerrado', source: null, n: 2 }],
      uncontacted: [{ project_id: 'p1', n: 4 }],
      upcomingVisits: [{ project_id: 'p2', n: 2 }],
      visitsDone: 0,
      units: [{ projectId: 'p1', status: 'sold', n: 5 }, { projectId: 'p1', status: 'available', n: 10 }],
    });
    expect(d.totals).toMatchObject({ leads: 5, uncontacted: 4, upcomingVisits: 2, fromSite: 3 });
    expect(d.projects[0]).toMatchObject({ leads: 3, uncontacted: 4, unitsSold: 5, unitsTotal: 15 });
    expect(d.funnel.map((f) => f.count)).toEqual([5, 2, 2, 2]);
    expect(countOrigins([{ source: 'whatsapp_bot', n: 4 }, { source: null, n: 6 }])).toEqual([{ label: 'WhatsApp', count: 4 }, { label: 'Sin origen', count: 6 }]);
  });
});

describe('buildFunnel', () => {
  it('arranca en las consultas; pct relativo a ellas, entero', () => {
    const f = buildFunnel([
      { status: 'nuevo' },
      { status: 'contactado' },
      { status: 'negociacion' },
    ]);
    expect(f.map((s) => s.key)).toEqual(['leads', 'contacted', 'negotiation', 'closed']);
    expect(f.map((s) => s.pct)).toEqual([100, 67, 33, 0]);
    expect(f[1].count).toBe(2); // contactadas incluye negociación y cerradas
  });

  it('con 0 consultas: todos los pct en 0, sin NaN ni Infinity', () => {
    const f = buildFunnel([]);
    expect(f.every((s) => s.pct === 0 && s.count === 0)).toBe(true);
  });
});

describe('weekBounds', () => {
  it('jueves: de lunes 00:00 a domingo 23:59:59 hora Argentina', () => {
    const w = weekBounds(new Date('2026-12-10T15:00:00Z'));
    expect(w.start).toBe('2026-12-07T03:00:00.000Z');
    expect(w.end).toBe('2026-12-14T02:59:59.999Z');
    expect(w.days).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    expect(w.today).toBe('2026-12-10');
  });

  it('domingo a la noche en Argentina sigue en la misma semana (ya es lunes en UTC)', () => {
    const w = weekBounds(new Date('2026-12-14T01:00:00Z')); // domingo 13 22:00 AR
    expect(w.days[0]).toBe('2026-12-07');
    expect(w.today).toBe('2026-12-13');
  });

  it('lunes 00:00 en Argentina abre una semana nueva', () => {
    const w = weekBounds(new Date('2026-12-14T03:00:00Z'));
    expect(w.days[0]).toBe('2026-12-14');
    expect(w.start).toBe('2026-12-14T03:00:00.000Z');
  });
});

describe('leadAgeDays', () => {
  it('días enteros desde la creación', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    expect(leadAgeDays('2026-12-09T13:00:00Z', now)).toBe(0);
    expect(leadAgeDays('2026-12-03T12:00:00Z', now)).toBe(7);
    expect(leadAgeDays('2026-12-11T12:00:00Z', now)).toBe(0);
  });
});

describe('waLink', () => {
  it('normaliza números argentinos a 549 + área + número', () => {
    const esperado = 'https://wa.me/5491155551234';
    expect(waLink('11 5555-1234')).toBe(esperado);
    expect(waLink('011 15 5555-1234')).toBe(esperado);
    expect(waLink('+54 9 11 5555-1234')).toBe(esperado);
    expect(waLink('5491155551234')).toBe(esperado);
  });
  it('sin dígitos: null', () => {
    expect(waLink('')).toBeNull();
    expect(waLink(null)).toBeNull();
    expect(waLink('abc')).toBeNull();
  });
});

describe('mergeAttention', () => {
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
  const mk = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}` }));

  it('8 sin responder y 1 vencida: la vencida entra, primero', () => {
    expect(ids(mergeAttention(mk('o', 1), mk('n', 8), 8))).toEqual(['o0', 'n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6']);
  });
  it('muchas vencidas no tapan a las sin responder: cada lista tiene su parte', () => {
    expect(ids(mergeAttention(mk('o', 10), mk('n', 10), 8))).toEqual(['o0', 'o1', 'o2', 'o3', 'n0', 'n1', 'n2', 'n3']);
  });
  it('si una lista no llena su parte, la otra completa', () => {
    expect(ids(mergeAttention(mk('o', 10), mk('n', 1), 8))).toEqual(['o0', 'o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'n0']);
    expect(ids(mergeAttention([], mk('n', 10), 8))).toHaveLength(8);
  });
  it('una consulta en las dos listas aparece una sola vez', () => {
    expect(ids(mergeAttention([{ id: 'a' }, { id: 'b' }], [{ id: 'a' }, { id: 'c' }], 8))).toEqual(['a', 'b', 'c']);
  });
});

describe('UNANSWERED_ALERT_DAYS', () => {
  it('la alerta de días sin respuesta es a los 7', () => expect(UNANSWERED_ALERT_DAYS).toBe(7));
});

describe('countOrigins', () => {
  it('agrupa por nombre del origen, de más a menos, con "Sin origen" al final', () => {
    expect(countOrigins([
      { source: null }, { source: null }, { source: null },
      { source: 'whatsapp_bot' }, { source: 'sitio' }, { source: 'web' }, { source: 'form_modal' }, { source: 'home_contact_form' }, { source: 'instagram' },
    ])).toEqual([
      { label: 'Formulario del sitio', count: 2 },
      { label: 'Sitio', count: 2 },
      { label: 'instagram', count: 1 },
      { label: 'WhatsApp', count: 1 },
      { label: 'Sin origen', count: 3 },
    ]);
  });

  it('sin consultas: lista vacía', () => {
    expect(countOrigins([])).toEqual([]);
  });
});

describe('cambioPct', () => {
  it('sube, baja o queda igual, redondeado', () => {
    expect(cambioPct(48, 40)).toEqual({ text: '+20 %', tone: 'up' });
    expect(cambioPct(2, 3)).toEqual({ text: '−33 %', tone: 'down' });
    expect(cambioPct(5, 5)).toEqual({ text: 'igual', tone: 'same' });
    expect(cambioPct(1001, 1000)).toEqual({ text: 'igual', tone: 'same' });
  });

  it('antes 0: sin porcentaje (null), salvo que ahora también sea 0', () => {
    expect(cambioPct(4, 0)).toBeNull();
    expect(cambioPct(0, 0)).toEqual({ text: 'igual', tone: 'same' });
  });
});
