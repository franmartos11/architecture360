// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@/components/ui/Reveal', () => ({ default: ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={className}>{children}</div> }));
vi.mock('@/components/ui/Collapse', () => ({ default: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <>{children}</> : null) }));

import LandingFaq from './LandingFaq';

afterEach(cleanup);

describe('LandingFaq', () => {
  it('la prueba gratis: primero que el sitio queda fuera de línea al terminar, después cómo seguir', () => {
    render(<LandingFaq />);
    fireEvent.click(screen.getByText('¿Cómo funciona la prueba gratis?'));
    expect(
      screen.getByText(
        'Creás tu cuenta y verificás tu WhatsApp. Tenés 30 días para probar Atrium con 1 proyecto, sin tarjeta. Al terminar la prueba el sitio queda fuera de línea y todo lo que cargaste queda guardado. Para seguir, hablás con nosotros.',
      ),
    ).toBeTruthy();
  });
});
