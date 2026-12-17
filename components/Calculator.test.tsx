// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

vi.mock('@/hooks/useCalculatorSettings', () => ({
  useCalculatorSettings: () => ({ interestRate: 7, maxInstallments: 240, minDownPayment: 20, financingPlans: [] }),
}));
vi.mock('@/components/ui/LeadCaptureModal', () => ({ default: () => null }));

import Calculator from '@/components/Calculator';
import { ProjectContactoProvider } from '@/lib/project-contacto-context';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Calculator con WhatsApp directo', () => {
  it('"Solicitar información" abre WhatsApp con la cuota estimada en el mensaje', () => {
    const abrir = vi.fn<(url: string, target?: string) => object>(() => ({}));
    vi.stubGlobal('open', abrir);
    render(
      <ProjectContactoProvider contacto={{ modo: 'whatsapp', whatsapp: '5491122334455' }}>
        <Calculator projectSlug="torre" models={[{ label: 'Tipo A', price: 100000, currency: 'USD' }]} />
      </ProjectContactoProvider>,
    );
    fireEvent.click(screen.getByText('Solicitar información'));
    expect(abrir).toHaveBeenCalledTimes(1);
    const url = decodeURIComponent(abrir.mock.calls[0][0] as string);
    expect(url).toMatch(/^https:\/\/wa\.me\/5491122334455\?text=/);
    expect(url).toContain('Cuota mensual estimada');
    expect(url).toContain('Tipo A');
  });
});
