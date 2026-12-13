'use client';

import { useMemo, useRef, useState, useEffect } from 'react';
import { m as motion, AnimatePresence } from 'framer-motion';
import type { Unit, UnitViewTab } from '@/types';
import { unitGalleryImages } from '@/lib/units';
import ComparePicker from './ComparePicker';
import CompareMetricsBar from './CompareMetricsBar';
import ComparePaneContent, { type CompareContentType } from './ComparePaneContent';
import CompareMobile from './CompareMobile';
import LeadCaptureModal from '@/components/ui/LeadCaptureModal';
import { useContactModal } from '@/hooks/useContactModal';
import { useT } from '@/lib/i18n/client';
import type { ClaveMensaje } from '@/lib/i18n/t';

const CONTENT_TYPES: { id: CompareContentType; labelKey: ClaveMensaje }[] = [
  { id: 'planta3d', labelKey: 'unidad.tab.planta3d' },
  { id: 'tour360', labelKey: 'unidad.tab.tour360' },
  { id: 'plano', labelKey: 'unidad.tab.planos' },
  { id: 'galeria', labelKey: 'unidad.tab.galeria' },
];

function unitHasCompareContent(u: Unit, type: CompareContentType): boolean {
  switch (type) {
    case 'planta3d':
      return !!u.floorPlan3dUrl || !!u.levels?.some(l => l.plan3dImage);
    case 'tour360':
      return !!(u.tourImageUrl || u.tourData);
    case 'plano':
      return !!(u.roomPlanImage || u.technicalPlanUrl || u.plan3dUrl || u.levels?.some(l => l.planImage));
    case 'galeria':
      return unitGalleryImages(u).length > 0;
  }
}

interface CompareViewProps {
  unit: Unit;
  allUnits: Unit[];
  initialContentType?: UnitViewTab;
  initialCompareUnitId?: string | null;
  onClose: () => void;
  showPrice?: boolean;
  /** Con formulario de contacto: "Consultar" por unidad (mobile). */
  showLeads?: boolean;
  projectSlug?: string;
}

