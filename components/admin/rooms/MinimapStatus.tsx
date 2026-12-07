import type { MinimapReadiness } from '@/lib/tour-minimap';

// Resumen de una línea: si el minimapa de la unidad está listo o qué le falta.

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function minimapStatusText(r: MinimapReadiness): string {
  if (r.complete) return 'Minimapa listo';
  const parts = [
    r.missing.plan > 0 ? plural(r.missing.plan, 'plano de planta', 'planos de planta') : null,
    r.missing.shape > 0 ? plural(r.missing.shape, 'ambiente sin forma', 'ambientes sin forma') : null,
    r.missing.view > 0 ? plural(r.missing.view, 'ambiente sin 360°', 'ambientes sin 360°') : null,
  ].filter(Boolean);
  const head = parts.length > 0 ? `Falta para el minimapa: ${parts.join(' · ')}` : 'Falta para el minimapa: cargar ambientes';
  return r.ready ? head : `${head} — todavía no se ve en el sitio`;
}

export default function MinimapStatus({ readiness }: { readiness: MinimapReadiness }) {
  return (
    <span className={`inline-flex text-xs font-medium rounded-full px-2.5 py-1 ${readiness.complete ? 'bg-brand-100 text-brand-800' : 'bg-amber-50 text-amber-800'}`}>
      {minimapStatusText(readiness)}
    </span>
  );
}
