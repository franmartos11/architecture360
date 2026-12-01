// Registra en el servidor los diccionarios que no son castellano (ver el
// registro en lib/i18n/t.ts). Importar este módulo alcanza; no exporta nada
// que haga falta llamar. Nunca desde un componente de cliente: metería el
// diccionario en el JS de todos los visitantes.
import { registrarDiccionario } from './t';
import { en } from './messages/en';

registrarDiccionario('en', en);

/** El diccionario de un idioma que no es castellano, para pasárselo a LocaleProvider. */
export function diccionarioCliente(locale: string) {
  return locale === 'en' ? en : undefined;
}
