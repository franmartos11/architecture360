'use client';

import { Clock } from 'lucide-react';
import { TRIAL_WARN_DAYS, trialDaysLeft } from '@/lib/trial';
import { useQuieroSeguir } from './useQuieroSeguir';

// Banda de la prueba de 30 días: va arriba de todas las pantallas del panel
// mientras la empresa está en prueba (el layout no la monta en modo soporte).
// "Quiero seguir" le avisa a ventas; el pedido lo ve Plataforma.
// Spec: docs/superpowers/specs/2026-12-12-prueba-30-dias-design.md
export default function TrialBanner({ trialEndsAt, expired, pending }: { trialEndsAt: string; expired: boolean; pending: boolean }) {
  const { asked, sending, error, ask } = useQuieroSeguir(pending);

  const days = trialDaysLeft(trialEndsAt, new Date());
  const warn = expired || days <= TRIAL_WARN_DAYS;

  const text = expired
    ? 'Tu prueba venció. Tu sitio no está en línea, pero todo lo que cargaste sigue guardado.'
    : `Prueba gratis · te ${days === 1 ? 'queda 1 día' : `quedan ${days} días`}`;

  return (
    <div
      role="status"
      data-tone={warn ? 'warn' : 'info'}
      className={`border-b ${warn ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-blue-50 border-blue-100 text-blue-900'}`}
    >
      <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-2 flex items-center gap-x-3 gap-y-2 flex-wrap text-[13px]">
        <Clock className="w-[15px] h-[15px] shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 basis-[240px]">
          {text}
          {asked && <> · <strong className="font-semibold">Te escribimos en breve.</strong></>}
          {error && <span role="alert" className="block text-red-700">{error}</span>}
        </span>
        {!asked && (
          <button
            type="button"
            onClick={ask}
            disabled={sending}
            className="min-h-[44px] sm:min-h-[36px] px-3 rounded-[8px] bg-white border border-gray-200 text-gray-900 text-sm font-medium whitespace-nowrap hover:bg-gray-50 disabled:opacity-60"
          >
            Quiero seguir
          </button>
        )}
      </div>
    </div>
  );
}
