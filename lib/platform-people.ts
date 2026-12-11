// Filtros y duraciones de las pantallas Personas y Soporte de Plataforma.

export type PersonLike = {
  email: string | null;
  displayName: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  company: { id: string; name: string; role: string } | null;
};

export type PersonFilter = 'todas' | 'sin-empresa' | 'administradores' | 'gestores' | 'editores';
const FILTERS: PersonFilter[] = ['todas', 'sin-empresa', 'administradores', 'gestores', 'editores'];
const ROLE_OF: Partial<Record<PersonFilter, string>> = { administradores: 'administrador', gestores: 'gestor', editores: 'editor' };

export function parsePersonFilter(v: string | null | undefined): PersonFilter {
  return FILTERS.find((f) => f === v) ?? 'todas';
}

export function filterPeople<T extends PersonLike>(people: T[], filter: PersonFilter, q: string): T[] {
  const needle = q.trim().toLowerCase();
  return people.filter((p) => {
    if (filter === 'sin-empresa' && p.company) return false;
    const role = ROLE_OF[filter];
    if (role && p.company?.role !== role) return false;
    return !needle || (p.email ?? '').toLowerCase().includes(needle) || (p.displayName ?? '').toLowerCase().includes(needle);
  });
}

export function countPeople(people: PersonLike[]): { sinEmpresa: number } {
  return { sinEmpresa: people.filter((p) => !p.company).length };
}

/** Minutos que duró (o lleva) una sesión de soporte: hasta que salió, hasta ahora si sigue, nunca más allá del vencimiento. */
export function supportDurationMinutes(startedAt: string, expiresAt: string, endedAt: string | null, now: Date): number {
  const start = Date.parse(startedAt);
  const cap = Date.parse(expiresAt);
  const end = Math.min(endedAt ? Date.parse(endedAt) : now.getTime(), cap);
  return Math.max(0, Math.round((end - start) / 60_000));
}
