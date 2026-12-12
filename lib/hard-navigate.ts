/**
 * Navegación con recarga completa (para que las rutas API lean una cookie
 * recién puesta, como la del proyecto activo). Aparte para poder simularla en tests.
 */
export function hardNavigate(url: string): void {
  window.location.assign(url);
}
