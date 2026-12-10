// Agrupa visitas por día en hora de Argentina (no la del servidor, que es UTC):
// una visita a las 23:30 del 10 no puede aparecer como "Mañana".
const DEFAULT_TZ = 'America/Argentina/Buenos_Aires';

function dayKey(d: Date, timeZone: string): string {
  // en-CA da YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// Mediodía UTC de una clave YYYY-MM-DD, para sumar días sin problemas de zona.
const shiftKey = (key: string, days: number) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export function groupVisitsByDay<T extends { start: string }>(
  visits: T[],
  now: Date,
  timeZone: string = DEFAULT_TZ,
): { key: string; label: string; visits: T[] }[] {
  const today = dayKey(now, timeZone);
  const tomorrow = shiftKey(today, 1);
  const yesterday = shiftKey(today, -1);
  const long = new Intl.DateTimeFormat('es-AR', { timeZone, weekday: 'long', day: 'numeric', month: 'long' });

  const groups: { key: string; label: string; visits: T[] }[] = [];
  for (const v of visits) {
    const d = new Date(v.start);
    const key = dayKey(d, timeZone);
    let g = groups.find((x) => x.key === key);
    if (!g) {
      const label = key === today ? 'Hoy' : key === tomorrow ? 'Mañana' : key === yesterday ? 'Ayer' : long.format(d).replace(',', '');
      g = { key, label, visits: [] };
      groups.push(g);
    }
    g.visits.push(v);
  }
  return groups;
}
