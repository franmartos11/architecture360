'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { withActiveProject } from '@/lib/active-project-context';
import { useToast } from '@/components/ui/ToastProvider';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import PolygonCanvas, { type PolygonCanvasApi, type PolygonShape } from '@/components/admin/PolygonCanvas';
import ImageUploader from '@/components/admin/ImageUploader';
import { seedCombinedPlan } from '@/lib/combined-plan';
import type { CombinedPlan } from '@/types';

// Plano conjunto: una imagen con todos los dúplex, y la forma + pastilla de
// cada unidad dibujadas encima. Cada unidad se guarda al completar su forma,
// mandando el plan entero (el servidor mezcla solo la clave combinedPlan).

type Point = { x: number; y: number };
interface EditorUnit { dbId: string; code: string; buildingId: string; buildingName: string; polygon?: Point[]; dot?: Point }
interface SourceImage { url: string; label: string; buildingId?: string }
interface Payload { siteDisplay: { combinedPlan?: CombinedPlan } | null; units: EditorUnit[]; sourceImages: SourceImage[] }

const PALETTE = ['#37463f', '#968676', '#3b82f6', '#e11d48', '#059669', '#d97706', '#7c3aed', '#0891b2'];
const toolBtn = (on: boolean) => `min-h-[36px] px-3.5 rounded-lg text-[13px] transition-colors ${on ? 'bg-white/15 text-white font-semibold' : 'text-[#C9C6BE] hover:text-white'}`;

function centroid(points: Point[]): Point {
  return { x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length };
}

