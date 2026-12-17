'use client';

import { createContext, useContext } from 'react';

// ¿El visor 360 hace las transiciones animadas (vuelo a la vista vecina)?
// Interruptor por proyecto (site_display.tourTransitions), provisto una vez en
// el layout público. Sin proveedor (admin, previsualizaciones) quedan prendidas.
const TourTransitionsContext = createContext(true);

export function TourTransitionsProvider({ animated, children }: { animated: boolean; children: React.ReactNode }) {
  return <TourTransitionsContext.Provider value={animated}>{children}</TourTransitionsContext.Provider>;
}

export function useTourTransitions(): boolean {
  return useContext(TourTransitionsContext);
}
