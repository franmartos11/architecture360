'use client';

import { useState } from 'react';
import ImageUploader from '@/components/admin/ImageUploader';
import MultiImageUploader from '@/components/admin/MultiImageUploader';
import type { Room, TourNode } from '@/types';
import type { RoomReadiness } from '@/lib/tour-minimap';

// Todo lo de un ambiente en un panel, al lado del plano: nombre, forma,
// fotos y sus vistas 360° (cada una se ubica en el mismo plano).
export default function RoomPanel(props: {
  room: Room;
  color: string;
  readiness: RoomReadiness;
  hasPlan: boolean;
  pointCount: number;
  savingShape: boolean;
  /** Vistas del ambiente, la principal primero (roomViewNodes). */
  views: TourNode[];
  primaryId?: string;
  selectedViewId: string | null;
  /** Vista previa y giro de la vista elegida (ViewAimPanel). */
  aimSlot?: React.ReactNode;
  onRename: (name: string) => void;
  onDelete: () => void;
  onClearShape: () => void;
  onSaveShape: () => void;
  onPhotos: (updates: Partial<Pick<Room, 'imageUrl' | 'images'>>) => void;
  onSelectView: (nodeId: string | null) => void;
  onUploadView: (url: string) => void;
  onRenameView: (node: TourNode, label: string) => void;
  onReplaceViewImage: (node: TourNode, url: string) => void;
  onDetachView: (node: TourNode) => void;
}) {
  const { room, color, readiness, hasPlan, pointCount, savingShape, views, primaryId, selectedViewId, aimSlot } = props;
  const [changingImageId, setChangingImageId] = useState<string | null>(null);

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-200 flex items-center gap-2">
        <span className="w-3 h-3 rounded-full shrink-0" style={{ background: color }} aria-hidden="true" />
        <input
          key={room.id}
          defaultValue={room.name}
          aria-label="Nombre del ambiente"
          onBlur={e => { const v = e.target.value.trim(); if (v && v !== room.name) props.onRename(v); }}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          className="flex-1 min-w-0 text-sm font-semibold text-gray-900 border border-transparent hover:border-gray-200 focus:border-gray-200 rounded-lg px-2 py-1 outline-none focus:ring-2 focus:ring-brand-500"
        />
      </div>

      <div className="p-4 space-y-4">
        {/* Forma */}
        <section className="space-y-1.5">
          <h4 className="m-0 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Forma en el plano</h4>
          {!hasPlan ? (
            <p className="m-0 text-xs text-gray-500">Subí el plano de la planta para delimitarlo.</p>
          ) : (
            <>
              <p className={`m-0 text-xs ${readiness.hasShape ? 'text-brand-800' : 'text-amber-800'}`}>
                {readiness.hasShape ? '✓ Delimitada' : 'Sin forma — dibujala en el plano'}
                <span className="text-gray-400"> · {pointCount} {pointCount === 1 ? 'punto' : 'puntos'}</span>
              </p>
              <div className="flex items-center gap-2">
                <button type="button" onClick={props.onClearShape} disabled={pointCount === 0} className="text-xs px-2.5 py-1 bg-gray-100 hover:bg-gray-200 disabled:opacity-40 text-gray-700 rounded-lg transition-colors">
                  Vaciar
                </button>
                <button type="button" onClick={props.onSaveShape} disabled={savingShape || pointCount < 3} className="text-xs px-2.5 py-1 bg-gray-900 hover:bg-gray-800 disabled:opacity-40 text-white rounded-lg transition-colors ml-auto">
                  {savingShape ? 'Guardando...' : 'Guardar forma'}
                </button>
              </div>
            </>
          )}
        </section>

        {/* Vistas 360° */}
        <section className="space-y-2">
          <h4 className="m-0 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Vistas 360°</h4>
          {views.length === 0 && <p className="m-0 text-xs text-amber-800">Todavía no tiene 360°. Subí su panorámica acá abajo.</p>}
          {views.map((n, i) => {
            const isSel = n.id === selectedViewId;
            const isPrimary = n.id === primaryId;
            const state = !n.planPoint ? 'Sin ubicar' : n.planPoint.heading == null ? 'Sin dirección' : 'Ubicada';
            return (
              <div key={n.id} className={`rounded-lg border p-2 space-y-1.5 ${isSel ? 'border-gray-900' : 'border-gray-200'}`}>
                <div className="flex items-center gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={n.imageUrl}
                    alt={`Miniatura de la vista ${i + 1}`}
                    loading="lazy"
                    className="w-16 h-8 shrink-0 rounded-md object-cover bg-gray-100 border border-gray-200"
                  />
                  <span className="w-11 shrink-0 text-[11px] text-gray-500">Vista {i + 1}</span>
                  <input
                    key={n.viewLabel ?? ''}
                    defaultValue={n.viewLabel ?? ''}
                    onBlur={e => props.onRenameView(n, e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    placeholder={isPrimary ? 'Principal (ej. Mesa)' : 'ej. Sillón'}
                    aria-label={`Nombre de la vista ${i + 1}`}
                    className="flex-1 min-w-0 text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white focus:ring-2 focus:ring-brand-500 outline-none"
                  />
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-[11px] ${state === 'Ubicada' ? 'text-brand-800' : 'text-amber-800'}`}>{state}</span>
                  <button
                    type="button"
                    onClick={() => props.onSelectView(isSel ? null : n.id)}
                    aria-pressed={isSel}
                    aria-label={`Ubicar vista ${i + 1}`}
                    className={`text-[11px] px-2 py-0.5 rounded-md ${isSel ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
                  >
                    {isSel ? 'Ubicando…' : 'Ubicar'}
                  </button>
                  <button type="button" onClick={() => setChangingImageId(changingImageId === n.id ? null : n.id)} className="text-[11px] text-gray-600 hover:text-gray-900">
                    Cambiar imagen
                  </button>
                  <button type="button" onClick={() => props.onDetachView(n)} aria-label={`Quitar vista ${i + 1}`} className="text-[11px] text-red-700 hover:text-red-800 ml-auto">
                    Quitar
                  </button>
                </div>
                {changingImageId === n.id && (
                  <ImageUploader
                    value={n.imageUrl}
                    onChange={url => { if (url) { props.onReplaceViewImage(n, url); setChangingImageId(null); } }}
                    folder="tours"
                    commitUrlOnBlur
                  />
                )}
                {isSel && aimSlot}
              </div>
            );
          })}
          <ImageUploader value="" onChange={url => url && props.onUploadView(url)} folder="tours" label="+ Subir 360°" commitUrlOnBlur />
          {views.length > 0 && <p className="m-0 text-[11px] text-gray-400">Quitar la deja en «Panorámicas sin ambiente», no la borra.</p>}
        </section>

        {/* Fotos */}
        <section className="space-y-1.5">
          <h4 className="m-0 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Fotos</h4>
          <ImageUploader value={room.imageUrl ?? ''} onChange={url => props.onPhotos({ imageUrl: url || undefined })} folder="units" label="Foto principal" />
          <MultiImageUploader
            label="Más fotos de este ambiente"
            values={room.images ?? []}
            onChange={urls => props.onPhotos({ images: urls.length ? urls : undefined })}
            folder="units"
          />
        </section>

        <div className="pt-2 border-t border-gray-100 flex justify-end">
          <button type="button" onClick={props.onDelete} className="text-xs text-red-700 hover:text-red-800">Borrar ambiente</button>
        </div>
      </div>
    </div>
  );
}
