/** Iniciales para un avatar: dos del nombre, o la primera del mail, o "?". */
export function initials(name: string | null | undefined, email?: string | null): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length > 0) {
    return words.slice(0, 2).map(w => Array.from(w)[0]).join('').toUpperCase();
  }
  const first = Array.from((email ?? '').trim())[0];
  return first ? first.toUpperCase() : '?';
}
