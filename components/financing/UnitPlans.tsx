'use client';

import { useState } from 'react';
import LeadCaptureModal from '@/components/ui/LeadCaptureModal';
import { useContactModal } from '@/hooks/useContactModal';
import { planLeadMessage, type FinancingPlan } from '@/lib/financing';
import { PlanBreakdown, PlanSelector } from './PlanBreakdown';
import type { Unit } from '@/types';
import { useLocale, useT } from '@/lib/i18n/client';

// Planes de pago sobre el precio de una unidad, en el bloque "Cuota" de la
// ficha en celular: selector, desglose y "Consultar por este plan".
export default function UnitPlans({ plans, price, currency, projectSlug, unit }: {
  plans: FinancingPlan[];
  price: number;
  currency: string;
  projectSlug: string;
  unit: Unit;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [planId, setPlanId] = useState(plans[0].id);
  const contactModal = useContactModal();
  const plan = plans.find(p => p.id === planId) ?? plans[0];
  const leadMessage = planLeadMessage(plan, price, currency, t('resto.financiacion.msgSujetoUnidad', { nombre: unit.name }), locale);
  return (
    <div className="flex flex-col gap-4">
      <PlanSelector plans={plans} value={plan.id} onChange={setPlanId} />
      <PlanBreakdown plan={plan} price={price} currency={currency} />
      <button
        type="button"
        onClick={() => contactModal.open(undefined, { unit, message: leadMessage })}
        className="min-h-11 w-full rounded-xl bg-[#1A1D21] text-white text-[15px] font-semibold"
      >
        {t('resto.financiacion.consultarPlan')}
      </button>
      <LeadCaptureModal
        isOpen={contactModal.isOpen}
        onClose={contactModal.close}
        unit={unit}
        projectSlug={projectSlug}
        initialMessage={leadMessage}
      />
    </div>
  );
}
