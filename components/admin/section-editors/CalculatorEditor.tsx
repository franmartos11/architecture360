'use client';

import { useState, useEffect } from 'react';
import Loaded from '@/components/ui/Loaded';
import { EditorSkeleton } from '@/components/admin/PanelSkeletons';
import { useToast } from '@/components/ui/ToastProvider';
import { useActiveProjectId, withActiveProject } from '@/lib/active-project-context';
import { fetchProjectPreview } from '@/lib/preview-fetch';
import { useProjectTypeConfig } from '@/lib/project-type-context';
import { resolveSectionList } from '@/lib/project-sections';
import { btnPrimary } from '@/components/admin/panel-ui';
import { invalidateCalculatorSettings } from '@/hooks/useCalculatorSettings';
import { SIMULATOR_DEFAULTS, type SimulatorSettings } from '@/lib/mortgage';
import { formatPrice } from '@/lib/units';

type Settings = SimulatorSettings;
const KEYS: (keyof Settings)[] = ['interestRate', 'rateType', 'maxInstallments', 'downPaymentMode', 'minDownPayment', 'minDownPaymentAmount', 'currency'];

const selectClass = 'min-h-[44px] rounded-[10px] border border-gray-300 bg-white px-3 text-sm text-gray-900 outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-500/30';

