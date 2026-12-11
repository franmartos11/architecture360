// Cómo se muestra una consulta en el panel (Consultas, Tablero de la empresa):
// nombre y unidad en palabras. Puro: lo usan cliente y servidor.

/**
 * Unidad por la que consultó, o null si consultó por el proyecto. Los
 * formularios del sitio guardan "General" cuando no se eligió unidad: no es una unidad.
 */
export function leadUnitName(unitName: string | null | undefined): string | null {
  const u = unitName?.trim();
  return u && u.toLowerCase() !== 'general' ? u : null;
}

/** Nombre para mostrar: el nombre, si no el mail, si no el teléfono. */
export function leadDisplayName(l: { name: string | null; email?: string | null; phone?: string | null }): string {
  return l.name?.trim() || l.email?.trim() || l.phone?.trim() || 'Sin nombre';
}

/** Primer renglón del mensaje, para la tarjeta de la bandeja; null si no escribió nada. */
export function messagePreview(message: string | null | undefined): string | null {
  const line = message?.split('\n').map((s) => s.trim()).find(Boolean);
  return line || null;
}
