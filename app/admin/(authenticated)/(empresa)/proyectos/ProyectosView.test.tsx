// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => vi.fn() }));
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => vi.fn(async () => true) }));
vi.mock('@/components/admin/QuotaRequestForm', () => ({ default: () => null }));
vi.mock('@/components/admin/PendingInvitations', () => ({ default: () => null }));
vi.mock('@/components/admin/DeleteProjectModal', () => ({ default: () => null }));

import ProyectosView, { type ProyectosInitial } from './ProyectosView';

const initial: ProyectosInitial = {
  projects: [{
    id: 'p1', slug: 'torre', name: 'Torre del Mar', location: null, masterplan_image: null, project_type: 'edificio', sale_mode: 'venta',
    published: true, updated_at: '2026-12-01T00:00:00Z', pendingLeadsCount: 0, commentsCount: 0, role: 'administrador', progress: { done: 1, total: 3 },
  }] as unknown as ProyectosInitial['projects'],
  activeProjectId: null,
  company: { name: 'Acme', maxProjects: 5, projectCount: 1, role: 'administrador' },
};

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ProyectosView', () => {
  it('con initial pinta la lista sin pedir nada al montar', () => {
    render(<ProyectosView initial={initial} />);
    expect(screen.getByText('Torre del Mar')).toBeTruthy();
    expect(screen.getByText('1 de 5 proyectos')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('con initialError muestra el aviso y no pide nada', () => {
    render(<ProyectosView initial={null} initialError="No se pudieron cargar tus proyectos." />);
    expect(screen.getByRole('alert').textContent).toContain('No se pudieron cargar tus proyectos.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('página vieja (atrás/adelante): vuelve a pedir la lista sin taparla con el esqueleto', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ...initial, projects: [{ ...initial.projects[0], name: 'Torre Nueva' }] })));
    render(<ProyectosView initial={initial} renderedAt={Date.now() - 60_000} />);
    expect(screen.getByText('Torre del Mar')).toBeTruthy();
    expect(await screen.findByText('Torre Nueva')).toBeTruthy();
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual(['/api/admin/projects']);
  });

  it('"Editado hace…" se cuenta con la hora del servidor', () => {
    const renderedAt = Date.parse('2026-12-01T02:59:58Z'); // 3 h menos 2 s después de la edición
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(renderedAt + 5_000); // en el navegador ya pasaron las 3 h
    try {
      const withoutMissing = { ...initial, projects: [{ ...initial.projects[0], missing: [] }] };
      render(<ProyectosView initial={withoutMissing} renderedAt={renderedAt} />);
      expect(screen.getByText('Editado hace 2 horas')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
