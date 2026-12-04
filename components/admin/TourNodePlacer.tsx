'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { Room, TourData, TourPlanPoint, TourView } from '@/types';
import { normalizeDegrees } from '@/lib/tour-minimap';

const VirtualTour = dynamic(() => import('@/components/tour/VirtualTour'), { ssr: false });

// Ubicación de las vistas 360° sobre el plano de ambientes de una planta,
// para el minimapa del visor público: dónde se sacó cada panorámica y hacia
// dónde mira. La dirección se calibra mirando la panorámica al lado: el cono
// del plano gira junto con la cámara de la vista previa, así que alcanza con
// mirar algo reconocible (una ventana, la puerta) y girar el cono hasta que
// apunte hacia eso en el plano.

export interface PlacerView {
  nodeId: string;
  title: string;
  imageUrl: string;
  planPoint?: TourPlanPoint;
  initialView?: TourView;
}

interface TourNodePlacerProps {
  planImage: string;
  rooms: Room[];
  views: PlacerView[];
  onSave: (nodeId: string, planPoint: TourPlanPoint | undefined) => Promise<boolean>;
}

const ACCENT = '#C0562F';
const RAD_TO_DEG = 180 / Math.PI;

export default function TourNodePlacer({ planImage, rooms, views, onSave }: TourNodePlacerProps) {
  const [selectedId, setSelectedId] = useState<string | null>(() => (views.find(v => !v.planPoint) ?? views[0])?.nodeId ?? null);
  const selected = views.find(v => v.nodeId === selectedId) ?? null;
  const [draftHeading, setDraftHeading] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const pendingRef = useRef<{ timer: ReturnType<typeof setTimeout>; run: () => void } | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const coneRef = useRef<SVGSVGElement>(null);
  // Último yaw (radianes) de la vista previa: lo avisa el visor cuando se mueve la cámara.
  const yawRef = useRef(0);

  // El borrador del giro es del nodo elegido: al cambiar de nodo se descarta.
  const [prevSelectedId, setPrevSelectedId] = useState(selectedId);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    setDraftHeading(null);
  }

  const heading = draftHeading ?? selected?.planPoint?.heading ?? 0;
  const hasHeading = draftHeading != null || selected?.planPoint?.heading != null;

  // Vista previa de UNA panorámica, sin flechas ni minimapa. Memoizada: el
  // visor se reinicia cada vez que cambia la identidad de tourData.
  const selectedNodeId = selected?.nodeId;
  const selectedImage = selected?.imageUrl;
  const selectedInitialView = selected?.initialView;
  const previewTour = useMemo<TourData | null>(() => (
    selectedNodeId && selectedImage
      ? { initialNodeId: selectedNodeId, nodes: [{ id: selectedNodeId, name: '', imageUrl: selectedImage, initialView: selectedInitialView }] }
      : null
  ), [selectedNodeId, selectedImage, selectedInitialView]);

  // El cono del nodo elegido sigue a la cámara de la vista previa: se gira
  // cuando la cámara se mueve y cuando cambia el giro elegido.
  const headingRef = useRef(heading);
  const applyCone = () => {
    if (coneRef.current) coneRef.current.style.transform = `rotate(${headingRef.current + yawRef.current * RAD_TO_DEG}deg)`;
  };
  const handleYaw = (yaw: number) => {
    yawRef.current = yaw;
    applyCone();
  };
  // Después de cada render (React vuelve a poner el rotate sin la cámara).
  useEffect(() => {
    headingRef.current = heading;
    applyCone();
  });

  const doSave = async (nodeId: string, planPoint: TourPlanPoint | undefined) => {
    setSaving(true);
    await onSave(nodeId, planPoint);
    setSaving(false);
  };
  // Mover o quitar la vista descarta un giro que estaba por guardarse: el
  // nuevo guardado ya lleva el giro elegido (o la saca del plano).
  const save = (nodeId: string, planPoint: TourPlanPoint | undefined) => {
    if (pendingRef.current) clearTimeout(pendingRef.current.timer);
    pendingRef.current = null;
    return doSave(nodeId, planPoint);
  };

  const handlePlanClick = (e: React.MouseEvent) => {
    if (!selected || !imgRef.current) return;
    const box = imgRef.current.getBoundingClientRect();
    const x = Math.round(((e.clientX - box.left) / box.width) * 1000) / 10;
    const y = Math.round(((e.clientY - box.top) / box.height) * 1000) / 10;
    if (x < 0 || x > 100 || y < 0 || y > 100) return;
    const h = draftHeading ?? selected.planPoint?.heading;
    save(selected.nodeId, { x, y, ...(h != null ? { heading: h } : {}) });
  };

  // Los botones de ±15° se suelen tocar varias veces seguidas: se guarda una
  // sola vez al final (un PATCH por toque mandaba el recorrido entero cada
  // vez, y podían llegar desordenados y dejar guardado un giro viejo).
  const flushPending = () => {
    const pending = pendingRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingRef.current = null;
    pending.run();
  };
  useEffect(() => flushPending, []);

  const commitHeading = (value: number, delayMs = 0) => {
    if (!selected?.planPoint) return;
    const h = normalizeDegrees(Math.round(value));
    const { nodeId, planPoint } = selected;
    if (pendingRef.current) clearTimeout(pendingRef.current.timer);
    pendingRef.current = null;
    if (h === planPoint.heading) return;
    const run = () => { doSave(nodeId, { ...planPoint, heading: h }); };
    if (delayMs === 0) { run(); return; }
    pendingRef.current = { timer: setTimeout(() => { pendingRef.current = null; run(); }, delayMs), run };
  };

  const rotate = (delta: number) => {
    const next = normalizeDegrees(heading + delta);
    setDraftHeading(next);
    commitHeading(next, 600);
  };

  const placedCount = views.filter(v => v.planPoint).length;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-lg font-semibold text-gray-900">Vistas 360° en el plano</h3>
          <p className="text-sm text-gray-500 mt-0.5">
            Para el minimapa del visor. Elegí una vista y tocá el plano donde se sacó la panorámica; después girá el cono mirando la vista previa.
          </p>
        </div>
        <span className={`text-xs font-medium rounded-full px-2.5 py-1 ${placedCount === views.length ? 'bg-brand-100 text-brand-800' : 'bg-amber-50 text-amber-800'}`}>
          {placedCount}/{views.length} ubicadas
        </span>
      </div>

      <div className="p-6 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 items-start">
        <div className="flex justify-center">
          <div
            className={`relative inline-block ${selected ? 'cursor-crosshair' : ''}`}
            onClick={handlePlanClick}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={imgRef} src={planImage} alt="Plano de ambientes" draggable={false} className="block max-w-full max-h-[560px] w-auto h-auto select-none rounded-lg" />
            <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {rooms.filter(r => (r.polygon?.length ?? 0) >= 3).map(r => (
                <polygon key={r.id} points={r.polygon!.map(p => `${p.x},${p.y}`).join(' ')} fill="rgba(58,59,56,0.06)" stroke="rgba(58,59,56,0.45)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
              ))}
            </svg>
            {views.filter(v => v.planPoint).map(v => {
              const isSel = v.nodeId === selected?.nodeId;
              const h = isSel ? (hasHeading ? heading : null) : v.planPoint!.heading ?? null;
              return (
                <div key={v.nodeId} className="absolute w-0 h-0" style={{ left: `${v.planPoint!.x}%`, top: `${v.planPoint!.y}%` }}>
                  {h != null && (
                    <svg
                      ref={isSel ? coneRef : undefined}
                      aria-hidden="true"
                      width={isSel ? 88 : 52}
                      height={isSel ? 88 : 52}
                      viewBox="0 0 72 72"
                      className="absolute pointer-events-none"
                      style={{ left: isSel ? -44 : -26, top: isSel ? -44 : -26, transform: `rotate(${h}deg)` }}
                    >
                      <path d="M36 36 L14 2 A40 40 0 0 1 58 2 Z" fill={isSel ? ACCENT : '#3A3B38'} fillOpacity={isSel ? 0.4 : 0.2} />
                    </svg>
                  )}
                  <button
                    type="button"
                    onClick={e => { e.stopPropagation(); setSelectedId(v.nodeId); }}
                    title={v.title}
                    aria-label={`Elegir ${v.title}`}
                    className="absolute -left-3 -top-3 w-6 h-6 flex items-center justify-center"
                  >
                    <span
                      className={`rounded-full border-2 shadow ${isSel ? 'w-3.5 h-3.5 border-white' : 'w-2.5 h-2.5 border-gray-800 bg-white'}`}
                      style={isSel ? { background: ACCENT } : undefined}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-4">
          <div className="space-y-1">
            {views.map(v => {
              const isSel = v.nodeId === selected?.nodeId;
              return (
                <button
                  key={v.nodeId}
                  type="button"
                  onClick={() => setSelectedId(v.nodeId)}
                  aria-pressed={isSel}
                  className={`w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-sm transition-colors ${isSel ? 'bg-gray-900 text-white' : 'hover:bg-gray-50 text-gray-800'}`}
                >
                  <span className="flex-1 min-w-0 truncate font-medium">{v.title}</span>
                  <span className={`text-[11px] shrink-0 ${v.planPoint ? (isSel ? 'text-white/70' : 'text-gray-500') : (isSel ? 'text-amber-200' : 'text-amber-800')}`}>
                    {v.planPoint ? (v.planPoint.heading != null ? 'Ubicada' : 'Sin dirección') : 'Sin ubicar'}
                  </span>
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="space-y-3 border-t border-gray-100 pt-4">
              <div className="relative h-48 rounded-xl overflow-hidden bg-gray-900">
                {previewTour && (
                  <VirtualTour key={selected.nodeId} tourData={previewTour} hideNodeNav onYawChange={handleYaw} />
                )}
              </div>
              {!selected.planPoint ? (
                <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2">Tocá el plano donde se sacó esta panorámica.</p>
              ) : (
                <>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    Mirá algo reconocible en la vista previa (una ventana, la puerta) y girá el cono hasta que apunte hacia eso en el plano. Para moverla, tocá otro lugar del plano.
                  </p>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => rotate(-15)} aria-label="Girar 15° a la izquierda" className="w-9 h-9 shrink-0 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700">↺</button>
                    <input
                      type="range"
                      min={0}
                      max={359}
                      step={1}
                      value={Math.round(heading)}
                      aria-label="Dirección de la vista en el plano"
                      onChange={e => setDraftHeading(Number(e.target.value))}
                      onPointerUp={e => commitHeading(Number((e.target as HTMLInputElement).value))}
                      onKeyUp={e => commitHeading(Number((e.target as HTMLInputElement).value))}
                      className="flex-1 accent-gray-900"
                    />
                    <button type="button" onClick={() => rotate(15)} aria-label="Girar 15° a la derecha" className="w-9 h-9 shrink-0 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700">↻</button>
                    <span className="w-10 text-right text-xs tabular-nums text-gray-500">{hasHeading ? `${Math.round(heading)}°` : '—'}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-gray-400">{saving ? 'Guardando…' : ''}</span>
                    <button type="button" onClick={() => save(selected.nodeId, undefined)} className="text-xs text-red-700 hover:text-red-800">
                      Quitar del plano
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
