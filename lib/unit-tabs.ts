/**
 * Con "tourFirst" (el 360° de la unidad es lo primero que se ve) el tab
 * `tour360` pasa al frente; el resto conserva su orden. Sirve para las
 * pestañas del escritorio y para las vistas de medios del celular.
 */
export function tourFirstOrder<T extends string>(tabs: T[], tourFirst: boolean | undefined): T[] {
  if (!tourFirst) return tabs;
  return [...tabs.filter(t => t === 'tour360'), ...tabs.filter(t => t !== 'tour360')];
}
