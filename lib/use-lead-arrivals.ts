import { useEffect, useState } from 'react';
import { notifyLeadsChanged } from '@/lib/leads-events';

// Consultas que llegaron después de cargar la lista (el tablero del proyecto y
// la bandeja de Consultas). Cada 30 s, con la pestaña a la vista, se pide solo
// cuántas hay (un head count): sin Realtime, que pide sumar la tabla a la
// publicación en la base, y casi sin tráfico. No recarga sola: quien está
// mirando la lista decide cuándo traerlas (el aviso "N consultas nuevas").
//
// `countUrl` responde { count } y ya trae la hora desde la que contar (la que
// mandó el servidor al armar la lista, no la del navegador, que puede estar
// corrida). null: no se pregunta.

export const ARRIVALS_POLL_MS = 30_000;

export function useLeadArrivals(countUrl: string | null): number {
  const [res, setRes] = useState<{ url: string; count: number } | null>(null);

  useEffect(() => {
    if (!countUrl) return;
    let vivo = true;
    let ultima = 0;
    const preguntar = () => {
      if (document.hidden) return;
      fetch(countUrl)
        .then((r) => (r.ok ? r.json() : null))
        .then((body: { count?: number } | null) => {
          if (!vivo || typeof body?.count !== 'number') return;
          // Llegó alguna desde la última vez: el menú también vuelve a contar las sin contactar.
          if (body.count > ultima) notifyLeadsChanged();
          ultima = body.count;
          setRes({ url: countUrl, count: body.count });
        })
        .catch(() => {});
    };
    // La primera, recién a los 30 s: al montar la lista está recién pedida.
    const id = setInterval(preguntar, ARRIVALS_POLL_MS);
    const alVolver = () => { if (!document.hidden) preguntar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      vivo = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [countUrl]);

  return res && res.url === countUrl ? res.count : 0;
}

/** "(3) Consultas": el número en el título de la pestaña mientras haya nuevas sin traer. */
export function useTitleCount(count: number): void {
  useEffect(() => {
    if (count <= 0) return;
    const base = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = `(${count}) ${base}`;
    return () => { document.title = document.title.replace(/^\(\d+\)\s*/, ''); };
  }, [count]);
}
