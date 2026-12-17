'use client';

import { useState } from 'react';
import { formatPrice } from '@/lib/units';
import Dialog from '@/components/ui/Dialog';
import LeadCaptureModal from '@/components/ui/LeadCaptureModal';
import { useContactModal } from '@/hooks/useContactModal';
import { useCalculatorSettings, type CalculatorSettings } from '@/hooks/useCalculatorSettings';
import { planLeadMessage, type FinancingPlan } from '@/lib/financing';
import { PlanBreakdown, PlanSelector } from '@/components/financing/PlanBreakdown';
import type { Unit } from '@/types';
import { useLocale, useT } from '@/lib/i18n/client';
import { DownPaymentInput, useRateLabel, useSimulator } from '@/components/financing/Simulator';

interface MortgageCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  unitPrice: number;
  currency?: string;
  projectSlug: string;
  /** Para el formulario de "Consultar por este plan" (y la analítica). */
  unit?: Unit;
}

// Calculadora de la ficha de la unidad. Con planes de pago en pozo cargados
// muestra los planes sobre el precio de la unidad; si no, el simulador
// hipotecario. La configuración es la misma que usa el Cotizador del sitio.
export default function MortgageCalculatorModal(props: MortgageCalculatorModalProps) {
  const settings = useCalculatorSettings(props.projectSlug);
  const [leadMessage, setLeadMessage] = useState<string | undefined>();
  const contactModal = useContactModal();
  const plans = settings?.financingPlans ?? [];
  const t = useT();

  return (
    <>
      <Dialog
        open={props.isOpen}
        onClose={props.onClose}
        title={plans.length ? t('sitio.hipoteca.planesTitulo') : t('sitio.hipoteca.calculadoraTitulo')}
        description={plans.length ? t('sitio.hipoteca.planesBajada') : t('sitio.hipoteca.calculadoraBajada')}
      >
        {!settings ? null : plans.length > 0 ? (
          <PlansContent
            {...props}
            plans={plans}
            onConsult={message => { props.onClose(); setLeadMessage(message); contactModal.open(undefined, { unit: props.unit ?? null, message }); }}
          />
        ) : (
          <MortgageContent {...props} settings={settings} />
        )}
      </Dialog>
      <LeadCaptureModal
        isOpen={contactModal.isOpen}
        onClose={contactModal.close}
        unit={props.unit ?? null}
        projectSlug={props.projectSlug}
        initialMessage={leadMessage}
      />
    </>
  );
}

function PlansContent({ unitPrice, currency = 'USD', unit, plans, onConsult }: MortgageCalculatorModalProps & { plans: FinancingPlan[]; onConsult: (message: string) => void }) {
  const [planId, setPlanId] = useState(plans[0].id);
  const plan = plans.find(p => p.id === planId) ?? plans[0];
  const t = useT();
  const { locale } = useLocale();
  return (
    <div className="space-y-6">
      <div className="flex justify-between items-end pb-4 border-b border-gray-100">
        <span className="text-sm font-medium text-gray-500">{t('sitio.hipoteca.precioUnidad')}</span>
        <span className="text-xl font-bold text-gray-900">{formatPrice(unitPrice, currency, locale)}</span>
      </div>
      <PlanSelector plans={plans} value={plan.id} onChange={setPlanId} />
      <PlanBreakdown plan={plan} price={unitPrice} currency={currency} />
      <button
        type="button"
        onClick={() => onConsult(planLeadMessage(plan, unitPrice, currency, unit ? t('sitio.lead.msgSujetoUnidad', { nombre: unit.name }) : undefined, locale))}
        className="w-full py-3.5 rounded-xl bg-gray-900 hover:bg-black text-white font-semibold transition-colors"
      >
        {t('sitio.hipoteca.consultarPlan')}
      </button>
      <p className="text-[10px] text-center text-gray-400 leading-tight">
        {t('sitio.hipoteca.planesAviso')}
      </p>
    </div>
  );
}

function MortgageContent({ unitPrice, currency = 'USD', settings }: MortgageCalculatorModalProps & { settings: CalculatorSettings }) {
  const sim = useSimulator(unitPrice, settings);
  const rate = useRateLabel(settings);
  const t = useT();
  const { locale } = useLocale();
  const ready = !sim.belowMin;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-end pb-4 border-b border-gray-100">
        <span className="text-sm font-medium text-gray-500">{t('sitio.hipoteca.precioUnidad')}</span>
        <span className="text-xl font-bold text-gray-900">{formatPrice(unitPrice, currency, locale)}</span>
      </div>

      <DownPaymentInput
        sim={sim}
        currency={currency}
        className="flex flex-col gap-2"
        label={<span className="text-sm font-semibold text-gray-700">{t('simulador.anticipo')} ({currency})</span>}
        inputClassName="h-11 px-3 rounded-lg border border-gray-300 text-base font-medium text-gray-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-500/30 aria-[invalid]:border-red-600"
        noteClassName="m-0 text-xs text-gray-500"
        errorClassName="m-0 text-xs font-medium text-red-700"
      />

      <div className="flex flex-col gap-2" role="group" aria-label={t('simulador.cuotas')}>
        <span className="text-sm font-semibold text-gray-700">{t('simulador.cuotas')}</span>
        <div className="flex flex-wrap gap-2">
          {sim.options.map(n => {
            const on = n === sim.installments;
            return (
              <button
                key={n}
                type="button"
                aria-pressed={on}
                onClick={() => sim.setInstallments(n)}
                className={`h-10 px-3.5 rounded-lg border text-sm font-semibold transition-colors ${on ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-900 border-gray-300 hover:border-gray-500'}`}
              >
                {t('simulador.nCuotas', { count: n })}
              </button>
            );
          })}
        </div>
      </div>

      <div className="bg-gray-900 rounded-xl p-5 text-white flex justify-between items-center gap-4 shadow-lg">
        <div>
          <p className="text-xs text-gray-400 mb-1 uppercase tracking-wider font-semibold">{t('sitio.hipoteca.cuotaEstimada')}</p>
          <p data-testid="cuota" className="text-3xl font-bold tracking-tight tabular-nums">{ready ? formatPrice(sim.payment ?? 0, currency, locale) : '—'}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] text-gray-400">{rate}</p>
          <p className="text-[10px] text-gray-400">{t('sitio.hipoteca.monto', { monto: ready ? formatPrice(sim.loan, currency, locale) : '—' })}</p>
        </div>
      </div>
      {ready && sim.loan === 0 && <p className="text-xs text-gray-500">{t('simulador.sinFinanciar')}</p>}

      <p className="text-[10px] text-center text-gray-400 leading-tight">
        {t('sitio.hipoteca.aviso')}
      </p>
    </div>
  );
}
