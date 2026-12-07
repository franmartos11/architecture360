'use client';

import ImageUploader from '@/components/admin/ImageUploader';
import type { Room, TourNode } from '@/types';
import { TOUR_NODE_DRAG_TYPE } from './RoomChips';

// Panorámicas del recorrido que no son de ningún ambiente (subidas en otro
// lado, o quitadas de un ambiente): se asignan a uno con el selector o
// arrastrándolas a su ambiente. "Borrar" es lo único que las saca del
// recorrido. También deja subir una 360° sin ambiente (un local, una
// oficina, un espacio único).
export default function LoosePanoramasTray({ nodes, rooms, onAssign, onDelete, onUpload }: {
  nodes: TourNode[];
  rooms: Room[];
  onAssign: (nodeId: string, roomId: string) => void;
  onDelete: (nodeId: string) => void;
  onUpload: (url: string) => void;
}) {
  return (
    <div className={`rounded-xl border p-3 space-y-2 ${nodes.length > 0 ? 'border-amber-200 bg-amber-50/60' : 'border-gray-200 bg-gray-50/60'}`}>
      <p className={`m-0 text-xs font-semibold ${nodes.length > 0 ? 'text-amber-900' : 'text-gray-600'}`}>
        {nodes.length > 0 ? `Panorámicas sin ambiente (${nodes.length})` : '¿Una 360° sin ambiente?'}
      </p>
      {nodes.length > 0 && (
        <p className="m-0 text-[11px] text-amber-800">Asignalas a su ambiente con el selector o arrastrándolas a un ambiente de arriba.</p>
      )}
      {nodes.map(n => (
        <div key={n.id} className="flex items-center gap-2 p-1.5 rounded-lg bg-white border border-gray-200">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={n.imageUrl}
            alt=""
            draggable
            onDragStart={e => { e.dataTransfer.setData(TOUR_NODE_DRAG_TYPE, n.id); e.dataTransfer.effectAllowed = 'move'; }}
            className="w-14 h-7 rounded object-cover shrink-0 cursor-grab"
          />
          <span className="min-w-0 flex-1 text-xs text-gray-800 truncate" title={n.name}>{n.name}</span>
          <select
            value=""
            aria-label={`Asignar ${n.name} a ambiente`}
            onChange={e => e.target.value && onAssign(n.id, e.target.value)}
            className="h-7 px-2 text-[11px] border border-gray-200 rounded-md bg-white outline-none focus:ring-2 focus:ring-brand-500 max-w-[130px]"
          >
            <option value="">Asignar a…</option>
            {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button type="button" onClick={() => onDelete(n.id)} aria-label={`Borrar ${n.name}`} className="text-[11px] text-red-700 hover:text-red-800 px-1">
            Borrar
          </button>
        </div>
      ))}
      <ImageUploader value="" onChange={url => url && onUpload(url)} folder="tours" label="+ Subir 360° sin ambiente" commitUrlOnBlur />
    </div>
  );
}
