'use client';

import { useCalculatorSettings } from '@/hooks/useCalculatorSettings';
import UnitPlans from '@/components/financing/UnitPlans';
import { DownPaymentInput, useRateLabel, useSimulator } from '@/components/financing/Simulator';
import { formatPrice } from '@/lib/units';
import { useLocale, useT } from '@/lib/i18n/client';
import type { CalculatorSettings } from '@/hooks/useCalculatorSettings';
import type { Unit } from '@/types';

// Cuota en la ficha del celular. Misma fuente que MortgageCalculatorModal
// (/api/settings, vía useCalculatorSettings). Con planes de pago en pozo
// cargados muestra los planes; si no, el simulador del proyecto: anticipo
// desde el mínimo, cuotas hasta el máximo y la tasa fija (se muestra, no se elige).
export default function QuotaCalculator({ price, currency, projectSlug, unit }: { price: number; currency: string; projectSlug: string; unit: Unit }) {
  const t = useT();
  const { locale } = useLocale();
  const settings = useCalculatorSettings(projectSlug);
  if (!settings) return null;

  if (settings.financingPlans.length > 0) {
    return (
      <section aria-labelledby="unit-m-cuota" className="flex flex-col gap-3.5 px-4 py-[18px] rounded-2xl border border-[#E6E8EB]">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="unit-m-cuota" className="m-0 text-lg font-bold">{t('unidad.m.planesDePago')}</h2>
          <span className="text-xs text-[#5B6472] whitespace-nowrap">{t('unidad.m.sobre', { precio: formatPrice(price, currency, locale) })}</span>
        </div>
        <UnitPlans plans={settings.financingPlans} price={price} currency={currency} projectSlug={projectSlug} unit={unit} />
      </section>
    );
  }
  return <Simulator price={price} currency={currency} settings={settings} />;
}

function Simulator({ price, currency, settings }: { price: number; currency: string; settings: CalculatorSettings }) {
  const t = useT();
  const { locale } = useLocale();
  const sim = useSimulator(price, settings);
  const rate = useRateLabel(settings);
  const ready = !sim.belowMin;

  return (
    <section aria-labelledby="unit-m-cuota" className="flex flex-col gap-3.5 px-4 py-[18px] rounded-2xl border border-[#E6E8EB]">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="unit-m-cuota" className="m-0 text-lg font-bold">{t('unidad.m.calculaCuota')}</h2>
        <span className="text-xs text-[#5B6472] whitespace-nowrap">{t('unidad.m.sobre', { precio: formatPrice(price, currency, locale) })}</span>
      </div>
      <DownPaymentInput
        sim={sim}
        currency={currency}
        className="flex flex-col gap-2"
        label={<span className="text-[13px] font-semibold">{t('simulador.anticipo')} ({currency})</span>}
        inputClassName="h-11 px-3 rounded-[10px] border border-[#D5D9DE] text-base font-medium text-gray-900 outline-none focus:border-gray-900 aria-[invalid]:border-red-600"
        noteClassName="m-0 text-xs text-[#5B6472]"
        errorClassName="m-0 text-xs font-medium text-red-700"
      />
      <OptionRow label={t('simulador.cuotas')} options={sim.options} value={sim.installments} format={v => String(v)} onChange={sim.setInstallments} />
      <div className="flex items-end justify-between gap-3 pt-3.5 border-t border-[#ECEEF1]">
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="text-xs text-[#5B6472]">{t('unidad.m.cuotaMensual')}</span>
          <span data-testid="cuota" className="text-[26px] leading-[30px] font-bold tabular-nums">{ready ? formatPrice(sim.payment ?? 0, currency, locale) : '—'}</span>
        </div>
        <div className="flex flex-col gap-0.5 text-right text-xs text-[#5B6472] tabular-nums">
          <span>{t('simulador.nCuotas', { count: sim.installments })}</span>
          <span>{t('unidad.m.financias', { precio: ready ? formatPrice(sim.loan, currency, locale) : '—' })}</span>
          <span>{rate}</span>
        </div>
      </div>
      {ready && sim.loan === 0 && <p className="m-0 text-xs text-[#5B6472]">{t('simulador.sinFinanciar')}</p>}
      <p className="m-0 text-xs leading-[17px] text-[#5B6472]">
        {t('unidad.m.aviso')}
      </p>
    </section>
  );
}

function OptionRow({ label, options, value, format, onChange }: {
  label: string;
  options: number[];
  value: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={label}>
      <span className="text-[13px] font-semibold">{label}</span>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(o => {
          const on = o === value;
          return (
            <button
              key={o}
              type="button"
              onClick={() => onChange(o)}
              aria-pressed={on}
              className={`h-11 rounded-[10px] text-sm font-semibold border transition-colors ${on ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-900 border-[#D5D9DE]'}`}
            >
              {format(o)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
