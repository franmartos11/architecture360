import type { ReactNode } from 'react';
import { initials } from '@/lib/initials';

// Piezas visuales del panel de un proyecto, sacadas del diseño (Dashboard,
// Ficha, Leads, Configuración…). Los colores salen del tema `.atrium-ui`
// (ver app/globals.css): gray-* y brand-* ya son los tonos del diseño.

/** Encabezado de pantalla: "VISIÓN GENERAL", título grande en Archivo, bajada y acciones a la derecha. */
export function PageHeader({ eyebrow, title, description, actions, back, size = 'display', hideTitle = false }: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Link de vuelta arriba del eyebrow (ej. "← Proyecto"). */
  back?: ReactNode;
  /** display: título grande de las pantallas del proyecto. screen: Inter 24/600, como las pantallas de empresa y Plataforma. */
  size?: 'display' | 'screen';
  /** Título solo para lectores de pantalla: en las pantallas con menú a la izquierda, el menú ya dice dónde estás. */
  hideTitle?: boolean;
}) {
  const screen = size === 'screen';
  return (
    <div className={`flex ${hideTitle ? 'items-center' : 'items-end'} justify-between gap-x-6 gap-y-4 flex-wrap`}>
      <div className={`min-w-0 flex flex-col ${screen ? 'gap-1' : 'gap-2.5'} flex-[1_1_420px]`}>
        {back && <div className="text-[13px] text-gray-600">{back}</div>}
        {eyebrow && <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-gray-500">{eyebrow}</p>}
        <h1 className={hideTitle ? 'sr-only' : screen ? 'm-0 font-sans text-2xl font-semibold text-gray-900' : 'm-0 text-[34px] sm:text-[44px] leading-[1.05] font-semibold text-gray-900'}>{title}</h1>
        {description && <p className={hideTitle ? screenLeadClass : screen ? 'm-0 text-sm text-gray-600' : 'm-0 text-[15px] leading-relaxed text-gray-600 max-w-[640px]'}>{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}

/**
 * Línea de arriba de las pantallas con menú a la izquierda (empresa y Plataforma): hace de título
 * visible. El nombre de la sección ya está en el menú, así que queda solo en un h1 para lectores.
 */
export const screenLeadClass = 'm-0 text-lg sm:text-xl font-semibold leading-snug text-gray-900';

/** Tarjeta blanca del diseño (borde #E4E0D8, radio 14–16). */
export function Card({ children, className = '', padded = true }: { children: ReactNode; className?: string; padded?: boolean }) {
  return <div className={`rounded-2xl border border-gray-200 bg-white ${padded ? 'p-5 sm:p-6' : ''} ${className}`}>{children}</div>;
}

/** Título de tarjeta con link/acción a la derecha ("Inventario · 48 unidades … Ver inventario →"). */
export function CardHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <h2 className="m-0 text-[15px] font-semibold text-gray-900">{title}</h2>
      {action && <div className="text-[13px] font-semibold text-gray-900 [&_a]:underline [&_a]:underline-offset-2">{action}</div>}
    </div>
  );
}

/**
 * Fila de formulario de la Ficha: título + explicación a la izquierda,
 * campos a la derecha, separada por una línea.
 */
export function SectionRow({ title, description, badge, children, first }: { title: string; description?: ReactNode; badge?: ReactNode; children: ReactNode; first?: boolean }) {
  return (
    <section className={`grid gap-x-8 gap-y-4 md:grid-cols-[220px_minmax(0,1fr)] ${first ? '' : 'pt-7 border-t border-gray-200'}`}>
      <div className="flex flex-col gap-1.5">
        <h2 className="m-0 text-[15px] font-semibold text-gray-900">{title}</h2>
        {description && <p className="m-0 text-[13px] leading-relaxed text-gray-600">{description}</p>}
        {badge && <div className="mt-1">{badge}</div>}
      </div>
      <div className="min-w-0 flex flex-col gap-3.5">{children}</div>
    </section>
  );
}

/** Franja de cifras (KPIs) en una tarjeta dividida. */
export function StatStrip({ stats }: { stats: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'default' | 'warn' }[] }) {
  return (
    <div className="grid rounded-2xl border border-gray-200 bg-white overflow-hidden" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))' }}>
      {stats.map((s, i) => (
        <div key={s.label} className={`px-5 sm:px-6 py-5 flex flex-col gap-1.5 border-gray-200 ${i > 0 ? 'border-t sm:border-t-0 sm:border-l' : ''} ${s.tone === 'warn' ? 'bg-amber-50' : ''}`}>
          <span className={`text-xs ${s.tone === 'warn' ? 'text-amber-800 font-semibold' : 'text-gray-700'}`}>{s.label}</span>
          <span className="font-display text-[26px] sm:text-[32px] leading-none font-semibold text-gray-900">{s.value}</span>
          {s.hint && <span className="text-xs text-gray-600">{s.hint}</span>}
        </div>
      ))}
    </div>
  );
}

