'use client';

import { useState } from 'react';
import type { Room } from '@/types';
import type { RoomReadiness } from '@/lib/tour-minimap';

// Ambientes de la planta, cada uno con lo primero que le falta para el
// minimapa. Tocar uno lo elige; soltar encima una panorámica de la bandeja
// se la asigna.

export const TOUR_NODE_DRAG_TYPE = 'application/x-tour-node';

function roomStatus(r: RoomReadiness): { text: string; done: boolean } {
  if (!r.hasShape) return { text: 'sin forma', done: false };
  if (!r.hasView) return { text: 'sin 360°', done: false };
  if (r.viewsPlaced < r.viewsTotal) return { text: 'vista sin ubicar', done: false };
  return { text: '✓', done: true };
}

export default function RoomChips({ rooms, activeId, onSelect, onDropNode }: {
  rooms: { room: Room; color: string; readiness: RoomReadiness }[];
  activeId: string | null;
  onSelect: (roomId: string) => void;
  onDropNode?: (roomId: string, nodeId: string) => void;
}) {
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap gap-1.5">
      {rooms.map(({ room, color, readiness }) => {
        const status = roomStatus(readiness);
        const active = room.id === activeId;
        return (
          <button
            key={room.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(room.id)}
            onDragOver={onDropNode ? e => { e.preventDefault(); setDropTarget(room.id); } : undefined}
            onDragLeave={onDropNode ? () => setDropTarget(null) : undefined}
            onDrop={onDropNode ? e => {
              e.preventDefault();
              setDropTarget(null);
              const nodeId = e.dataTransfer.getData(TOUR_NODE_DRAG_TYPE);
              if (nodeId) onDropNode(room.id, nodeId);
            } : undefined}
            className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-xs font-medium transition-colors ${
              active ? 'border-gray-900 bg-gray-900 text-white' : dropTarget === room.id ? 'border-brand-600 bg-brand-50 text-gray-900' : 'border-gray-200 bg-white text-gray-800 hover:border-gray-400'
            }`}
          >
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} aria-hidden="true" />
            <span>{room.name}</span>
            <span className={`text-[10.5px] font-normal ${status.done ? (active ? 'text-white/80' : 'text-brand-800') : (active ? 'text-amber-200' : 'text-amber-800')}`}>
              {status.text}
            </span>
          </button>
        );
      })}
    </div>
  );
}
