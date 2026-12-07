'use client';

import { useEffect, useRef, useState } from 'react';
import type { TourPlanPoint, TourView } from '@/types';
import { normalizeDegrees } from '@/lib/tour-minimap';

// Ubicar y orientar una vista 360° sobre el plano de ambientes, para el
// minimapa del visor: dónde se sacó la panorámica y hacia dónde mira. La
// dirección se calibra mirando la vista previa: el cono del plano gira junto
// con su cámara, así que alcanza con mirar algo reconocible (una ventana, la
// puerta) y girar el cono hasta que apunte hacia eso en el plano.
//
// La lógica vive acá y la usan dos piezas: la capa del plano
// (PlanViewsLayer: puntos, conos, tocar para ubicar) y el panel de la vista
// (ViewAimPanel: vista previa y control del giro).

export interface PlacerView {
  nodeId: string;
  title: string;
  imageUrl: string;
  planPoint?: TourPlanPoint;
  initialView?: TourView;
}

export type SaveViewPoint = (nodeId: string, planPoint: TourPlanPoint | undefined) => Promise<boolean>;

const RAD_TO_DEG = 180 / Math.PI;

export function useViewAim(view: PlacerView | null, onSave: SaveViewPoint) {
  const [draftHeading, setDraftHeading] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const pendingRef = useRef<{ timer: ReturnType<typeof setTimeout>; run: () => void } | null>(null);
  const coneRef = useRef<SVGSVGElement | null>(null);
  // Último yaw (radianes) de la vista previa: lo avisa el visor cuando se mueve la cámara.
  const yawRef = useRef(0);

  // El borrador del giro es de la vista elegida: al cambiar de vista se descarta.
  const viewId = view?.nodeId ?? null;
  const [prevViewId, setPrevViewId] = useState(viewId);
  if (viewId !== prevViewId) {
    setPrevViewId(viewId);
    setDraftHeading(null);
  }

  const heading = draftHeading ?? view?.planPoint?.heading ?? 0;
  const hasHeading = draftHeading != null || view?.planPoint?.heading != null;

  // El cono de la vista elegida sigue a la cámara de la vista previa.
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

  // Los botones de ±15° se suelen tocar varias veces seguidas: se guarda una
  // sola vez al final. Si mientras tanto se elige otra vista (o se cierra),
  // el giro pendiente se guarda en ese momento en la vista que se giró.
  const flushPending = () => {
    const pending = pendingRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingRef.current = null;
    pending.run();
  };
  useEffect(() => flushPending, [viewId]);

  const commit = (value: number, delayMs = 0) => {
    if (!view?.planPoint) return;
    const h = normalizeDegrees(Math.round(value));
    const { nodeId, planPoint } = view;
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
    commit(next, 600);
  };

  const place = (x: number, y: number) => {
    if (!view) return;
    const h = draftHeading ?? view.planPoint?.heading;
    save(view.nodeId, { x, y, ...(h != null ? { heading: h } : {}) });
  };

  const remove = () => {
    if (view) save(view.nodeId, undefined);
  };

  return { heading, hasHeading, saving, coneRef, handleYaw, place, remove, rotate, setDraft: setDraftHeading, commit: (deg: number) => commit(deg) };
}

export type ViewAim = ReturnType<typeof useViewAim>;
