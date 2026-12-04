'use client';

import { Fragment, useEffect, useMemo, useRef } from 'react';
import type { TourNode } from '@/types';
import { buildTourSteps, type MiniMapModel } from '@/lib/tour-minimap';
import { useT } from '@/lib/i18n/client';

// Barra de recorrido del visor 360° (propuesta "D · Minimapa chico"): en vez
// de la fila de nombres, flechas anterior/siguiente, el ambiente actual con
// su planta y número de vista, y un punto por vista agrupado por planta y
// ambiente. Va junto con el minimapa: arriba al centro desde md; en el
// celular, abajo a lo ancho.

const ACCENT = '#C0562F';

interface TourStepperProps {
  model: MiniMapModel;
  nodes: Pick<TourNode, 'id' | 'name'>[];
  currentNodeId: string | null;
  onGo: (nodeId: string) => void;
  className?: string;
}

function Chevron({ dir }: { dir: 'prev' | 'next' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'prev' ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} />
    </svg>
  );
}

export default function TourStepper({ model, nodes, currentNodeId, onGo, className = '' }: TourStepperProps) {
  const t = useT();
  const steps = useMemo(() => buildTourSteps(model, nodes), [model, nodes]);
  const nodeName = useMemo(() => new Map(nodes.map(n => [n.id, n.name])), [nodes]);
  const multiFloor = model.floors.length > 1;

  const viewName = (id: string) => {
    const info = model.nodes[id];
    if (!info) return nodeName.get(id) ?? '';
    if (info.count <= 1) return info.roomName;
    return `${info.roomName} · ${info.label ?? t('resto.tour.minimapa.vista', { n: info.index + 1, total: info.count })}`;
  };

  // En el celular los puntos van en una sola fila que se desliza de costado:
  // la vista actual queda centrada.
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = rowRef.current;
    if (!row || !currentNodeId || row.scrollWidth <= row.clientWidth) return;
    const el = row.querySelector<HTMLElement>(`[data-node="${CSS.escape(currentNodeId)}"]`);
    if (!el) return;
    const left = el.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
    row.scrollTo({ left: left - (row.clientWidth - el.offsetWidth) / 2, behavior: 'smooth' });
  }, [currentNodeId]);

  const { order } = steps;
  if (order.length === 0) return null;
  const idx = Math.max(0, currentNodeId ? order.indexOf(currentNodeId) : 0);
  const prevId = order[(idx - 1 + order.length) % order.length];
  const nextId = order[(idx + 1) % order.length];

  const here = currentNodeId ? model.nodes[currentNodeId] : undefined;
  const hereFloor = here ? model.floors.find(f => f.key === here.floorKey) : undefined;
  const title = here ? here.roomName : (currentNodeId ? nodeName.get(currentNodeId) ?? '' : '');
  const sub = [
    multiFloor && hereFloor ? hereFloor.label : null,
    here && here.count > 1 ? t('resto.tour.minimapa.vista', { n: here.index + 1, total: here.count }) : null,
  ].filter(Boolean).join(' · ');

  const arrow = 'shrink-0 w-8 h-8 md:w-9 md:h-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/[0.15] transition-colors';

  return (
    <div
      role="group"
      aria-label={t('resto.tour.minimapa.recorrido')}
      className={`z-20 flex items-center gap-1 md:gap-1.5 px-1 md:px-1.5 py-1 md:py-1.5 rounded-2xl bg-[rgba(40,40,38,0.66)] backdrop-blur-md text-white shadow-lg ${className}`}
    >
      <button type="button" onClick={() => onGo(prevId)} aria-label={t('resto.tour.minimapa.anterior', { nombre: viewName(prevId) })} className={arrow}>
        <Chevron dir="prev" />
      </button>

      <div className="flex-1 md:flex-none min-w-0 md:min-w-[240px] flex flex-col items-center gap-0.5 md:gap-1">
        {/* En el celular, ambiente y planta en una sola línea: la barra queda más baja. */}
        <div aria-live="polite" className="max-w-full min-w-0 flex items-baseline gap-1.5 md:flex-col md:items-center md:gap-0 leading-tight">
          <span className="min-w-0 truncate text-[13px] md:text-sm font-bold">{title}</span>
          {sub && <span className="shrink-0 md:max-w-full truncate text-[9px] font-semibold tracking-[0.08em] uppercase text-[#D9D6D0]">{sub}</span>}
        </div>
        <div ref={rowRef} className="max-w-full overflow-x-auto md:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="w-max mx-auto flex items-center gap-2">
            {steps.floors.map((f, i) => (
              <Fragment key={f.key ?? '_sueltas'}>
                {i > 0 && <span aria-hidden="true" className="w-px h-3.5 bg-white/30" />}
                <div className="flex items-center gap-1">
                  {multiFloor && f.short && (
                    <span className="mr-0.5 text-[9px] font-bold tracking-[0.08em] text-[#D9D6D0]">{f.short}</span>
                  )}
                  {f.groups.map(g => (
                    <div key={g.roomId ?? g.nodeIds[0]} title={g.name} className="flex items-center rounded-full bg-white/[0.08]">
                      {g.nodeIds.map(id => {
                        const isCur = id === currentNodeId;
                        const name = viewName(id);
                        return (
                          <button
                            key={id}
                            data-node={id}
                            type="button"
                            onClick={() => onGo(id)}
                            aria-label={name}
                            aria-current={isCur ? 'location' : undefined}
                            title={name}
                            className="group w-5 h-5 rounded-full flex items-center justify-center"
                          >
                            <span
                              className={`rounded-full transition-all ${isCur ? 'w-3 h-3' : 'w-2 h-2 bg-white/55 group-hover:bg-white/90'}`}
                              style={isCur ? { background: ACCENT } : undefined}
                            />
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </Fragment>
            ))}
          </div>
        </div>
      </div>

      <button type="button" onClick={() => onGo(nextId)} aria-label={t('resto.tour.minimapa.siguiente', { nombre: viewName(nextId) })} className={arrow}>
        <Chevron dir="next" />
      </button>
    </div>
  );
}
