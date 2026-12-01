// Lo que muestra la pantalla "Traducciones" del panel: cada campo traducible
// con su castellano actual, su traducción y en qué estado está.
// Sin imports de next/react.
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)
import { huella, type Campo, type Seccion } from './campos';
import type { FilaTraduccion } from './repo';

export type EstadoTraduccion = 'ok' | 'sin-traducir' | 'cambio-original' | 'revisar';

export type ItemTraduccion = {
  clave: string;
  seccion: Seccion;
  contexto: string;
  /** Castellano actual. */
  fuente: string;
  /** Traducción guardada (puede ser de un castellano anterior: ver estado). */
  texto: string | null;
  estado: EstadoTraduccion;
  /** La corrigió alguien a mano. */
  editada: boolean;
};

export function armarListado(campos: Campo[], filas: FilaTraduccion[]): ItemTraduccion[] {
  const porClave = new Map(filas.map(f => [f.clave, f]));
  return campos.map(c => {
    const f = porClave.get(c.clave);
    const estado: EstadoTraduccion = !f
      ? 'sin-traducir'
      : f.fuente_hash !== huella(c.texto)
        ? 'cambio-original'
        : f.revisar ? 'revisar' : 'ok';
    return { clave: c.clave, seccion: c.seccion, contexto: c.contexto, fuente: c.texto, texto: f?.texto ?? null, estado, editada: !!f?.editada };
  });
}
