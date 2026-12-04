'use client';

import { useEffect, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useTrack } from '@/components/analytics/SiteTracker';
import { m as motion } from 'framer-motion';
import type { Unit } from '@/types';
import type { SunAzimuths } from '@/lib/sun-position';
import { useT } from '@/lib/i18n/client';
import { buildMiniMap } from '@/lib/tour-minimap';

const VirtualTour = dynamic(() => import('@/components/tour/VirtualTour'), { ssr: false });

export default function Tour360Tab({
  unit,
  focusNodeId,
  isFullscreen,
  onFullscreenChange,
  sunAzimuths,
}: {
  unit: Unit;
  focusNodeId?: string;
  isFullscreen: boolean;
  onFullscreenChange: (fullscreen: boolean) => void;
  sunAzimuths?: SunAzimuths | null;
}) {
  const track = useTrack();
  const t = useT();
  useEffect(() => { track('tour', { unitId: unit.dbId || undefined }); }, [track, unit.dbId]);
  // orientationDegrees del visor = grados al norte desde yaw=0 del tour.
  // Asumimos que la primera panorámica mira al frente de la casa (lo
  // natural al sacarla), así que el norte queda "a la espalda" de ese
  // frente: 360 - (hacia dónde mira la casa).
  const orientationDegrees = unit.orientationDegrees != null
    ? (360 - unit.orientationDegrees) % 360
    : undefined;
  // Plano de ubicación chico: los planos de ambientes de cada planta con las
  // vistas 360° vinculadas a sus ambientes.
  const miniMap = useMemo(
    () => buildMiniMap(unit, unit.tourData, { base: t('resto.tour.minimapa.plantaBaja'), baseShort: t('resto.tour.minimapa.pb') }),
    [unit, t],
  );
  return (
    <motion.div
      key="tour360"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      // En mobile el área ya arranca debajo de la barra de la unidad: el pt-16
      // dejaba una franja blanca sobre la imagen.
      className={isFullscreen ? 'fixed inset-0 z-[100] bg-black animate-in zoom-in duration-300' : 'absolute inset-0 md:pt-16'}
    >
      <div className="relative w-full h-full overflow-hidden shadow-inner">
        <VirtualTour
          imageUrl={unit.tourImageUrl} tourData={unit.tourData} focusNodeId={focusNodeId} orientationDegrees={orientationDegrees} sunAzimuths={sunAzimuths}
          miniMap={miniMap}
          fullscreen={{ active: isFullscreen, onToggle: onFullscreenChange }}
        />
      </div>
    </motion.div>
  );
}