export default function CompareView({ unit, allUnits, initialContentType, initialCompareUnitId, onClose, showPrice = false, showLeads = false, projectSlug }: CompareViewProps) {
  const t = useT();
  const candidates = useMemo(() => allUnits.filter(u => u.dbId !== unit.dbId), [allUnits, unit.dbId]);
  // La unidad B se guarda por uuid: el código solo es único por piso. El
  // ?compare= de la URL puede traer cualquiera de los dos (links viejos).
  const [compareUnitId, setCompareUnitId] = useState<string | null>(() =>
    initialCompareUnitId
      ? (candidates.find(u => u.dbId === initialCompareUnitId) ?? candidates.find(u => u.id === initialCompareUnitId))?.dbId ?? null
      : null);
  const compareUnit = candidates.find(u => u.dbId === compareUnitId) ?? null;
  const availableTypes = useMemo(() => {
    const visible = CONTENT_TYPES.filter(
      ct => unitHasCompareContent(unit, ct.id) || (compareUnit ? unitHasCompareContent(compareUnit, ct.id) : false)
    );
    return visible.length > 0 ? visible : CONTENT_TYPES;
  }, [unit, compareUnit]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [contentType, setContentType] = useState<CompareContentType>(() => {
    const initial = availableTypes.find(ct => ct.id === initialContentType)?.id;
    return initial ?? availableTypes[0].id;
  });
  const activeContentType: CompareContentType = availableTypes.some(ct => ct.id === contentType)
    ? contentType
    : availableTypes[0].id;
  const [metricsVisible, setMetricsVisible] = useState(true);
  const contactModal = useContactModal();
  const [contactUnit, setContactUnit] = useState<Unit | null>(null);
  const [splitPercent, setSplitPercent] = useState(50);
  // null hasta medir: mobile y escritorio montan visores distintos, y
  // arrancar con uno para cambiar al otro rompía la inicialización del 360.
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);
  const panesRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  // El slider central arrastrable solo tiene sentido en el layout lado a
  // lado (desktop) — en mobile los paneles quedan apilados verticalmente.
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Deep-link: reflejar la unidad B elegida en la URL (?compare=unitId)
  // para poder compartir el link directo a esta comparación puntual.
  useEffect(() => {
    const url = new URL(window.location.href);
    // En la URL, el código si es único en el proyecto (más legible); si no, el uuid.
    if (compareUnit) {
      const codeIsUnique = !allUnits.some(u => u.dbId !== compareUnit.dbId && u.id === compareUnit.id);
      url.searchParams.set('compare', codeIsUnique ? compareUnit.id : compareUnit.dbId);
    } else url.searchParams.delete('compare');
    window.history.replaceState(null, '', url);
  }, [compareUnit, allUnits]);

  useEffect(() => {
    return () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('compare');
      window.history.replaceState(null, '', url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo debe correr al desmontar (salir del comparador), no en cada cambio de unidad
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !panesRef.current) return;
    const rect = panesRef.current.getBoundingClientRect();
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    setSplitPercent(Math.min(85, Math.max(15, pct)));
  };
  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  const showSlider = isDesktop && !!compareUnit;
  const leftWidth = showSlider ? `${splitPercent}%` : undefined;
  const rightWidth = showSlider ? `${100 - splitPercent}%` : undefined;

  return (
    <motion.div
      key="compare"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className="fixed inset-0 z-[100] flex flex-col bg-white"
    >
      {isDesktop === null ? null : !isDesktop ? (
        <CompareMobile
          unit={unit}
          compareUnit={compareUnit}
          contentTypes={availableTypes.map(ct => ({ id: ct.id, label: t(ct.labelKey) }))}
          contentType={activeContentType}
          onContentTypeChange={setContentType}
          onClose={onClose}
          onPick={() => setPickerOpen(true)}
          onClearCompare={() => setCompareUnitId(null)}
          showPrice={showPrice}
          onContact={showLeads && projectSlug ? u => { setContactUnit(u); contactModal.open(undefined, { unit: u }); } : undefined}
        />
      ) : (
      <>
      <div className="absolute top-5 right-5 z-30 flex items-center gap-2">
        {compareUnit && (
          <button
            onClick={() => setPickerOpen(true)}
            aria-label={t('unidad.comparar.cambiarUnidad')}
            className="flex items-center gap-2 bg-white hover:bg-gray-50 border border-gray-200 text-gray-800 rounded-full pl-3 lg:pl-4 pr-3 py-2 text-[11px] font-bold uppercase tracking-wide transition-all shadow-lg"
          >
            <span className="hidden lg:inline">{t('unidad.comparar.cambiarUnidadCorto')}</span>
            <svg className="w-3.5 h-3.5 opacity-80" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" />
            </svg>
          </button>
        )}
        <button
          onClick={onClose}
          aria-label={t('unidad.comparar.salir')}
          className="w-10 h-10 rounded-full bg-white hover:bg-gray-50 border border-gray-200 flex items-center justify-center text-gray-700 transition-all shadow-lg shrink-0"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Segmented Control de Vistas — mismo nivel (top-5) que los badges de
          nombre de unidad; no chocan porque los badges se centran dentro de
          cada panel (25%/75% de ancho) y esto se centra en toda la pantalla (50%) */}
      <div className="absolute top-5 left-1/2 -translate-x-1/2 z-30 flex items-center p-1 bg-gray-100 rounded-full border border-gray-200 shadow-lg overflow-x-auto max-w-[90vw]">
        {availableTypes.map(ct => {
          const isActive = activeContentType === ct.id;
          return (
            <button
              key={ct.id}
              onClick={() => setContentType(ct.id)}
              className={`relative px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-300 ${
                isActive ? 'text-gray-900' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {isActive && (
                <motion.div
                  layoutId="activeTabCompare"
                  className="absolute inset-0 bg-white rounded-full shadow-sm"
                  transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                />
              )}
              <span className="relative z-10">{t(ct.labelKey)}</span>
            </button>
          );
        })}
      </div>

      <div ref={panesRef} className="relative flex-1 flex flex-col md:flex-row overflow-hidden">
        <div
          style={{ width: leftWidth }}
          className="relative w-full md:w-1/2 h-1/2 md:h-full border-b md:border-b-0 md:border-r border-gray-200 bg-gray-100 overflow-hidden"
        >
          <ComparePaneContent unit={unit} contentType={activeContentType} />
          {/* Badge A */}
          <div className="absolute top-5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 bg-white border border-gray-200 rounded-full pl-1.5 pr-4 py-1.5 shadow-lg">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
            <span className="text-[11px] font-bold text-gray-900 tracking-wide uppercase">
              {unit.name} <span className="text-gray-400 font-medium">· {unit.modelName}</span>
            </span>
          </div>
        </div>

        <div
          style={{ width: rightWidth }}
          className="relative w-full md:w-1/2 h-1/2 md:h-full bg-gray-100 overflow-hidden"
        >
          {compareUnit ? (
            <>
              <ComparePaneContent unit={compareUnit} contentType={activeContentType} />
              {/* Badge B */}
              <div className="absolute top-5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 bg-white border border-gray-200 rounded-full pl-1.5 pr-4 py-1.5 shadow-lg">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <span className="text-[11px] font-bold text-gray-900 tracking-wide uppercase">
                  {compareUnit.name} <span className="text-gray-400 font-medium">· {compareUnit.modelName}</span>
                </span>
              </div>
            </>
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gray-50">
              <button
                onClick={() => setPickerOpen(true)}
                className="flex items-center gap-3 px-6 py-3 rounded-full bg-white border border-gray-200 text-[13px] font-bold text-gray-900 hover:bg-gray-50 transition-all shadow-2xl hover:scale-105 active:scale-95"
              >
                <svg className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <rect x="3" y="4" width="7.5" height="16" rx="1" />
                  <rect x="13.5" y="4" width="7.5" height="16" rx="1" />
                </svg>
                {t('unidad.comparar.elegirAComparar')}
              </button>
            </div>
          )}
        </div>

        {showSlider && (
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            style={{ left: `${splitPercent}%` }}
            className="hidden md:block absolute top-0 bottom-0 z-20 w-8 -translate-x-1/2 cursor-ew-resize touch-none group"
          >
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1px] bg-gray-300 group-hover:bg-gray-400 transition-colors pointer-events-none" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white border border-gray-200 shadow-lg flex items-center justify-center pointer-events-none group-hover:scale-110 transition-transform">
              <span className="text-[10px] font-black text-gray-600 tracking-widest leading-none mt-[1px]">{t('unidad.comparar.vs')}</span>
            </div>
          </div>
        )}
      </div>

      {compareUnit && (
        <div className="flex-shrink-0">
          <div className="flex justify-center bg-gray-100">
            <button
              onClick={() => setMetricsVisible(v => !v)}
              aria-expanded={metricsVisible}
              aria-label={t(metricsVisible ? 'unidad.comparar.ocultarDatosAria' : 'unidad.comparar.mostrarDatosAria')}
              className="relative z-10 -mb-px flex items-center gap-1.5 px-4 py-1.5 rounded-t-lg bg-white border border-b-0 border-gray-200 shadow-sm text-xs font-semibold text-gray-600 hover:text-gray-900 transition-colors"
            >
              {t(metricsVisible ? 'unidad.comparar.ocultarDatos' : 'unidad.comparar.verDatos')}
              <svg
                className={`w-3.5 h-3.5 transition-transform duration-200 ${metricsVisible ? '' : 'rotate-180'}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
              </svg>
            </button>
          </div>
          <AnimatePresence initial={false}>
            {metricsVisible && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: 'easeInOut' }}
                className="overflow-hidden"
              >
                <CompareMetricsBar unitA={unit} unitB={compareUnit} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      </>
      )}

      {pickerOpen && (
        <div className="absolute inset-0 z-40 bg-black/40 flex justify-end" onClick={() => setPickerOpen(false)}>
          <ComparePicker
            baseUnit={unit}
            candidates={candidates}
            onSelect={u => { setCompareUnitId(u.dbId); setPickerOpen(false); }}
            onClose={() => setPickerOpen(false)}
          />
        </div>
      )}

      {showLeads && projectSlug && (
        <LeadCaptureModal
          isOpen={contactModal.isOpen}
          onClose={contactModal.close}
          unit={contactUnit}
          projectSlug={projectSlug}
          defaultMethod={contactModal.method}
        />
      )}
    </motion.div>
  );
}