/** Pastilla de estado ("Nuevo", "Contactado", "Requerido para publicar"…). */
export function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'dark' | 'green' | 'warn' }) {
  const tones = {
    neutral: 'bg-gray-100 text-gray-700 border border-gray-200',
    dark: 'bg-brand-700 text-white',
    green: 'bg-brand-100 text-brand-800',
    warn: 'bg-amber-100 text-amber-800',
  };
  return <span className={`inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${tones[tone]}`}>{children}</span>;
}

/** Insignia cuadrada del rediseño (radio 6, 12/500): estados, planes, rótulos. */
export function Badge({ tone = 'neutral', dot = false, children }: { tone?: 'neutral' | 'new' | 'danger' | 'warn' | 'ok' | 'dark'; dot?: boolean; children: ReactNode }) {
  const tones = {
    new: 'bg-amber-50 text-amber-800',
    neutral: 'bg-gray-100 text-gray-700',
    danger: 'bg-red-50 text-red-700',
    warn: 'bg-amber-100 text-amber-800',
    ok: 'bg-brand-50 text-brand-700',
    dark: 'bg-gray-900 text-white',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-px text-xs font-medium whitespace-nowrap ${tones[tone]}`}>
      {dot && <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** Círculo con iniciales (nombre o, si no hay, mail). */
export function Avatar({ name, email, tone = 'gray', size = 32 }: { name: string | null; email?: string | null; tone?: 'amber' | 'green' | 'gray'; size?: 28 | 32 | 40 }) {
  const tones = { amber: 'bg-amber-50', green: 'bg-brand-50', gray: 'bg-gray-100' };
  const font = size === 40 ? 'text-sm' : size === 32 ? 'text-xs' : 'text-[11px]';
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-gray-800 ${tones[tone]} ${font}`}
      style={{ width: size, height: size }}
    >
      {initials(name, email)}
    </span>
  );
}

const iconButtonClass = 'inline-flex shrink-0 items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-100 hover:text-gray-900 transition-colors';

/** Botón cuadrado de ícono (44 px en celu, 36 desde `sm`). Con `href` es un link. */
export function IconButton({ label, href, onClick, children }: { label: string; href?: string; onClick?: () => void; children: ReactNode }) {
  if (href) {
    const external = /^https?:\/\//i.test(href);
    return (
      <a href={href} aria-label={label} title={label} className={iconButtonClass} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={iconButtonClass}>
      {children}
    </button>
  );
}

/** Barra de avance de 6 px (pista gray-100, relleno brand-700; `warn` en ámbar). */
export function ProgressBar({ value, max, tone = 'default' }: { value: number; max: number; tone?: 'default' | 'warn' }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(Math.max(value, 0), max)} className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden">
      <div className={`h-full rounded-full ${tone === 'warn' ? 'bg-amber-600' : 'bg-brand-700'}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export const btnPrimary = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-[10px] bg-gray-900 text-white text-sm font-semibold hover:bg-black disabled:bg-gray-200 disabled:text-gray-400 transition-colors';
export const btnSecondary = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-[10px] border border-gray-300 bg-white text-gray-900 text-sm font-medium hover:border-gray-400 disabled:opacity-50 transition-colors';
export const btnGreen = 'inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl bg-brand-700 text-white text-sm font-semibold hover:bg-brand-800 transition-colors';
export const fieldClass = 'w-full min-h-[44px] px-3.5 rounded-[10px] border border-gray-300 bg-white text-sm text-gray-900 outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-500/30 placeholder:text-gray-400';

/** Segmented del diseño (7 días / 30 días / Todo…), con la pastilla que se
 *  desliza. Vive aparte porque es de cliente: este archivo no lo es y lo
 *  importan también pantallas del servidor. */
export { default as SegmentedTabs } from './SegmentedTabs';
