// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import MotionProvider from '@/components/ui/MotionProvider';
import CalculatorEditor from './CalculatorEditor';

vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => true };
});
const toastMock = vi.fn();
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => toastMock }));

const GUARDADO = { interestRate: 6, rateType: 'TNA', maxInstallments: 240, downPaymentMode: 'pct', minDownPayment: 30, minDownPaymentAmount: 0, currency: null, financingPlans: [] };
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  toastMock.mockReset();
  fetchMock = vi.fn((_url: string, init?: RequestInit) => Promise.resolve({
    ok: true,
    json: () => Promise.resolve(init?.method === 'POST' ? { success: true } : GUARDADO),
  }));
  vi.stubGlobal('fetch', fetchMock);
});
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(init.body));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Wrap() {
  return <MotionProvider><CalculatorEditor /></MotionProvider>;
}

describe('CalculatorEditor — carga', () => {
  it('mientras carga muestra un skeleton con role="status" y no el formulario', () => {
    render(<Wrap />);
    expect(screen.getByRole('status', { name: 'Cargando' })).toBeTruthy();
    expect(screen.queryByText('Calculadora financiera')).toBeNull();
  });

  it('al cargar reemplaza el skeleton por el formulario', async () => {
    render(<Wrap />);
    await waitFor(() => expect(screen.getByText('Calculadora financiera')).toBeTruthy());
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('CalculatorEditor — configuración del simulador', () => {
  it('muestra lo guardado: moneda, tipo de tasa, cuotas máximas y anticipo en %', async () => {
    render(<Wrap />);
    await screen.findByText('Calculadora financiera');
    expect((screen.getByLabelText('Moneda') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Tipo de tasa') as HTMLSelectElement).value).toBe('TNA');
    expect((screen.getByLabelText('Tasa') as HTMLInputElement).value).toBe('6');
    expect((screen.getByLabelText('Cuotas máximas') as HTMLInputElement).value).toBe('240');
    expect((screen.getByLabelText('Anticipo mínimo en') as HTMLSelectElement).value).toBe('pct');
    expect((screen.getByLabelText('Anticipo mínimo') as HTMLInputElement).value).toBe('30');
  });

  it('el caso del cliente: USD, TNA 12%, 60 cuotas, anticipo desde 100.000', async () => {
    render(<Wrap />);
    await screen.findByText('Calculadora financiera');
    fireEvent.change(screen.getByLabelText('Moneda'), { target: { value: 'USD' } });
    fireEvent.change(screen.getByLabelText('Tasa'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Cuotas máximas'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('Anticipo mínimo en'), { target: { value: 'amount' } });
    expect(screen.getByText('USD', { selector: 'span' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Anticipo mínimo'), { target: { value: '100000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar calculadora' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toEqual({
      interestRate: 12, rateType: 'TNA', maxInstallments: 60, downPaymentMode: 'amount',
      minDownPayment: 30, minDownPaymentAmount: 100000, currency: 'USD',
    });
  });

  it('TEA se guarda como tipo de tasa', async () => {
    render(<Wrap />);
    await screen.findByText('Calculadora financiera');
    fireEvent.change(screen.getByLabelText('Tipo de tasa'), { target: { value: 'TEA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar calculadora' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].rateType).toBe('TEA');
  });

  it('si el servidor devuelve error (ej. 403) lo muestra en el aviso', async () => {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => Promise.resolve(
      init?.method === 'POST'
        ? { ok: false, status: 403, json: () => Promise.resolve({ error: 'Origen no permitido' }) }
        : { ok: true, json: () => Promise.resolve(GUARDADO) }
    ));
    render(<Wrap />);
    await screen.findByText('Calculadora financiera');
    fireEvent.change(screen.getByLabelText('Tasa'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar calculadora' }));
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith('Origen no permitido', 'error'));
  });
});
