/**
 * Layout de la vista de plano de piso.
 *
 * Antes desactivaba el zoom del navegador (user-scalable=no, maximum-scale=1)
 * para que nadie "rompiera" el layout con pinch. Se sacó: impedir el zoom
 * incumple WCAG 1.4.4 (quien necesita agrandar no puede), y Safari de iPhone
 * lo ignora desde iOS 10 igual. El zoom del plano no cambia: adentro del
 * plano los gestos los maneja react-zoom-pan-pinch (llama a preventDefault),
 * así que solo un pinch fuera del plano agranda la página.
 */
export default function BuildingLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
