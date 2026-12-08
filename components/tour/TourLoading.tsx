'use client';

import { useT } from '@/lib/i18n/client';

// Mientras llega el recorrido: fondo oscuro (el del visor) y una pastilla
// de vidrio que dice "Cargando 360°…". La misma en cada paso del arranque
// (el código del recorrido, el del visor, la primera foto), así no parpadea
// entre una pantalla y otra.
export function TourLoadingPill() {
  const t = useT();
  return (
    <div role="status" className="tour-glass-strong rounded-full h-12 pl-3 pr-5 flex items-center gap-3 text-[13px] font-semibold text-[#1E1F1D]">
      <span aria-hidden="true" className="relative w-6 h-6">
        <span className="absolute inset-0 rounded-full border-2 border-[rgba(30,31,29,.2)]" />
        <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#1E1F1D] animate-spin" />
      </span>
      {t('resto.tour.cargando')}
    </div>
  );
}

/** Ocupa lo que ocupa el visor (o lo que le den con className). */
export default function TourLoading({ className = 'absolute inset-0' }: { className?: string }) {
  return (
    <div className={`${className} z-30 flex items-center justify-center bg-[#1E1F1D]`}>
      <TourLoadingPill />
    </div>
  );
}
