// Corre una vez al arrancar cada instancia del servidor, antes de atender
// pedidos (ver node_modules/next/dist/docs/.../instrumentation.md).
export async function register() {
  // Diccionarios de idioma del servidor (ver lib/i18n/t.ts): cualquier
  // código del servidor que traduzca —páginas, rutas de API, el bot— los
  // tiene, aunque no pase por lib/i18n/server.ts.
  await import('./lib/i18n/diccionarios-servidor');
}
