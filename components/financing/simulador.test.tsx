// @vitest-environment jsdom
// Simulador configurable por proyecto: moneda, TNA/TEA, cuotas máximas y
// anticipo mínimo (% o monto fijo) en el Cotizador, el modal de la ficha y
// el bloque de cuota del celular.
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { Unit } from '@/types';

vi.mock('@/components/ui/LeadCaptureModal', () => ({ default: () => null }));

const BASE = { interestRate: 12, rateType: 'TNA', maxInstallments: 60, downPaymentMode: 'amount', minDownPayment: 20, minDownPaymentAmount: 100_000, currency: 'USD', financingPlans: [] };
const SETTINGS: Record<string, unknown> = {
  cot: BASE, cot2: BASE, cot3: BASE, cot4: BASE,
  modal: BASE, modal2: BASE,
  movil: BASE, movil2: BASE,
  tea: { ...BASE, rateType: 'TEA' },
  pct: { ...BASE, downPaymentMode: 'pct', minDownPayment: 30, currency: null },
};
vi.stubGlobal('fetch', (url: string) => {
  const slug = new URL(url, 'http://x').searchParams.get('projectSlug') ?? '';
  return Promise.resolve({ ok: true, json: () => Promise.resolve(SETTINGS[slug] ?? null) });
});

import Calculator from '@/components/Calculator';
import MortgageCalculatorModal from '@/components/ui/MortgageCalculatorModal';
import QuotaCalculator from '@/components/unit/QuotaCalculator';

beforeAll(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
afterEach(cleanup);

const digits = (s: string | null | undefined) => (s ?? '').replace(/[^\d—]/g, '');
const down = () => screen.getByRole('textbox', { name: 'Anticipo (USD)' }) as HTMLInputElement;
const UNIT = { id: 'A1', dbId: 'u-1', name: 'A1', price: 300_000, currency: 'USD' } as Unit;
// 200.000 a 60 cuotas con 1% mensual (TNA 12%).
const CUOTA_60 = '4449';

describe('Cotizador', () => {
  const models = [{ label: 'Casa A', price: 300_000, currency: 'USD' }];

  it('arranca en el anticipo mínimo y el máximo de cuotas, con la tasa fija a la vista', async () => {
    render(<Calculator projectSlug="cot" models={models} />);
    await screen.findByText('Monto a financiar');
    expect(digits(down().value)).toBe('100000');
    expect(screen.getByText(/Mínimo/).textContent).toMatch(/100[.,]000/);
    expect(screen.getByRole('button', { name: '60 cuotas' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '12 cuotas' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '72 cuotas' })).toBeNull();
    expect(screen.queryByText('Tasa de interés anual')).toBeNull();
    expect(document.body.textContent).toContain('TNA 12%');
    expect(digits(screen.getByTestId('cuota').textContent)).toBe(CUOTA_60);
  });

  it('con menos del mínimo no calcula y avisa; al salir del campo vuelve al mínimo', async () => {
    render(<Calculator projectSlug="cot2" models={models} />);
    await screen.findByText('Monto a financiar');
    fireEvent.change(down(), { target: { value: '50000' } });
    expect(screen.getByRole('alert').textContent).toMatch(/El anticipo mínimo es .*100[.,]000/);
    expect(screen.getByTestId('cuota').textContent).toBe('—');
    // El resumen no muestra un % de un anticipo que no vale.
    expect(screen.queryByText(/^Anticipo \(\d+%\)$/)).toBeNull();
    fireEvent.blur(down());
    expect(screen.getByText('Anticipo (33%)')).toBeTruthy();
    expect(digits(down().value)).toBe('100000');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(digits(screen.getByTestId('cuota').textContent)).toBe(CUOTA_60);
  });

  it('más anticipo, menos cuota; menos cuotas, cuota más alta', async () => {
    render(<Calculator projectSlug="cot3" models={models} />);
    await screen.findByText('Monto a financiar');
    fireEvent.change(down(), { target: { value: '150000' } });
    expect(digits(screen.getByText('Monto a financiar').parentElement!.textContent)).toBe('150000');
    const a = Number(digits(screen.getByTestId('cuota').textContent));
    fireEvent.click(screen.getByRole('button', { name: '12 cuotas' }));
    expect(Number(digits(screen.getByTestId('cuota').textContent))).toBeGreaterThan(a);
  });

  it('con la moneda fijada en dólares, los modelos en pesos no se ofrecen', async () => {
    render(<Calculator projectSlug="cot4" models={[...models, { label: 'Casa B', price: 90_000_000, currency: 'ARS' }]} />);
    await screen.findByText('Monto a financiar');
    expect(screen.getByRole('button', { name: /Casa A/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Casa B/ })).toBeNull();
  });

  it('TEA: la muestra y la cuota sale de la mensual equivalente (más baja que con TNA)', async () => {
    render(<Calculator projectSlug="tea" models={models} />);
    await screen.findByText('Monto a financiar');
    expect(document.body.textContent).toContain('TEA 12%');
    expect(Number(digits(screen.getByTestId('cuota').textContent))).toBeLessThan(Number(CUOTA_60));
  });

  it('anticipo en %: el mínimo es ese % del precio', async () => {
    render(<Calculator projectSlug="pct" models={models} />);
    await screen.findByText('Monto a financiar');
    expect(digits(down().value)).toBe('90000');
  });
});

describe('Modal de la ficha', () => {
  it('anticipo con mínimo, cuotas y tasa fija', async () => {
    render(<MortgageCalculatorModal isOpen onClose={() => {}} unitPrice={300_000} currency="USD" projectSlug="modal" unit={UNIT} />);
    await screen.findByText('Cantidad de cuotas');
    expect(digits(down().value)).toBe('100000');
    expect(digits(screen.getByTestId('cuota').textContent)).toBe(CUOTA_60);
    expect(document.body.textContent).toContain('TNA 12%');
  });

  it('con menos del mínimo no calcula', async () => {
    render(<MortgageCalculatorModal isOpen onClose={() => {}} unitPrice={300_000} currency="USD" projectSlug="modal2" unit={UNIT} />);
    await screen.findByText('Cantidad de cuotas');
    fireEvent.change(down(), { target: { value: '1000' } });
    expect(screen.getByRole('alert').textContent).toMatch(/100[.,]000/);
    expect(screen.getByTestId('cuota').textContent).toBe('—');
  });
});

describe('Cuota en el celular', () => {
  it('anticipo con mínimo, cuotas y tasa fija', async () => {
    render(<QuotaCalculator price={300_000} currency="USD" projectSlug="movil" unit={UNIT} />);
    await screen.findByText('Cantidad de cuotas');
    expect(digits(down().value)).toBe('100000');
    expect(digits(screen.getByTestId('cuota').textContent)).toBe(CUOTA_60);
    expect(document.body.textContent).toContain('TNA 12%');
  });

  it('con menos del mínimo no calcula', async () => {
    render(<QuotaCalculator price={300_000} currency="USD" projectSlug="movil2" unit={UNIT} />);
    await screen.findByText('Cantidad de cuotas');
    fireEvent.change(down(), { target: { value: '1000' } });
    expect(screen.getByRole('alert').textContent).toMatch(/100[.,]000/);
    expect(screen.getByTestId('cuota').textContent).toBe('—');
  });
});