export default function CombinedPlanEditor({ activeProjectId }: { activeProjectId: string | null }) {
  const toast = useToast();
  const confirmDialog = useConfirm();
  const [data, setData] = useState<Payload | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [plan, setPlan] = useState<CombinedPlan | null>(null);
  const planRef = useRef<CombinedPlan | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  /** Lo último que el servidor confirmó, y cuántos cambios lleva el plan (un fallo solo vuelve atrás si no hubo otro después). */
  const savedRef = useRef<CombinedPlan | null>(null);
  const seqRef = useRef(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<'point' | 'rectangle' | 'pin'>('rectangle');
  // Lo que se está dibujando de la unidad activa, hasta que se completa y se guarda.
  const [draft, setDraft] = useState<Record<string, Point[]>>({});
  const draftRef = useRef<Record<string, Point[]>>({});
  const [pinDraft, setPinDraft] = useState<Record<string, Point>>({});
  const pinRef = useRef<Record<string, Point>>({});
  const canvasApi = useRef<PolygonCanvasApi | null>(null);
  const [canUndo, setCanUndo] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(withActiveProject('/api/admin/project/site-display?editor=1', activeProjectId))
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((d: Payload) => {
        if (cancelled) return;
        const saved = d.siteDisplay?.combinedPlan ?? null;
        planRef.current = saved;
        savedRef.current = saved;
        setPlan(saved);
        setActiveId(d.units[0]?.dbId ?? null);
        setData(d);
      })
      .catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [activeProjectId]);

  // Guardados de a uno, en orden: cada uno manda el plan completo tal como quedó en ese momento.
  const commit = useCallback((next: CombinedPlan) => {
    planRef.current = next;
    setPlan(next);
    const seq = ++seqRef.current;
    queueRef.current = queueRef.current.then(async () => {
      let ok = false;
      let serverMessage: string | undefined;
      try {
        const res = await fetch(withActiveProject('/api/admin/project', activeProjectId), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ siteDisplay: { combinedPlan: next } }),
        });
        ok = res.ok;
        // Un 400 trae el motivo en { error }: se le muestra al usuario.
        if (!ok && res.status === 400) {
          const body = await res.json().catch(() => null) as { error?: unknown } | null;
          if (typeof body?.error === 'string') serverMessage = body.error;
        }
      } catch {
        ok = false;
      }
      if (ok) {
        savedRef.current = next;
        return;
      }
      if (seqRef.current === seq) {
        planRef.current = savedRef.current;
        setPlan(savedRef.current);
        draftRef.current = {};
        pinRef.current = {};
        setDraft({});
        setPinDraft({});
      }
      toast(serverMessage ? `No se pudo guardar el plano conjunto: ${serverMessage}` : 'No se pudo guardar el plano conjunto.', 'error');
    });
  }, [activeProjectId, toast]);

  const units = useMemo(() => data?.units ?? [], [data]);
  const placedOf = (dbId: string) => plan?.units[dbId];
  const unitIndex = (dbId: string) => units.findIndex(u => u.dbId === dbId);

  const chooseImage = async (url: string, buildingId?: string) => {
    const current = planRef.current;
    if (current && current.imageUrl === url) return;
    if (current && Object.keys(current.units).length > 0) {
      const ok = await confirmDialog({ message: 'Cambiar la imagen borra las unidades ubicadas: las formas ya no coincidirían con la nueva. ¿Continuar?', confirmLabel: 'Cambiar imagen', danger: true });
      if (!ok) return;
    }
    let next: CombinedPlan = { imageUrl: url, units: {} };
    if (buildingId) next = seedCombinedPlan(next, units.filter(u => u.buildingId === buildingId));
    draftRef.current = {};
    pinRef.current = {};
    setDraft({});
    setPinDraft({});
    commit(next);
  };

  const handlePointsChange = (id: string, points: Point[]) => {
    // Deshacer hasta vaciar la forma avisa con []: no es un borrador, vuelve a valer lo guardado.
    const next = { ...draftRef.current };
    if (points.length === 0) delete next[id]; else next[id] = points;
    draftRef.current = next;
    setDraft(next);
  };

  const saveUnit = (id: string) => {
    const current = planRef.current;
    const points = draftRef.current[id];
    if (!current || !points || points.length < 3) return;
    // Al rehacer una forma ya ubicada se conserva su pastilla, salvo que se haya puesto una nueva en esta edición.
    const placed = current.units[id];
    const pos = pinRef.current[id] ?? (placed ? { x: placed.x, y: placed.y } : centroid(points));
    commit({ ...current, units: { ...current.units, [id]: { polygon: points, x: pos.x, y: pos.y } } });
    const restDraft = { ...draftRef.current };
    const restPin = { ...pinRef.current };
    delete restDraft[id];
    delete restPin[id];
    draftRef.current = restDraft;
    pinRef.current = restPin;
    setDraft(restDraft);
    setPinDraft(restPin);
  };

  const placePin = (id: string, point: Point | null) => {
    if (!point) return;
    const current = planRef.current;
    const placed = current?.units[id];
    // Con la forma ya guardada, mover la pastilla se guarda en el momento; si no, espera a que se complete la forma.
    if (current && placed && !draftRef.current[id]) {
      commit({ ...current, units: { ...current.units, [id]: { ...placed, x: point.x, y: point.y } } });
      return;
    }
    pinRef.current = { ...pinRef.current, [id]: point };
    setPinDraft(pinRef.current);
  };

  const shapes: PolygonShape[] = useMemo(
    () => units.map((u, i) => ({
      id: u.dbId,
      label: u.code,
      points: draft[u.dbId] ?? plan?.units[u.dbId]?.polygon ?? [],
      color: PALETTE[i % PALETTE.length],
    })),
    [units, draft, plan],
  );

  const activePoints = activeId ? draft[activeId] : undefined;
  const activePlaced = activeId ? placedOf(activeId) : undefined;
  const pinPoint: Point | null = !activeId ? null
    : pinDraft[activeId]
      ?? (activePlaced ? { x: activePlaced.x, y: activePlaced.y }
        : activePoints && activePoints.length >= 3 ? centroid(activePoints) : null);

  if (loadError) return <p className="m-0 text-[13px] text-red-700">No se pudo cargar el plano conjunto.</p>;
  if (!data) return <div role="status" aria-label="Cargando" className="h-64 rounded-2xl bg-gray-100 animate-pulse" />;

  const groups = Array.from(new Set(units.map(u => u.buildingId))).map(id => ({
    id,
    name: units.find(u => u.buildingId === id)?.buildingName ?? '',
    list: units.filter(u => u.buildingId === id),
  }));
  const placedCount = units.filter(u => placedOf(u.dbId)).length;

  return (
    <div className="flex flex-col gap-6 min-w-0">
      <div className="flex flex-col gap-2.5">
        <Link href="/admin/settings" className="inline-flex items-center min-h-[28px] text-[13px] text-gray-600 hover:text-gray-900 w-fit">← Volver a Configuración</Link>
        <h1 className="m-0 text-[34px] sm:text-[44px] leading-[1.05] font-semibold text-gray-900">Plano conjunto</h1>
        <p className="m-0 text-sm leading-relaxed text-gray-600 max-w-[760px]">
          Elegí o subí una imagen donde se vean todos los dúplex, y marcá la forma de cada unidad. La pastilla es opcional: sin ella se usa el centro de la forma. Cada unidad se guarda al terminar de dibujarla.
        </p>
      </div>

      <section className="rounded-2xl border border-gray-200 bg-white p-4 flex flex-col gap-3">
        <h2 className="m-0 text-[15px] font-semibold text-gray-900">Imagen</h2>
        {data.sourceImages.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {data.sourceImages.map(s => (
              <button key={s.url} type="button" onClick={() => chooseImage(s.url, s.buildingId)} aria-pressed={plan?.imageUrl === s.url}
                className={`flex items-center gap-2 min-h-[44px] pr-3 rounded-lg border text-[13px] ${plan?.imageUrl === s.url ? 'border-gray-900 bg-gray-50 font-semibold' : 'border-gray-200 hover:border-gray-300'}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url} alt="" className="h-11 w-16 rounded-l-lg object-cover" />
                {s.label}
              </button>
            ))}
          </div>
        )}
        <ImageUploader value={plan?.imageUrl ?? ''} onChange={url => { if (url) void chooseImage(url); }} folder="floorplans" label="O subí otra imagen" />
      </section>

      {plan?.imageUrl && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6 items-start">
          <div className="relative rounded-2xl border border-gray-200 bg-white p-3 sm:p-4">
            <div className="relative z-10 mx-auto mb-3 w-fit max-w-full flex flex-wrap justify-center gap-0.5 p-1 rounded-xl bg-gray-900" role="toolbar" aria-label="Herramientas de dibujo">
              <button type="button" onClick={() => setMode('rectangle')} aria-pressed={mode === 'rectangle'} className={toolBtn(mode === 'rectangle')}>Rectángulo</button>
              <button type="button" onClick={() => setMode('point')} aria-pressed={mode === 'point'} className={toolBtn(mode === 'point')}>Forma libre</button>
              <button type="button" onClick={() => setMode('pin')} aria-pressed={mode === 'pin'} className={toolBtn(mode === 'pin')}>Mover pastilla</button>
              <span aria-hidden className="w-px my-1.5 bg-white/15" />
              <button type="button" onClick={() => canvasApi.current?.undo()} disabled={!canUndo} className={`${toolBtn(false)} disabled:opacity-40`} title="Deshacer (⌘Z)">Deshacer</button>
            </div>
            <PolygonCanvas
              imageUrl={plan.imageUrl}
              shapes={shapes}
              activeId={activeId}
              mode={mode}
              onPointsChange={handlePointsChange}
              onComplete={saveUnit}
              pinPoint={pinPoint}
              onPinPlace={point => activeId && placePin(activeId, point)}
              onShapeSelect={setActiveId}
              showLabels
              apiRef={canvasApi}
              onCanUndoChange={setCanUndo}
            />
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="m-0 text-[15px] font-semibold text-gray-900">Unidades</h2>
              <span className="text-xs text-gray-600">{placedCount} de {units.length} ubicadas</span>
            </div>
            {groups.map(g => (
              <div key={g.id} className="flex flex-col gap-1.5">
                <h3 className="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">{g.name}</h3>
                {g.list.map(u => {
                  const on = u.dbId === activeId;
                  const placed = !!placedOf(u.dbId);
                  return (
                    <button key={u.dbId} type="button" onClick={() => setActiveId(u.dbId)} aria-pressed={on} aria-label={`${u.code} · ${u.buildingName}`}
                      className={`flex items-center gap-2 min-h-[44px] px-3 rounded-lg border text-[13px] text-left ${on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-900 hover:border-gray-300'}`}>
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: PALETTE[unitIndex(u.dbId) % PALETTE.length] }} />
                      <span className="flex-1 font-semibold">{u.code}</span>
                      <span className={`text-[11px] ${on ? 'text-white/70' : placed ? 'text-brand-800 font-semibold' : 'text-gray-500'}`}>{placed ? 'Ubicada' : 'Sin ubicar'}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
