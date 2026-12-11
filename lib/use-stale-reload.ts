import { useEffect, useMemo, useRef, useState } from 'react';

// Las pantallas del panel llegan armadas desde el servidor y no piden nada al
// montar. Pero al volver con atrás/adelante, Next muestra la página guardada en
// su caché: el initialData de entonces, sin los cambios que se hicieron después.
// Cada página pasa `renderedAt={Date.now()}` (la hora en que el servidor la armó)
// y la vista, al montar, se recarga sola si esa hora tiene más de 10 s.

/** Más vieja que esto, la página se tomó del caché del router: se vuelve a pedir. */
export const STALE_AFTER_MS = 10_000;

const isStale = (renderedAt: number | undefined) => renderedAt !== undefined && Date.now() - renderedAt > STALE_AFTER_MS;

/**
 * Una sola vez, al montar (en un efecto: no toca la hidratación): si la página
 * es vieja, llama a `reload` (la recarga normal de la vista).
 */
export function useStaleReload(renderedAt: number | undefined, reload: () => void): void {
  const done = useRef(false);
  useEffect(() => {
    // El doble montaje del modo estricto conserva la ref: no recarga dos veces.
    if (done.current) return;
    done.current = true;
    if (isStale(renderedAt)) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar, con los valores del primer render
  }, []);
}

/**
 * El "ahora" para pintar fechas relativas ("hace 3 días", "Hoy"): la hora del
 * servidor en el primer render, así el HTML del servidor y la hidratación dicen
 * lo mismo. Si la página es vieja (caché del router), después de montar pasa a la
 * hora del navegador.
 */
export function useNow(serverNow: number | undefined): Date {
  const [now, setNow] = useState(() => serverNow ?? Date.now());
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- después de hidratar, a propósito
    if (isStale(serverNow)) setNow(Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar
  }, []);
  return useMemo(() => new Date(now), [now]);
}
