import { cache } from 'react';

// La hora en que el servidor arma la página (ms), una sola por request: la misma
// en todo el render. Las páginas del panel se la pasan a su vista como
// `renderedAt` (ver lib/use-stale-reload.ts).
export const requestTime = cache((): number => Date.now());
