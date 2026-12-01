'use client';

import { createContext, useContext, useMemo } from 'react';
import { DEFAULT_LOCALE, type Locale } from './locales';
import { crearT, registrarDiccionario, type T } from './t';
import type { Diccionario } from './messages/es';

// Idioma del sitio público para los Client Components. Lo monta el layout del
// proyecto; sin proveedor (vista previa del panel) es castellano.
type Valor = { locale: Locale; disponibles: Locale[] };
const LocaleContext = createContext<Valor>({ locale: DEFAULT_LOCALE, disponibles: [DEFAULT_LOCALE] });

export function LocaleProvider({ locale, disponibles, mensajes, children }: Valor & {
  /** Diccionario del idioma si no es castellano (el castellano ya viene en el JS). */
  mensajes?: Diccionario;
  children: React.ReactNode;
}) {
  // Se registra antes de que rendericen los hijos (useT, crearT del menú).
  // Idempotente: registrar dos veces el mismo diccionario no cambia nada.
  if (mensajes) registrarDiccionario(locale, mensajes);
  const valor = useMemo(() => ({ locale, disponibles }), [locale, disponibles]);
  return <LocaleContext.Provider value={valor}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Valor {
  return useContext(LocaleContext);
}

export function useT(): T {
  const { locale } = useLocale();
  return useMemo(() => crearT(locale), [locale]);
}
