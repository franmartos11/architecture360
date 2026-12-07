'use client';

import { useRef } from 'react';
import type { Room } from '@/types';
import type { PlacerView, ViewAim } from './useViewAim';

const ACCENT = '#C0562F';

// El plano de ambientes en modo "ubicar vista": los ambientes punteados, el
// punto y el cono de cada vista ubicada, y un toque sobre el plano pone la
// vista elegida ahí.
export default function PlanViewsLayer({ planImage, rooms, views, selectedId, aim, onSelect, highlightRoomId }: {
  planImage: string;
  rooms: Room[];
  views: PlacerView[];
  selectedId: string | null;
  aim: ViewAim;
  onSelect: (nodeId: string) => void;
  highlightRoomId?: string | null;
}) {
  const imgRef = useRef<HTMLImageElement>(null);

  const handlePlanClick = (e: React.MouseEvent) => {
    if (!selectedId || !imgRef.current) return;
    const box = imgRef.current.getBoundingClientRect();
    const x = Math.round(((e.clientX - box.left) / box.width) * 1000) / 10;
    const y = Math.round(((e.clientY - box.top) / box.height) * 1000) / 10;
    if (x < 0 || x > 100 || y < 0 || y > 100) return;
    aim.place(x, y);
  };

  return (
    <div className="flex justify-center">
      <div className={`relative inline-block ${selectedId ? 'cursor-crosshair' : ''}`} onClick={handlePlanClick}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={imgRef} src={planImage} alt="Plano de ambientes" draggable={false} className="block max-w-full max-h-[560px] w-auto h-auto select-none rounded-lg" />
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {rooms.filter(r => (r.polygon?.length ?? 0) >= 3).map(r => {
            const hi = r.id === highlightRoomId;
            return (
              <polygon
                key={r.id}
                points={r.polygon!.map(p => `${p.x},${p.y}`).join(' ')}
                fill={hi ? 'rgba(192,86,47,0.10)' : 'rgba(58,59,56,0.06)'}
                stroke={hi ? ACCENT : 'rgba(58,59,56,0.45)'}
                strokeWidth={hi ? 2 : 1}
                strokeDasharray={hi ? undefined : '4 3'}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        {views.filter(v => v.planPoint).map(v => {
          const isSel = v.nodeId === selectedId;
          const h = isSel ? (aim.hasHeading ? aim.heading : null) : v.planPoint!.heading ?? null;
          return (
            <div key={v.nodeId} className="absolute w-0 h-0" style={{ left: `${v.planPoint!.x}%`, top: `${v.planPoint!.y}%` }}>
              {h != null && (
                <svg
                  ref={isSel ? aim.coneRef : undefined}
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
                onClick={e => { e.stopPropagation(); onSelect(v.nodeId); }}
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
  );
}