// Parámetros del simulador de cuotas (diseño "Configuración · Comercial"):
// moneda, tipo de tasa y tasa, cuotas máximas y anticipo mínimo (% del precio
// o monto fijo). Se guardan juntos. El comprador no puede poner menos anticipo
// que el mínimo ni más cuotas que el máximo; la tasa no la elige. Con
// `showSiteToggle` suma el interruptor "Se muestra como sección del sitio",
// que es el mismo enabled de la sección 'calculator' que maneja /admin/sitio
// (por eso no se muestra adentro de Sitio, donde ya está el ojo de la fila).
export default function CalculatorEditor({ onSaved, showSiteToggle }: { onSaved?: () => void; showSiteToggle?: boolean }) {
  const [settings, setSettings] = useState<Settings>(SIMULATOR_DEFAULTS);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sectionConfig, setSectionConfig] = useState<{ key: string; enabled: boolean }[] | null>(null);
  const [togglingSection, setTogglingSection] = useState(false);
  const toast = useToast();
  const activeProjectId = useActiveProjectId();
  const typeConfig = useProjectTypeConfig();

  useEffect(() => {
    fetch(withActiveProject('/api/settings', activeProjectId))
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (data && typeof data.interestRate === 'number') {
          const next: Settings = { ...SIMULATOR_DEFAULTS };
          for (const k of KEYS) if (data[k] !== undefined) (next as unknown as Record<string, unknown>)[k] = data[k];
          setSettings(next);
          setSaved(next);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [activeProjectId]);

  useEffect(() => {
    if (!showSiteToggle) return;
    fetchProjectPreview(withActiveProject('/api/admin/project/preview', activeProjectId))
      .then(data => {
        if (data?.project) {
          setSectionConfig(resolveSectionList(data.project.sectionConfig, typeConfig).map(({ key, enabled }) => ({ key, enabled })));
        }
      })
      .catch(() => {});
  }, [showSiteToggle, activeProjectId, typeConfig]);

  const dirty = !saved || KEYS.some(k => saved[k] !== settings[k]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(withActiveProject('/api/settings', activeProjectId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(KEYS.map(k => [k, settings[k]]))),
      });
      if (res.ok) {
        setSaved(settings);
        invalidateCalculatorSettings();
        toast('Calculadora guardada.');
        onSaved?.();
      } else {
        const data = await res.json().catch(() => ({}));
        toast(data.error ?? 'Error al guardar.', 'error');
      }
    } catch {
      toast('Error de conexión.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const calculatorOn = sectionConfig?.find(s => s.key === 'calculator')?.enabled ?? false;
  const toggleSection = async () => {
    if (!sectionConfig) return;
    const next = sectionConfig.map(s => (s.key === 'calculator' ? { ...s, enabled: !calculatorOn } : s));
    setTogglingSection(true);
    const res = await fetch(withActiveProject('/api/admin/project', activeProjectId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sectionConfig: next }),
    });
    setTogglingSection(false);
    if (res.ok) setSectionConfig(next);
    else {
      const data = await res.json().catch(() => ({}));
      toast(data.error ?? 'No se pudo cambiar la sección.', 'error');
    }
  };

  type NumberKey = 'interestRate' | 'maxInstallments' | 'minDownPayment' | 'minDownPaymentAmount';
  const field = (label: string, suffix: string, key: NumberKey, opts: { step: string; min: number; max: number }) => (
    <label className="flex flex-col gap-1.5 min-w-0">
      <span className="text-xs font-medium text-gray-700">{label}</span>
      <span className="flex items-center min-h-[44px] rounded-[10px] border border-gray-300 bg-white focus-within:border-brand-700 focus-within:ring-2 focus-within:ring-brand-500/30">
        <input
          type="number" inputMode="decimal" step={opts.step} min={opts.min} max={opts.max} required
          aria-label={label}
          value={Number.isFinite(settings[key]) ? settings[key] : ''}
          onChange={e => setSettings(s => ({ ...s, [key]: Number(e.target.value) }))}
          className="flex-1 min-w-0 h-full px-3 text-sm text-gray-900 bg-transparent outline-none"
        />
        <span className="pr-3 text-xs text-gray-500">{suffix}</span>
      </span>
    </label>
  );

  return (
    <Loaded loading={loading} skeleton={<EditorSkeleton rows={2} padded={false} />}>
    <form onSubmit={handleSave} className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold text-gray-900">Calculadora financiera</span>
          <span className="text-xs text-gray-600">
            {showSiteToggle ? 'Se muestra como sección del sitio' : 'Estos valores se usan para proyectar las cuotas que ve el comprador.'}
          </span>
        </div>
        {showSiteToggle && sectionConfig && (
          <button
            type="button" role="switch" aria-checked={calculatorOn} aria-label="Mostrar la calculadora en el sitio"
            onClick={toggleSection} disabled={togglingSection}
            className={`relative shrink-0 w-11 h-7 rounded-full transition-colors disabled:opacity-60 ${calculatorOn ? 'bg-brand-700' : 'bg-gray-300'}`}
          >
            <span className={`absolute top-[3px] w-[22px] h-[22px] rounded-full bg-white shadow transition-[left] ${calculatorOn ? 'left-[19px]' : 'left-[3px]'}`} />
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 min-w-0">
          <span className="text-xs font-medium text-gray-700">Moneda</span>
          <select
            aria-label="Moneda"
            value={settings.currency ?? ''}
            onChange={e => setSettings(s => ({ ...s, currency: e.target.value === 'USD' || e.target.value === 'ARS' ? e.target.value : null }))}
            className={selectClass}
          >
            <option value="">La de cada unidad</option>
            <option value="USD">Dólares (USD)</option>
            <option value="ARS">Pesos (ARS)</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 min-w-0">
          <span className="text-xs font-medium text-gray-700">Tipo de tasa</span>
          <select
            aria-label="Tipo de tasa"
            value={settings.rateType}
            onChange={e => setSettings(s => ({ ...s, rateType: e.target.value === 'TEA' ? 'TEA' : 'TNA' }))}
            className={selectClass}
          >
            <option value="TNA">TNA (nominal anual)</option>
            <option value="TEA">TEA (efectiva anual)</option>
          </select>
        </label>
        {field('Tasa', '%', 'interestRate', { step: '0.01', min: 0, max: 1000 })}
        {field('Cuotas máximas', 'cuotas', 'maxInstallments', { step: '1', min: 1, max: 600 })}
        <label className="flex flex-col gap-1.5 min-w-0">
          <span className="text-xs font-medium text-gray-700">Anticipo mínimo en</span>
          <select
            aria-label="Anticipo mínimo en"
            value={settings.downPaymentMode}
            onChange={e => setSettings(s => ({ ...s, downPaymentMode: e.target.value === 'amount' ? 'amount' : 'pct' }))}
            className={selectClass}
          >
            <option value="pct">% del precio</option>
            <option value="amount">Monto fijo</option>
          </select>
        </label>
        {settings.downPaymentMode === 'amount'
          ? field('Anticipo mínimo', settings.currency ?? '$', 'minDownPaymentAmount', { step: '1', min: 0, max: 1e12 })
          : field('Anticipo mínimo', '%', 'minDownPayment', { step: '1', min: 0, max: 100 })}
      </div>
      <p className="m-0 text-xs text-gray-600">
        {settings.downPaymentMode === 'amount' && settings.minDownPaymentAmount > 0 && settings.currency
          ? `El comprador no puede poner menos de ${formatPrice(settings.minDownPaymentAmount, settings.currency)} de anticipo ni más de ${settings.maxInstallments} cuotas. `
          : 'El comprador no puede poner menos anticipo que el mínimo ni más cuotas que el máximo. '}
        {settings.rateType === 'TEA'
          ? 'Con TEA, la tasa mensual es la equivalente: (1 + TEA)^(1/12) − 1.'
          : 'Con TNA, la tasa mensual es la anual dividida por 12.'}
        {settings.downPaymentMode === 'amount' && !settings.currency && ' Con anticipo en monto fijo conviene fijar la moneda: si no, el monto vale para la moneda de cada unidad.'}
      </p>
      {dirty && (
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className={btnPrimary}>{saving ? 'Guardando…' : 'Guardar calculadora'}</button>
        </div>
      )}
    </form>
    </Loaded>
  );
}
