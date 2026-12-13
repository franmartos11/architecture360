// Versión en inglés de una novedad de obra para el email. Sin imports de
// next/react. Solo sirve una traducción vigente: la que salió del texto
// actual (fuente_hash === huella del castellano de hoy). Si falta alguna de
// las que la novedad necesita, devuelve null y el email sale entero en
// castellano — nunca mezclado.
import type { ConstructionProgress, ConstructionUpdate } from '@/types';
import type { FilaTraduccion } from '@/lib/i18n/contenido/repo';
import { huella, esTraducible } from '@/lib/i18n/contenido/campos';

export function novedadEnIngles(
  progress: ConstructionProgress,
  update: ConstructionUpdate,
  filas: FilaTraduccion[]
): { progress: ConstructionProgress; update: ConstructionUpdate } | null {
  const porClave = new Map(filas.map(f => [f.clave, f]));
  const vigente = (clave: string, texto: string): string | null => {
    const f = porClave.get(clave);
    return f && f.fuente_hash === huella(texto) && f.texto.trim() ? f.texto : null;
  };

  // Lo que el extractor nunca traduce (vacío o sin letras) se copia tal cual.
  let title = update.title;
  if (esTraducible(update.title)) {
    const t = vigente(`obra:novedad:${update.id}:title`, update.title);
    if (t === null) return null;
    title = t;
  }

  let body = update.body;
  if (update.body && esTraducible(update.body)) {
    const b = vigente(`obra:novedad:${update.id}:body`, update.body);
    if (b === null) return null;
    body = b;
  }

  let deliveryEstimate = progress.deliveryEstimate;
  if (progress.deliveryEstimate && esTraducible(progress.deliveryEstimate)) {
    const d = vigente('obra:entrega', progress.deliveryEstimate);
    if (d === null) return null;
    deliveryEstimate = d;
  }

  return { progress: { ...progress, deliveryEstimate }, update: { ...update, title, body } };
}
