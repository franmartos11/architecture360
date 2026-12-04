import type { Unit } from '@/types';
import type { T } from '@/lib/i18n/t';
import type { Locale } from '@/lib/i18n/locales';
import { getStatusColor, orientationLabel, unitIsDwelling } from '@/lib/units';

// Piezas compartidas por los dos paneles de unidad de escritorio: el del
// plano del piso (FloorPlanViewer) y el lateral de la ficha (UnitViewer).
// Así los dos se ven igual: mismos botones, mismos íconos y la misma lista
// de características.

/** Un solo sistema de botones: primario relleno (texto claro), secundario con borde; mismo alto. */
export const PRIMARY_BTN = 'h-10 flex items-center justify-center gap-1.5 rounded-[9px] bg-[var(--theme-accent-strong)] text-[var(--theme-text-on-accent-strong)] font-semibold text-[13px] transition-[filter] hover:brightness-110';
export const SECONDARY_BTN = 'h-10 flex items-center justify-center gap-1.5 rounded-[9px] border border-[#CFC7BC] bg-white text-[#2B2A28] font-medium text-[13px] transition-colors hover:bg-gray-50';
/** Link de texto con flechita ("Ver ubicación y alrededores ›"). */
export const PANEL_LINK = 'hit-44 min-h-8 flex items-center gap-1 text-[12.5px] font-semibold text-[var(--theme-accent-strong)] underline underline-offset-[3px] hover:no-underline';
/** Rótulo en mayúsculas chicas ("CARACTERÍSTICAS", "SIGUIENTE DISPONIBLE"). */
export const PANEL_CAPTION = 'text-[10px] font-semibold tracking-[0.14em] uppercase text-[#6B655D]';

/** Tinta del texto del estado: más oscura que el punto, para que se lea sobre blanco. */
const STATUS_INK: Record<string, string> = { available: '#2E7D4F', reserved: '#A16207', sold: '#B91C1C' };
export const statusInk = (status: string) => STATUS_INK[status] ?? getStatusColor(status);

export function ChevronSmall({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
  );
}

// ── Íconos de las características (los de la propuesta, a 15 px) ──
export type FeatureIcon =
  | 'area' | 'bed' | 'bath' | 'garage' | 'orientation' | 'lot' | 'balcony' | 'external' | 'extra'
  | 'height' | 'stairs' | 'room' | 'tag' | 'fee';
const featureSvg = (d: React.ReactNode) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);
export const FEATURE_ICONS: Record<FeatureIcon, React.ReactNode> = {
  area: featureSvg(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />),
  bed: featureSvg(<path d="M3 18v-7h18v7M3 14h18M6 11V7h12v4" />),
  bath: featureSvg(<path d="M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM6 12V5a2 2 0 0 1 4 0" />),
  garage: featureSvg(<path d="M5 16h14M6 16l1.5-5h9L18 16M7 16v2M17 16v2" />),
  orientation: featureSvg(<><circle cx="12" cy="12" r="9" /><path d="M14.5 9.5l-1.5 4-4 1.5 1.5-4z" /></>),
  lot: featureSvg(<path d="M3 20h18M5 20V9l7-5 7 5v11" />),
  balcony: featureSvg(<path d="M4 20h16M5 20v-6h14v6M9 14v6M15 14v6M8 14V5h8v9" />),
  external: featureSvg(<path d="M12 21v-6M8 15h8l-4-11zM4 21h16" />),
  extra: featureSvg(<path d="M4 20h16M6 20V8h5v12M13 20V4h5v16" />),
  height: featureSvg(<path d="M12 4v16M9 7l3-3 3 3M9 17l3 3 3-3M4 4h3M4 20h3" />),
  stairs: featureSvg(<path d="M4 20h5v-5h5v-5h6V4" />),
  room: featureSvg(<><path d="M6 21V4h12v17M4 21h16" /><circle cx="14.5" cy="12.5" r="0.6" fill="currentColor" /></>),
  tag: featureSvg(<><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1.2" /></>),
  fee: featureSvg(<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3" />),
};

export type UnitFeature = { icon: FeatureIcon; label: string };

/** Características principales de una unidad, en el orden del panel. */
export function unitFeatures(unit: Unit, unitIsLand: boolean, t: T, locale: Locale): UnitFeature[] {
  const dwelling = !unitIsLand && unitIsDwelling(unit);
  const orientation = orientationLabel(unit.orientation, locale);
  return [
    // Cubiertos y totales solo si son distintos: iguales repetían el número.
    !unitIsLand && unit.innerArea > 0
      ? { icon: 'area', label: t('plano.m2Cubiertos', { m2: unit.innerArea }) }
      : unit.totalArea > 0 ? { icon: 'area', label: t('plano.m2Totales', { m2: unit.totalArea }) } : null,
    !unitIsLand && unit.innerArea > 0 && unit.totalArea > unit.innerArea
      ? { icon: 'area', label: t('plano.m2Totales', { m2: unit.totalArea }) } : null,
    dwelling
      ? { icon: 'bed', label: unit.bedrooms === 0 ? t('plano.monoambiente') : t('plano.dormitorios', { count: unit.bedrooms }) } : null,
    dwelling && unit.bathrooms > 0 ? { icon: 'bath', label: t('plano.banos', { count: unit.bathrooms }) } : null,
    dwelling
      ? { icon: 'garage', label: (unit.garageSpaces ?? 0) === 0 ? t('plano.sinCochera') : t('plano.cocheras', { count: unit.garageSpaces ?? 0 }) } : null,
    orientation ? { icon: 'orientation', label: t('plano.orientacionValor', { o: orientation }) } : null,
    !unitIsLand && (unit.lotSize ?? 0) > 0 ? { icon: 'lot', label: t('plano.loteM2', { m2: unit.lotSize! }) } : null,
    !unitIsLand && unit.balconyArea > 0 ? { icon: 'balcony', label: t('plano.balconM2', { m2: unit.balconyArea }) } : null,
    !unitIsLand && unit.externalArea > 0 ? { icon: 'external', label: t('plano.areaExterna', { m2: unit.externalArea }) } : null,
    !unitIsLand && unit.hasServiceRoom ? { icon: 'extra', label: t('plano.cuartoServicio') } : null,
  ].filter(Boolean) as UnitFeature[];
}

/** Grilla de dos columnas con ícono, como en la propuesta. */
export function FeatureGrid({ features }: { features: UnitFeature[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[12.5px] text-[#2B2A28]">
      {features.map(f => (
        <li key={f.label} className="flex items-start gap-2">
          <span className="shrink-0 text-[#6B655D]" aria-hidden="true">{FEATURE_ICONS[f.icon]}</span>
          <span className="min-w-0">{f.label}</span>
        </li>
      ))}
    </ul>
  );
}
