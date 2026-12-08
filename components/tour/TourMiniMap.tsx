'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { MiniMapModel } from '@/lib/tour-minimap';
import { useT } from '@/lib/i18n/client';

// Minimapa chico del visor 360° (propuesta "D · Minimapa chico"): tarjeta
// de 164 px abajo a la izquierda con el selector de planta, el botón de
// zonas, el plano con los ambientes y un punto por vista, y debajo el
// ambiente actual. Se minimiza a una pastilla; en el celular arranca así.

const ACCENT = '#C0562F';
const ZONES_KEY = 'tour-minimap-zones';
const RAD_TO_DEG = 180 / Math.PI;
// Un plano apaisado (típico de un depto) en 144 px de ancho queda muy bajito:
// la tarjeta se ensancha un poco para esos.
const CARD_W = 164;
const CARD_W_WIDE = 216;

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

function saveFlag(key: string, value: boolean) {
  try { window.localStorage.setItem(key, value ? '1' : '0'); } catch { /* modo privado: no se recuerda */ }
}

// Celular, o una pantalla baja (celular apaisado): ahí el plano abierto no entra.
const isPhone = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px), (max-height: 500px)').matches;

interface TourMiniMapProps {
  model: MiniMapModel;
  currentNodeId: string | null;
  onGo: (nodeId: string) => void;
  /** Suscripción al yaw de la cámara (radianes), para girar el cono de la vista actual. */
  subscribeYaw: (listener: (yaw: number) => void) => () => void;
  /** Posición dentro del visor (clases absolute/left/bottom). */
  className?: string;
  /** Posición calculada (ej. arriba de la barra del recorrido). */
  style?: CSSProperties;
  /**
   * 'glass' (recorrido del proyecto): vidrio translúcido, más grande (hasta
   * 244 px; 190 en el celular, y del ancho del plano si es angosto), con los
   * ambientes siempre marcados, sin el nombre abajo (ya está en la barra del
   * recorrido) y con un aviso si la vista actual no está en el plano.
   */
  variant?: 'card' | 'glass';
}

