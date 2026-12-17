import { describe, it, expect } from 'vitest';
import {
  monthlyRate, monthlyPayment, minDownAmount, installmentOptions, simulate, simulatorCurrency, simulatorFits,
  SIMULATOR_DEFAULTS, type SimulatorSettings,
} from './mortgage';

const s = (over: Partial<SimulatorSettings> = {}): SimulatorSettings => ({ ...SIMULATOR_DEFAULTS, ...over });

describe('monthlyRate', () => {
  it('TNA: la anual dividida por 12', () => {
    expect(monthlyRate(12, 'TNA')).toBeCloseTo(0.01, 10);
  });
  it('TEA: la mensual equivalente, (1+TEA)^(1/12) − 1', () => {
    expect(monthlyRate(12, 'TEA')).toBeCloseTo(Math.pow(1.12, 1 / 12) - 1, 10);
    expect(monthlyRate(12, 'TEA')).toBeLessThan(monthlyRate(12, 'TNA'));
  });
  it('tasa 0 da 0 en los dos tipos', () => {
    expect(monthlyRate(0, 'TNA')).toBe(0);
    expect(monthlyRate(0, 'TEA')).toBe(0);
  });
});

describe('monthlyPayment (sistema francés)', () => {
  it('100.000 a 12 cuotas con 1% mensual', () => {
    expect(monthlyPayment(100_000, 0.01, 12)).toBeCloseTo(8884.88, 2);
  });
  it('sin interés reparte el capital', () => {
    expect(monthlyPayment(120_000, 0, 12)).toBe(10_000);
  });
  it('sin nada que financiar da 0', () => {
    expect(monthlyPayment(0, 0.01, 12)).toBe(0);
    expect(monthlyPayment(-5, 0.01, 12)).toBe(0);
  });
});

describe('minDownAmount', () => {
  it('porcentaje del precio', () => {
    expect(minDownAmount(200_000, s({ downPaymentMode: 'pct', minDownPayment: 20 }))).toBe(40_000);
  });
  it('monto fijo', () => {
    expect(minDownAmount(300_000, s({ downPaymentMode: 'amount', minDownPaymentAmount: 100_000 }))).toBe(100_000);
  });
  it('monto fijo mayor que el precio: el precio', () => {
    expect(minDownAmount(80_000, s({ downPaymentMode: 'amount', minDownPaymentAmount: 100_000 }))).toBe(80_000);
  });
});

describe('installmentOptions', () => {
  it('hasta 5 opciones que terminan en el máximo', () => {
    expect(installmentOptions(60)).toEqual([12, 24, 36, 48, 60]);
    expect(installmentOptions(360)).toEqual([120, 180, 240, 300, 360]);
  });
  it('un máximo que no es redondo se suma al final', () => {
    expect(installmentOptions(18)).toEqual([3, 6, 12, 18]);
    expect(installmentOptions(100)).toEqual([48, 60, 72, 84, 100]);
  });
  it('un máximo chico', () => {
    expect(installmentOptions(1)).toEqual([1]);
    expect(installmentOptions(6)).toEqual([3, 6]);
  });
});

describe('simulate', () => {
  const cfg = s({ interestRate: 12, rateType: 'TNA', downPaymentMode: 'amount', minDownPaymentAmount: 100_000, maxInstallments: 60 });

  it('con el anticipo mínimo calcula la cuota del resto', () => {
    const r = simulate(300_000, 100_000, 12, cfg);
    expect(r.belowMin).toBe(false);
    expect(r.loan).toBe(200_000);
    expect(r.payment).toBeCloseTo(17_769.76, 2);
  });

  it('por debajo del mínimo no calcula', () => {
    const r = simulate(300_000, 99_999, 12, cfg);
    expect(r.belowMin).toBe(true);
    expect(r.minDown).toBe(100_000);
    expect(r.payment).toBeNull();
  });

  it('un anticipo mayor al precio no financia nada', () => {
    const r = simulate(300_000, 500_000, 12, cfg);
    expect(r.loan).toBe(0);
    expect(r.payment).toBe(0);
  });

  it('las cuotas no pasan del máximo', () => {
    const a = simulate(300_000, 100_000, 999, cfg);
    const b = simulate(300_000, 100_000, 60, cfg);
    expect(a.installments).toBe(60);
    expect(a.payment).toBeCloseTo(b.payment!, 6);
  });
});

describe('moneda del simulador', () => {
  it('sin moneda configurada usa la de las unidades', () => {
    expect(simulatorCurrency(s({ currency: null }), 'ARS')).toBe('ARS');
    expect(simulatorCurrency(s({ currency: null }), undefined)).toBe('USD');
  });
  it('configurada, gana', () => {
    expect(simulatorCurrency(s({ currency: 'USD' }), 'ARS')).toBe('USD');
  });
  it('una unidad en otra moneda no entra en el simulador', () => {
    expect(simulatorFits('ARS', s({ currency: 'USD' }))).toBe(false);
    expect(simulatorFits('USD', s({ currency: 'USD' }))).toBe(true);
    expect(simulatorFits(undefined, s({ currency: 'USD' }))).toBe(true);
    expect(simulatorFits('ARS', s({ currency: null }))).toBe(true);
  });
});
