// t(clave, vars): el texto fijo en el idioma pedido. Sin imports de next/react.
import type { Locale } from './locales';
import { es, type ClaveCruda, type Diccionario } from './messages/es';

// Registro de diccionarios. El castellano viene siempre (es el idioma por
// defecto). Los demás se registran aparte para que NO viajen en el JS de
// todos los visitantes (~14 KB comprimidos por idioma):
// - en el servidor, lib/i18n/diccionarios-servidor.ts (lo importan
//   instrumentation.ts, lib/i18n/server.ts y el layout del proyecto);
// - en el navegador, LocaleProvider con el diccionario que le pasa el
//   servidor, solo en las páginas de ese idioma.
// En globalThis y no en una variable del módulo: instrumentation.ts se
// compila aparte y puede tener su propia copia de este archivo.
type Registro = Partial<Record<Locale, Diccionario>>;
const g = globalThis as typeof globalThis & { __atriumDiccionarios?: Registro };
const DICCIONARIOS: Registro = (g.__atriumDiccionarios ??= { es });

export function registrarDiccionario(locale: Locale, diccionario: Diccionario): void {
  DICCIONARIOS[locale] = diccionario;
}

type Base<K extends string> = K extends `${infer B}_one` ? B : K extends `${infer B}_other` ? B : K;
/** Una clave del diccionario; los plurales se piden por su base (sin _one/_other). */
export type ClaveMensaje = Base<ClaveCruda>;
export type Vars = Record<string, string | number>;
export type T = (clave: ClaveMensaje, vars?: Vars) => string;

export function crearT(locale: Locale): T {
  const d = (DICCIONARIOS[locale] ?? DICCIONARIOS.es ?? es) as Record<string, string>;
  if (!DICCIONARIOS[locale] && process.env.NODE_ENV !== 'production') {
    console.warn(`[i18n] el diccionario «${locale}» no está registrado: se usa castellano.`);
  }
  return (clave, vars) => {
    const plural = vars && typeof vars.count === 'number' ? `${clave}_${vars.count === 1 ? 'one' : 'other'}` : null;
    // Una clave que solo existe en plural, pedida sin count, usa la forma plural (nunca la clave cruda).
    const texto = (plural && d[plural]) ?? d[clave] ?? d[`${clave}_other`] ?? clave;
    return vars ? texto.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : texto;
  };
}
