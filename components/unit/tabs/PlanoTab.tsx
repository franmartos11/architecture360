'use client';

import { useState, useMemo } from 'react';
import Image from 'next/image';
import { m as motion, AnimatePresence } from 'framer-motion';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { PLAN_WHEEL, PLAN_DOUBLE_CLICK, PLAN_CONTENT_STYLE } from '@/lib/plan-zoom';
import type { Unit, Room } from '@/types';
import RoomPlanViewer from '../RoomPlanViewer';
import ParkingPlanViewer from '../ParkingPlanViewer';
import { parkingFloorGroups } from '@/lib/units';
import { useLocale, useT } from '@/lib/i18n/client';
import { etiquetaPiso } from '@/lib/i18n/catalogo';

type PlanView = '3d' | '2d' | 'ambientes' | 'cochera';

// Lugar que ocupan los selectores flotantes de la ficha mobile, según
// cuántos renglones haya (10 px arriba + ~38 por renglón con su separación).
const FLOATING_ROWS_OFFSET = ['', 'mt-12', 'mt-[88px]', 'mt-[128px]'] as const;

export default function PlanoTab({
  unit,
  hasRooms,
  hasPlantaPlans = false,
  planView,
  onPlanViewChange,
  onSelectRoom,
  focusRoomId,
  fill = false,
}: {
  unit: Unit;
  hasRooms: boolean;
  /** Tiene el plano de alguna planta (dúplex/casa) aunque no tenga ambientes
   *  delimitados: la vista "Plantas" muestra esos planos con su selector. */
  hasPlantaPlans?: boolean;
  planView: PlanView;
  onPlanViewChange: (view: PlanView) => void;
  onSelectRoom: (room: Room) => void;
  /** Ambiente a resaltar (viene de clickearlo en la lista de la sidebar). */
  focusRoomId?: string;
  /** Ficha mobile: la imagen ocupa todo el recuadro y el selector de vista
   *  flota chico arriba en vez de quitarle una fila. */
  fill?: boolean;
}) {
  // Casa de 2+ plantas: la planta baja vive en roomPlanImage/rooms, las de
  // más arriba en unit.levels — acá se unifican para poder elegir cuál
  // mostrar con el mismo selector.
  const t = useT();
  const { locale } = useLocale();
  const plantaBaja = t('unidad.plantaBaja');
  const levels = useMemo(() => [
    { label: plantaBaja, planImage: unit.roomPlanImage || unit.technicalPlanUrl || '', rooms: unit.rooms ?? [] },
    ...(unit.levels ?? []).map(l => ({ label: etiquetaPiso(l.label, locale), planImage: l.planImage || '', rooms: l.rooms })),
  ], [plantaBaja, locale, unit.roomPlanImage, unit.technicalPlanUrl, unit.rooms, unit.levels]);
  const [activeLevelIdx, setActiveLevelIdx] = useState(0);
  const showLevels = hasRooms || hasPlantaPlans;
  const activeLevel = levels[activeLevelIdx] ?? levels[0];

  // Cocheras: la forma está dibujada sobre el plano de OTRO piso (el
  // subsuelo), así que cada grupo trae su propio plano. Un depto puede
  // tener espacios en más de un subsuelo → selector, igual que las plantas.
  const parkingGroups = useMemo(() => parkingFloorGroups(unit.parkingSpots), [unit.parkingSpots]);
  const [activeParkingIdx, setActiveParkingIdx] = useState(0);
  const activeParking = parkingGroups[activeParkingIdx] ?? parkingGroups[0];

  // Si se pidió resaltar un ambiente, saltar a la planta que lo contiene —
  // ajustado durante el render comparando contra el focusRoomId anterior,
  // en vez de en un efecto.
  const [prevFocusRoomId, setPrevFocusRoomId] = useState(focusRoomId);
  if (focusRoomId !== prevFocusRoomId) {
    setPrevFocusRoomId(focusRoomId);
    if (focusRoomId) {
      const idx = levels.findIndex(l => l.rooms.some(r => r.id === focusRoomId));
      if (idx >= 0) setActiveLevelIdx(idx);
    }
  }

  const isCochera = planView === 'cochera';
  const isAmbientes = planView === 'ambientes';
  const is3d = planView === '3d';
  // Con una sola vista el selector no elige nada (la vista inicial ya es
  // esa, ver UnitViewer): no se muestra. En la ficha mobile además tapaba
  // el selector de planta, que flotaba en el mismo lugar.
  const viewCount = [showLevels, !!unit.plan3dUrl, !!unit.technicalPlanUrl, parkingGroups.length > 0].filter(Boolean).length;
  const showViewToggle = viewCount > 1;
  const showParkingPicker = isCochera && parkingGroups.length > 1;
  const showLevelPicker = isAmbientes && levels.length > 1;
  const floatingRows = [showViewToggle, showParkingPicker, showLevelPicker].filter(Boolean).length;

  const parkingPicker = showParkingPicker && (
    <div className={`flex items-center gap-1 rounded-xl p-1 pointer-events-auto ${fill ? 'bg-white/90 shadow-[0_1px_4px_rgba(0,0,0,0.15)] backdrop-blur-sm' : 'bg-gray-100 shadow-inner'}`}>
      {parkingGroups.map((g, i) => (
        <button
          key={g.floorId}
          onClick={() => setActiveParkingIdx(i)}
          className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-all duration-200 ${activeParkingIdx === i ? 'bg-white text-gray-900 shadow' : 'text-gray-400 hover:text-gray-600'}`}
        >
          {g.label}
        </button>
      ))}
    </div>
  );
  const levelPicker = showLevelPicker && (
    <div className={`flex items-center gap-1 rounded-xl p-1 pointer-events-auto ${fill ? 'bg-white/90 shadow-[0_1px_4px_rgba(0,0,0,0.15)] backdrop-blur-sm' : 'bg-gray-100 shadow-inner'}`}>
      {levels.map((l, i) => (
        <button
          key={l.label}
          onClick={() => setActiveLevelIdx(i)}
          className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-all duration-200 ${activeLevelIdx === i ? 'bg-white text-gray-900 shadow' : 'text-gray-400 hover:text-gray-600'}`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );

  const viewToggle = () => (
    <div className={`flex items-center gap-1 rounded-xl p-1 pointer-events-auto ${fill ? 'bg-white/90 shadow-[0_1px_4px_rgba(0,0,0,0.15)] backdrop-blur-sm' : 'bg-gray-100 shadow-inner'}`}>
      {showLevels && (
        <button
          onClick={() => onPlanViewChange('ambientes')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 ${planView === 'ambientes' ? 'bg-white text-gray-900 shadow' : 'text-gray-400 hover:text-gray-600'}`}
        >
          {t(hasRooms ? 'unidad.plano.ambientes' : 'unidad.plano.plantas')}
        </button>
      )}
      {!!unit.plan3dUrl && (
        <button
          onClick={() => onPlanViewChange('3d')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 ${planView === '3d' ? 'bg-white text-gray-900 shadow' : 'text-gray-400 hover:text-gray-600'}`}
        >
          {t('unidad.plano.plano3d')}
        </button>
      )}
      {!!unit.technicalPlanUrl && (
        <button
          onClick={() => onPlanViewChange('2d')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 ${planView === '2d' ? 'bg-white text-gray-900 shadow' : 'text-gray-400 hover:text-gray-600'}`}
        >
          {t('unidad.plano.tecnico')}
        </button>
      )}
      {/* Solo si este depto tiene al menos una cochera marcada y con
          plano — mismo criterio de "sin contenido no se muestra" que
          usan los tabs del visor. */}
      {parkingGroups.length > 0 && (
        <button
          onClick={() => onPlanViewChange('cochera')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 ${planView === 'cochera' ? 'bg-white text-gray-900 shadow' : 'text-gray-400 hover:text-gray-600'}`}
        >
          {t('unidad.plano.cochera')}
        </button>
      )}
    </div>
  );

  return (
    <motion.div
      key="plano"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className={`absolute inset-0 flex flex-col ${fill ? '' : 'pt-3 md:pt-16'}`}
    >
      {/* Ficha mobile (fill): los selectores flotan arriba, apilados — antes
          el de vista flotaba y el de planta iba debajo en el flujo, y el
          primero tapaba al segundo. */}
      {fill && (showViewToggle || showParkingPicker || showLevelPicker) && (
        <div className="absolute top-2.5 inset-x-0 z-10 flex flex-col items-center gap-1.5 pointer-events-none">
          {showViewToggle && viewToggle()}
          {parkingPicker}
          {levelPicker}
        </div>
      )}

      {!fill && showViewToggle && (
        <div className="flex-shrink-0 flex items-center justify-center gap-1 px-4 pt-3 pb-2">
          {viewToggle()}
        </div>
      )}

      {/* Selector de subsuelo — solo si tiene cocheras en más de un piso */}
      {!fill && showParkingPicker && (
        <div className={`flex-shrink-0 flex items-center justify-center gap-1 px-4 pb-2 ${showViewToggle ? '' : 'pt-3'}`}>
          {parkingPicker}
        </div>
      )}

      {/* Selector de planta — solo si hay más de una (casa de 2+ niveles) */}
      {!fill && showLevelPicker && (
        <div className={`flex-shrink-0 flex items-center justify-center gap-1 px-4 pb-2 ${showViewToggle ? '' : 'pt-3'}`}>
          {levelPicker}
        </div>
      )}

      {/* Plan image with zoom. En la ficha mobile arranca debajo de los
          selectores flotantes: encima tapaban la parte de arriba del plano. */}
      <div className={`flex-1 relative overflow-hidden ${fill ? FLOATING_ROWS_OFFSET[floatingRows] : ''}`}>
        {isCochera && activeParking ? (
          <ParkingPlanViewer key={activeParking.planImage} planImage={activeParking.planImage} spots={activeParking.spots} />
        ) : isAmbientes && showLevels && activeLevel.planImage ? (
          <RoomPlanViewer
            key={activeLevel.planImage}
            planImage={activeLevel.planImage}
            rooms={activeLevel.rooms}
            onSelectRoom={onSelectRoom}
            focusRoomId={activeLevel.rooms.some(r => r.id === focusRoomId) ? focusRoomId : undefined}
          />
        ) : isAmbientes && showLevels ? (
          <div className="absolute inset-0 flex items-center justify-center text-gray-400 text-sm">
            {t('unidad.plano.sinPlano', { planta: activeLevel.label })}
          </div>
        ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={planView}
            initial={{ opacity: 0, x: is3d ? -20 : 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: is3d ? 20 : -20 }}
            transition={{ duration: 0.25 }}
            className={`absolute inset-0 flex items-center justify-center ${fill ? '' : 'p-2 sm:p-4'}`}
          >
            {(unit.plan3dUrl || unit.technicalPlanUrl) && (
              <TransformWrapper
                key={planView}
                initialScale={1}
                minScale={0.5}
                maxScale={4}
                centerOnInit={true}
                centerZoomedOut={true}
                wheel={PLAN_WHEEL}
                doubleClick={PLAN_DOUBLE_CLICK}
                panning={{ disabled: false }}
              >
                {() => (
                <>
                <TransformComponent
                  wrapperStyle={{ width: '100%', height: '100%' }}
                  contentStyle={PLAN_CONTENT_STYLE}
                >
                  <Image
                    src={is3d ? (unit.plan3dUrl || unit.floorPlan3dUrl || '') : (unit.technicalPlanUrl || unit.plan3dUrl || '')}
                    alt={t(is3d ? 'unidad.plano.plano3d' : 'unidad.plano.tecnico')}
                    width={1200}
                    height={1200}
                    unoptimized={(planView === '2d' ? unit.technicalPlanUrl : unit.plan3dUrl)?.endsWith('.svg')}
                    className={fill ? 'w-[100cqw] h-[100cqh] object-contain' : 'max-w-[100cqw] max-h-[100cqh] object-contain'}
                    draggable={false}
                  />
                </TransformComponent>
                </>
                )}
              </TransformWrapper>
            )}
          </motion.div>
        </AnimatePresence>
        )}
      </div>
    </motion.div>
  );
}
