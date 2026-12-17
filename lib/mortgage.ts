// Simulador de cuotas (sistema francés) que configura cada proyecto: moneda,
// tipo de tasa (TNA o TEA), tasa, cuotas máximas y anticipo mínimo (% del
// precio o monto fijo). Una sola cuenta para la sección Cotizador del sitio,
// el modal de la ficha, el bloque de cuota en celular y el bot.
// Spec: docs/superpowers/specs/2026-12-17-cotizador-configurable-design.md

export type RateType = 'TNA' | 'TEA';
export type DownPaymentMode = 'pct' | 'amount';
export type SimulatorCurrency = 'USD' | 'ARS';

export const RATE_TYPES: RateType[] = ['TNA', 'TEA'];
export const SIMULATOR_CURRENCIES: SimulatorCurrency[] = ['USD', 'ARS'];

export interface SimulatorSettings {
  /** Tasa anual en %, del tipo `rateType`. */
  interestRate: number;
  rateType: RateType;
  maxInstallments: number;
  downPaymentMode: DownPaymentMode;
  /** Anticipo mínimo en % del precio (modo 'pct'). */
  minDownPayment: number;
  /** Anticipo mínimo en la moneda del simulador (modo 'amount'). */
  minDownPaymentAmount: number;
  /** null = la moneda de las unidades. */
  currency: SimulatorCurrency | null;
}

export const SIMULATOR_DEFAULTS: SimulatorSettings = {
  interestRate: 5.5,
  rateType: 'TNA',
  maxInstallments: 360,
  downPaymentMode: 'pct',
  minDownPayment: 20,
  minDownPaymentAmount: 0,
  currency: null,
};

/** Tasa mensual (fracción) a partir de la anual en %. */
export function monthlyRate(annualPct: number, type: RateType): number {
  if (annualPct <= 0) return 0;
  const a = annualPct / 100;
  return type === 'TEA' ? Math.pow(1 + a, 1 / 12) - 1 : a / 12;
}

/** Cuota fija del sistema francés. */
export function monthlyPayment(loan: number, rate: number, installments: number): number {
  if (loan <= 0 || installments <= 0) return 0;
  if (rate === 0) return loan / installments;
  const pow = Math.pow(1 + rate, installments);
  return (loan * rate * pow) / (pow - 1);
}

/** El anticipo más bajo que acepta el simulador para ese precio (nunca más que el precio). */
export function minDownAmount(price: number, s: SimulatorSettings): number {
  const min = s.downPaymentMode === 'amount' ? s.minDownPaymentAmount : (price * s.minDownPayment) / 100;
  return Math.max(0, Math.min(min, price));
}

const STEPS = [3, 6, 12, 24, 36, 48, 60, 72, 84, 96, 120, 180, 240, 300, 360, 480];

/** Cantidades de cuotas para elegir: hasta 5, la última es el máximo. */
export function installmentOptions(max: number): number[] {
  const m = Math.max(1, Math.round(max));
  // Un paso pegado al máximo (96 y 100) no suma: se saca.
  const below = STEPS.filter(n => n < m && (STEPS.includes(m) || n <= m * 0.9));
  return [...below.slice(-4), m];
}

export interface Simulation {
  minDown: number;
  /** El anticipo pedido es menor al mínimo: no se calcula la cuota. */
  belowMin: boolean;
  loan: number;
  installments: number;
  payment: number | null;
}

export function simulate(price: number, down: number, installments: number, s: SimulatorSettings): Simulation {
  const minDown = minDownAmount(price, s);
  const n = Math.max(1, Math.min(Math.round(installments), Math.round(s.maxInstallments)));
  // Medio peso de tolerancia: el mínimo en % puede tener decimales.
  if (down < minDown - 0.5) return { minDown, belowMin: true, loan: 0, installments: n, payment: null };
  const loan = Math.max(0, price - down);
  return { minDown, belowMin: false, loan, installments: n, payment: monthlyPayment(loan, monthlyRate(s.interestRate, s.rateType), n) };
}

/** Moneda en la que trabaja el simulador. */
export function simulatorCurrency(s: Pick<SimulatorSettings, 'currency'>, unitsCurrency: string | undefined): string {
  return s.currency ?? unitsCurrency ?? 'USD';
}

/** ¿Una unidad con esta moneda entra en el simulador? (un mínimo en dólares no se compara con un precio en pesos). */
export function simulatorFits(unitCurrency: string | undefined, s: Pick<SimulatorSettings, 'currency'>): boolean {
  return !s.currency || s.currency === (unitCurrency ?? 'USD');
}
