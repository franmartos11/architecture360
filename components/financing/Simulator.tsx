'use client';

import { useState } from 'react';
import { formatPrice } from '@/lib/units';
import { installmentOptions, minDownAmount, simulate, type SimulatorSettings } from '@/lib/mortgage';
import { useLocale, useT } from '@/lib/i18n/client';
import { intlLocale } from '@/lib/i18n/locales';

// Estado del simulador de cuotas, compartido por el Cotizador del sitio, el
// modal de la ficha y el bloque de cuota del celular (cada uno con su estilo).

export function useSimulator(price: number, settings: SimulatorSettings) {
  const options = installmentOptions(settings.maxInstallments);
  const [chosen, setChosen] = useState<number | null>(null);
  const installments = chosen !== null && options.includes(chosen) ? chosen : options[options.length - 1];
  // Lo tipeado vale para el precio sobre el que se tipeó: otro modelo arranca del mínimo.
  // value null = el campo quedó vacío.
  const [typed, setTyped] = useState<{ price: number; value: number | null } | null>(null);
  const untouched = !typed || typed.price !== price;
  const down = untouched ? minDownAmount(price, settings) : typed.value;
  const sim = simulate(price, down ?? 0, installments, settings);

  return {
    ...sim,
    options,
    /** Anticipo en el campo (null = vacío). */
    down,
    setDown: (value: number | null) => setTyped({ price, value }),
    /** Al salir del campo: por debajo del mínimo vuelve al mínimo; por encima del precio, al precio. */
    commitDown: () => {
      if (down === null || sim.belowMin) setTyped(null);
      else if (down > price) setTyped({ price, value: price });
    },
    setInstallments: setChosen,
  };
}

export type SimulatorState = ReturnType<typeof useSimulator>;

/** "TNA 12%" / "TEA 12%" (en inglés, el nombre largo). */
export function useRateLabel(settings: Pick<SimulatorSettings, 'interestRate' | 'rateType'>): string {
  const t = useT();
  const { locale } = useLocale();
  return t('simulador.tasa', {
    tipo: t(settings.rateType === 'TEA' ? 'simulador.TEA' : 'simulador.TNA'),
    pct: `${settings.interestRate.toLocaleString(intlLocale(locale))}%`,
  });
}

/** Campo del anticipo: monto en la moneda del simulador, con el mínimo abajo (o el aviso si no llega). */
export function DownPaymentInput({ sim, currency, label, className, inputClassName, noteClassName, errorClassName }: {
  sim: SimulatorState;
  currency: string;
  /** Texto visible arriba del campo (el nombre accesible lleva la moneda igual). */
  label?: React.ReactNode;
  className?: string;
  inputClassName?: string;
  noteClassName?: string;
  errorClassName?: string;
}) {
  const t = useT();
  const { locale } = useLocale();
  const min = formatPrice(Math.round(sim.minDown), currency, locale);
  return (
    <div className={className}>
      {label}
      <input
        inputMode="numeric"
        aria-label={t('simulador.anticipoAria', { moneda: currency })}
        aria-invalid={sim.belowMin || undefined}
        value={sim.down === null ? '' : Math.round(sim.down).toLocaleString(intlLocale(locale))}
        onChange={e => {
          const digits = e.target.value.replace(/\D/g, '');
          sim.setDown(digits ? Number(digits) : null);
        }}
        onBlur={sim.commitDown}
        className={inputClassName}
      />
      {sim.belowMin
        ? <p role="alert" className={errorClassName}>{t('simulador.bajoMinimo', { monto: min })}</p>
        : <p className={noteClassName}>{t('simulador.minimo', { monto: min })}</p>}
    </div>
  );
}
