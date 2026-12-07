'use client';

import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import type { TourData } from '@/types';
import type { PlacerView, ViewAim } from './useViewAim';

const VirtualTour = dynamic(() => import('@/components/tour/VirtualTour'), { ssr: false });

// Vista previa de la vista elegida y el control del giro del cono.
export default function ViewAimPanel({ view, aim }: { view: PlacerView; aim: ViewAim }) {
  // Vista previa de UNA panorámica, sin flechas ni minimapa. Memoizada: el
  // visor se reinicia cada vez que cambia la identidad de tourData.
  const { nodeId, imageUrl, initialView } = view;
  const previewTour = useMemo<TourData>(
    () => ({ initialNodeId: nodeId, nodes: [{ id: nodeId, name: '', imageUrl, initialView }] }),
    [nodeId, imageUrl, initialView],
  );

  return (
    <div className="space-y-3">
      <div className="relative h-44 rounded-xl overflow-hidden bg-gray-900">
        {imageUrl && <VirtualTour key={nodeId} tourData={previewTour} hideNodeNav onYawChange={aim.handleYaw} />}
      </div>
      {!view.planPoint ? (
        <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2">Tocá el plano donde se sacó esta panorámica.</p>
      ) : (
        <>
          <p className="text-xs text-gray-500 leading-relaxed">
            Mirá algo reconocible en la vista previa (una ventana, la puerta) y girá el cono hasta que apunte hacia eso en el plano. Para moverla, tocá otro lugar del plano.
          </p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => aim.rotate(-15)} aria-label="Girar 15° a la izquierda" className="w-9 h-9 shrink-0 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700">↺</button>
            <input
              type="range"
              min={0}
              max={359}
              step={1}
              value={Math.round(aim.heading)}
              aria-label="Dirección de la vista en el plano"
              onChange={e => aim.setDraft(Number(e.target.value))}
              onPointerUp={e => aim.commit(Number((e.target as HTMLInputElement).value))}
              onKeyUp={e => aim.commit(Number((e.target as HTMLInputElement).value))}
              className="flex-1 accent-gray-900"
            />
            <button type="button" onClick={() => aim.rotate(15)} aria-label="Girar 15° a la derecha" className="w-9 h-9 shrink-0 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700">↻</button>
            <span className="w-10 text-right text-xs tabular-nums text-gray-500">{aim.hasHeading ? `${Math.round(aim.heading)}°` : '—'}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-gray-400">{aim.saving ? 'Guardando…' : ''}</span>
            <button type="button" onClick={aim.remove} className="text-xs text-red-700 hover:text-red-800">Quitar del plano</button>
          </div>
        </>
      )}
    </div>
  );
}
