'use client';

import { useSyncExternalStore } from 'react';
import { useProjectNav } from '@/lib/project-nav-context';

// En el celular el Asistente IA no se muestra, salvo que el proyecto lo
// prenda en Configuración (site_display.chatMobile). "Celular" = por debajo
// de sm, el mismo corte que usa la burbuja del chat.
const CELULAR = '(max-width: 639.98px)';

// Sin matchMedia (jsdom en los tests) cuenta como pantalla grande.
const hayMatchMedia = () => typeof window.matchMedia === 'function';

function subscribe(cb: () => void) {
  if (!hayMatchMedia()) return () => {};
  const m = window.matchMedia(CELULAR);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
}

export function useEsCelular(): boolean {
  return useSyncExternalStore(subscribe, () => hayMatchMedia() && window.matchMedia(CELULAR).matches, () => false);
}

/** ¿Van los botones del asistente en esta pantalla? Hay chat y, en el celular, está prendido. */
export function useChatVisible(): boolean {
  const nav = useProjectNav();
  const celular = useEsCelular();
  return !!nav?.hasChat && (!celular || !!nav.chatMobile);
}