export default function TourMiniMap({ model, currentNodeId, onGo, subscribeYaw, className = '', style, variant = 'card' }: TourMiniMapProps) {
  const glass = variant === 'glass';
  const t = useT();
  const here = currentNodeId ? model.nodes[currentNodeId] : undefined;
  // En escritorio arranca siempre abierto y en el celular siempre minimizado
  // (no se recuerda entre visitas: se minimiza solo por esa vez).
  const [open, setOpen] = useState(() => !isPhone());
  const [zonesPref, setZonesOn] = useState(() => readFlag(ZONES_KEY, true));
  const zonesOn = glass || zonesPref;
  const [viewFloor, setViewFloor] = useState(() => here?.floorKey ?? model.floors[0].key);
  const [wide, setWide] = useState<Record<string, boolean>>({});

  // Al pasar a una vista de otra planta, el plano salta solo a esa planta
  // (se resuelve en el render comparando contra el nodo anterior).
  const [prevNodeId, setPrevNodeId] = useState(currentNodeId);
  if (currentNodeId !== prevNodeId) {
    setPrevNodeId(currentNodeId);
    if (here) setViewFloor(here.floorKey);
  }

  const floor = model.floors.find(f => f.key === viewFloor) ?? model.floors[0];
  const hereFloor = here ? model.floors.find(f => f.key === here.floorKey) : undefined;
  const currentMarker = floor.markers.find(m => m.nodeId === currentNodeId);
  // El cono de "hacia dónde mirás" va siempre en la vista actual. Sin la
  // dirección calibrada en el admin se toma que el frente de la panorámica
  // (yaw 0) apunta hacia arriba del plano: gira igual con la cámara, y al
  // calibrarla queda exacto.
  const coneHeading = currentMarker ? currentMarker.heading ?? 0 : null;
  const cardW = wide[floor.planImage] ? CARD_W_WIDE : CARD_W;
  // El punto de "estás acá": 16 px en vidrio, como en el diseño.
  const dotHere = glass ? '-left-2 -top-2 w-4 h-4' : '-left-[7px] -top-[7px] w-3.5 h-3.5';
  // En vidrio, la marca del recorrido sobre el plano (con los colores del
  // sitio, la versión oscura de su acento: se lee sobre el plano blanco).
  const accent = glass ? 'var(--tour-mark)' : ACCENT;

  // El cono sigue a la cámara sin pasar por el estado de React: se gira
  // solo cuando la vista cambia (con la cámara quieta no se hace nada).
  const coneRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!open || coneHeading == null) return;
    return subscribeYaw(yaw => {
      if (coneRef.current) coneRef.current.style.transform = `rotate(${coneHeading + yaw * RAD_TO_DEG}deg)`;
    });
  }, [open, coneHeading, subscribeYaw]);

  const toggleOpen = () => setOpen(o => !o);
  const toggleZones = () => {
    const next = !zonesPref;
    setZonesOn(next);
    saveFlag(ZONES_KEY, next);
  };

  if (!open && glass) {
    return (
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={t('resto.tour.minimapa.mostrar')}
        aria-expanded={false}
        style={style}
        className={`${className} tour-glass z-20 h-12 md:h-[52px] rounded-full px-4 md:px-[18px] flex items-center gap-2 text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tour-fg)]`}
      >
        <MapIcon className="w-[18px] h-[18px] shrink-0" />
        {t('resto.tour.minimapa.titulo')}
      </button>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={t('resto.tour.minimapa.mostrar')}
        aria-expanded={false}
        style={style}
        className={`${className} z-20 min-h-[44px] max-w-[calc(100%-1.25rem)] rounded-full bg-white/95 shadow-[0_8px_24px_rgba(0,0,0,.2)] px-4 py-2.5 flex items-center gap-2.5 text-[13px] md:text-sm font-semibold text-gray-800 hover:bg-white transition-colors`}
      >
        <MapIcon className="w-[18px] h-[18px] shrink-0" />
        <span aria-hidden="true" className="w-2 h-2 rounded-full shrink-0" style={{ background: accent }} />
        {/* En el celular el ambiente ya está en la barra de arriba: la pastilla dice solo "Plano". */}
        <span className="md:hidden">{t('resto.tour.minimapa.titulo')}</span>
        <span className="hidden md:inline truncate">
          {here ? `${here.roomName}${model.floors.length > 1 && hereFloor ? ` · ${hereFloor.short}` : ''}` : t('resto.tour.minimapa.plano')}
        </span>
      </button>
    );
  }

  return (
    <div
      role="region"
      aria-label={t('resto.tour.minimapa.plano')}
      style={glass ? style : { ...style, width: cardW }}
      className={`${className} z-20 p-2.5 flex flex-col gap-2 ${glass
        ? 'tour-glass w-fit min-w-[150px] max-w-[190px] md:max-w-[244px] rounded-[20px] md:rounded-[22px]'
        : 'rounded-[14px] bg-white/[.97] shadow-[0_10px_28px_rgba(0,0,0,.22)] text-gray-800'}`}
    >
      <div className="flex items-center gap-1.5">
        <div className="flex-1 min-w-0">
          {model.floors.length === 1 && (
            <span className={`block pl-1 text-[11px] font-semibold uppercase tracking-[0.08em] truncate ${glass ? 'text-[var(--tour-fg-subtle)]' : 'text-[#6B6A66]'}`}>{t('resto.tour.minimapa.titulo')}</span>
          )}
          {model.floors.length > 1 && (
            <div role="group" aria-label={t('resto.tour.minimapa.planta')} className={`grid gap-[3px] p-[3px] ${glass ? 'rounded-xl bg-[var(--tour-raise)]' : 'rounded-[10px] bg-[#EFEEEA]'}`} style={{ gridTemplateColumns: `repeat(${model.floors.length}, minmax(0, 1fr))` }}>
              {model.floors.map(f => {
                const active = f.key === floor.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setViewFloor(f.key)}
                    aria-pressed={active}
                    aria-label={f.label}
                    title={f.label}
                    className={`rounded-lg px-1 text-xs font-semibold flex items-center justify-center gap-[5px] transition-colors ${glass ? 'h-8 md:h-[30px] font-bold' : 'py-[7px]'} ${active
                      ? `${glass ? 'bg-[var(--tour-tab)] text-[var(--tour-fg)]' : 'bg-white text-gray-900'} shadow-[0_1px_3px_rgba(0,0,0,.12)]`
                      : glass ? 'text-[var(--tour-fg-muted)] hover:text-[var(--tour-fg)]' : 'text-[#55544F] hover:text-gray-900'}`}
                  >
                    {f.short}
                    {here?.floorKey === f.key && <span aria-hidden="true" className={`rounded-full ${glass ? 'w-1.5 h-1.5' : 'w-[7px] h-[7px]'}`} style={{ background: accent }} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {!glass && <button
          type="button"
          onClick={toggleZones}
          aria-pressed={zonesOn}
          aria-label={t('resto.tour.minimapa.zonas')}
          title={t('resto.tour.minimapa.zonas')}
          className={`relative shrink-0 w-[30px] h-[30px] rounded-full border border-[#D6D4CF] flex items-center justify-center transition-colors after:absolute after:-inset-[7px] ${zonesOn ? 'bg-gray-800 text-white' : 'bg-white text-gray-800'}`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="8" height="8" /><rect x="13" y="3" width="8" height="8" /><rect x="3" y="13" width="18" height="8" />
          </svg>
        </button>}
        <button
          type="button"
          onClick={toggleOpen}
          aria-label={t('resto.tour.minimapa.ocultar')}
          aria-expanded={true}
          className={glass
            ? 'tour-bubble shrink-0 w-[38px] h-[38px] md:w-9 md:h-9 rounded-full flex items-center justify-center'
            : 'relative shrink-0 w-[30px] h-[30px] rounded-full bg-[#EFEEEA] text-gray-700 hover:text-gray-900 flex items-center justify-center after:absolute after:-inset-[7px]'}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
        </button>
      </div>

      <div className="flex justify-center">
        {/* La caja del plano es exactamente la de la imagen a su proporción
            natural: los polígonos y puntos están en % de esa caja. */}
        <div className={`relative overflow-hidden bg-[#E4DED6] ${glass ? 'rounded-xl' : 'rounded-md'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={floor.planImage}
            alt=""
            draggable={false}
            onLoad={e => {
              const img = e.currentTarget;
              const isWide = img.naturalWidth > img.naturalHeight * 1.2;
              if (isWide !== !!wide[floor.planImage]) setWide(w => ({ ...w, [floor.planImage]: isWide }));
            }}
            style={glass ? undefined : { maxWidth: cardW - 20 }}
            className={`block w-auto h-auto select-none ${glass ? 'max-w-[170px] md:max-w-[224px] max-h-[min(470px,50cqh,calc(100cqh-200px))]' : 'max-h-[min(276px,38cqh)]'}`}
          />
          {/* Los ambientes son el blanco grande para el mouse/dedo; para el
              teclado y lectores ya está el punto de cada vista (todo ambiente
              delimitado tiene al menos el de su vista principal). */}
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {floor.rooms.filter(r => r.polygon).map(r => {
              const isHere = here?.roomId === r.id && here.floorKey === floor.key;
              const fill = isHere ? 'rgba(192,86,47,0.26)' : zonesOn ? 'rgba(58,59,56,0.07)' : 'transparent';
              const stroke = isHere ? ACCENT : zonesOn ? 'rgba(58,59,56,0.55)' : 'transparent';
              // Un atributo de SVG no lee variables: el ambiente actual en
              // vidrio va por style (sin hover, así que no pisa nada).
              const hereStyle = isHere && glass ? { fill: 'color-mix(in srgb, var(--tour-mark) 26%, transparent)', stroke: accent } : undefined;
              return (
                <polygon
                  key={r.id}
                  points={r.polygon!.map(p => `${p.x},${p.y}`).join(' ')}
                  fill={fill}
                  stroke={stroke}
                  style={hereStyle}
                  strokeWidth={isHere ? 2 : 1.5}
                  strokeDasharray={isHere ? undefined : '4 3'}
                  vectorEffect="non-scaling-stroke"
                  className={`transition-[fill,stroke] duration-200 ${isHere ? '' : 'cursor-pointer hover:fill-[rgba(58,59,56,0.16)] hover:stroke-[#3A3B38]'}`}
                  data-room={r.id}
                  onClick={() => !isHere && onGo(r.nodeIds[0])}
                />
              );
            })}
          </svg>

          {floor.markers.map(mk => {
            const isCur = mk.nodeId === currentNodeId;
            const sameRoom = !isCur && here?.roomId === mk.roomId && here.floorKey === floor.key;
            const info = model.nodes[mk.nodeId];
            const name = info ? (info.count > 1 && info.label ? `${info.roomName} · ${info.label}` : info.roomName) : '';
            return (
              <div key={mk.nodeId} className="absolute w-0 h-0" style={{ left: `${mk.x}%`, top: `${mk.y}%` }}>
                {isCur ? (
                  <>
                    {coneHeading != null && (
                      <svg
                        ref={coneRef}
                        aria-hidden="true"
                        width={glass ? 64 : 52}
                        height={glass ? 64 : 52}
                        viewBox="0 0 72 72"
                        className={`absolute pointer-events-none ${glass ? '-left-8 -top-8' : '-left-[26px] -top-[26px]'}`}
                        style={{ transform: `rotate(${coneHeading}deg)` }}
                      >
                        <path d="M36 36 L14 2 A40 40 0 0 1 58 2 Z" fill={ACCENT} fillOpacity={0.38} style={glass ? { fill: accent } : undefined} />
                      </svg>
                    )}
                    <span aria-hidden="true" className={`absolute rounded-full animate-ping pointer-events-none ${dotHere}`} style={{ background: accent }} />
                    <span aria-hidden="true" className={`absolute rounded-full border-[3px] border-white shadow-[0_1px_4px_rgba(0,0,0,.35)] pointer-events-none ${dotHere}`} style={{ background: accent }} />
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onGo(mk.nodeId)}
                    aria-label={t('resto.tour.minimapa.irA', { nombre: name })}
                    title={name}
                    className={`absolute rounded-full flex items-center justify-center focus-visible:outline-2 focus-visible:outline-gray-900 ${glass ? '-left-3.5 -top-3.5 w-7 h-7' : '-left-3 -top-3 w-6 h-6'}`}
                  >
                    <span
                      className={`rounded-full border-2 shadow-[0_1px_2px_rgba(0,0,0,.25)] ${glass ? 'w-[11px] h-[11px]' : 'w-[9px] h-[9px]'}`}
                      style={{ background: sameRoom ? accent : '#FFFFFF', borderColor: sameRoom ? '#FFFFFF' : '#3A3B38' }}
                    />
                  </button>
                )}
              </div>
            );
          })}

          {glass && currentNodeId && !here && (
            <div className="absolute inset-0 bg-[var(--tour-veil)] flex items-center justify-center p-3.5 text-center text-[13px] font-semibold leading-snug text-[var(--tour-fg-muted)]">
              {t('resto.tour.minimapa.sinUbicar')}
            </div>
          )}
        </div>
      </div>

      {here && !glass && (
        <div aria-live="polite" className="flex flex-col gap-0.5 px-0.5">
          <span className="text-xs font-bold truncate">{here.roomName}</span>
          {here.count > 1 && (
            <span className="text-[11px] text-[#6B6A66] truncate">
              {t('resto.tour.minimapa.vista', { n: here.index + 1, total: here.count })}{here.label ? ` · ${here.label}` : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function MapIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" /><path d="M9 4v14M15 6v14" />
    </svg>
  );
}
