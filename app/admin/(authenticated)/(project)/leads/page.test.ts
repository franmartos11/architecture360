// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

const { replace, busqueda, confirmar } = vi.hoisted(() => ({ replace: vi.fn(), busqueda: { valor: '' }, confirmar: vi.fn() }));
vi.mock('@/components/ui/ToastProvider', () => ({ useToast: () => vi.fn() }));
vi.mock('@/components/ui/ConfirmProvider', () => ({ useConfirm: () => confirmar }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(busqueda.valor),
  usePathname: () => '/admin/leads',
}));
vi.mock('@/components/ui/TransitionUtils', () => ({
  TransitionLink: ({ children, href }: { children: ReactNode; href: string }) => createElement('a', { href }, children),
}));
// Las pestañas del bot tienen sus propios tests; acá solo importa qué se monta.
vi.mock('./Conversaciones', () => ({ default: () => createElement('div', null, 'PANEL CONVERSACIONES') }));
vi.mock('./BotWhatsapp', () => ({ default: () => createElement('div', null, 'PANEL BOT') }));
vi.mock('./Visitas', () => ({ default: () => createElement('div', null, 'PANEL VISITAS') }));

import AdminLeads from './page';
import { ProjectRoleProvider } from '@/lib/project-role-context';
import type { ProjectRole } from '@/lib/project-roles';

const leads = [
  { id: 'l1', project_id: 'p1', unit_id: null, unit_name: null, name: 'Ana', email: null, phone: '5491155551234', method: 'whatsapp', message: null, source: 'whatsapp_bot', status: 'nuevo', wa_conversacion_id: 'conv1', created_at: new Date().toISOString() },
  { id: 'l2', project_id: 'p1', unit_id: null, unit_name: null, name: 'Beto', email: 'b@x.com', phone: null, method: 'email', message: null, source: 'form', status: 'nuevo', wa_conversacion_id: null, created_at: new Date().toISOString() },
];

// Lo que devuelve /api/admin/leads/tablero: los dos en "nuevo".
const vacia = { leads: [], nextCursor: null, total: 0 };
const tablero = {
  columns: { nuevo: { leads, nextCursor: null, total: 2 }, contactado: vacia, negociacion: vacia, cerrado: vacia },
  chips: { todos: 2, sin: 2, calientes: 0, '7d': 2, descartados: 0 },
  stats: { total: 2, sinContactar: 2, masVieja: leads[0].created_at, calientes: 0, conChat: 1 },
  refs: [],
};

function montar(role: ProjectRole) {
  return render(ProjectRoleProvider({ role, children: createElement(AdminLeads) }));
}

beforeEach(() => {
  replace.mockClear();
  busqueda.valor = '';
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true,
    json: async () => (url.startsWith('/api/admin/leads/tablero') ? tablero : url.startsWith('/api/admin/leads') ? leads : []),
  })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Leads: encabezado fijo y pestañas por rol', () => {
  it('gestor: un solo título "Leads", pestañas Tablero, Conversaciones y Visitas, sin Bot', async () => {
    montar('gestor');
    await screen.findAllByText('Ana');
    expect(screen.getAllByRole('heading', { level: 1 }).map(h => h.textContent)).toEqual(['Leads']);
    expect(screen.getAllByRole('tab').map(t => t.firstChild?.textContent)).toEqual(['Tablero', 'Conversaciones', 'Visitas']);
  });

  it('el título no cambia entre pestañas (Bot, administrador)', () => {
    busqueda.valor = 'tab=bot';
    montar('administrador');
    expect(screen.getByText('PANEL BOT')).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 1 }).map(h => h.textContent)).toEqual(['Leads']);
    expect(screen.getAllByRole('tab').map(t => t.firstChild?.textContent)).toEqual(['Tablero', 'Conversaciones', 'Visitas', 'Bot de WhatsApp']);
  });

  it('?tab=bot para un gestor cae al tablero', async () => {
    busqueda.valor = 'tab=bot';
    montar('gestor');
    expect(screen.queryByText('PANEL BOT')).toBeNull();
    await screen.findAllByText('Ana');
  });

  it('editor: no renderiza nada y vuelve al inicio del panel', async () => {
    const { container } = montar('editor');
    expect(container.textContent).toBe('');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin'));
  });
});

describe('Tablero: "Ver chat"', () => {
  it('va fuera de la tarjeta arrastrable (role="button") y abre la conversación', async () => {
    montar('gestor');
    await screen.findAllByText('Ana');
    // Uno en la tarjeta del tablero (escritorio) y otro en la de celular; jsdom
    // renderiza las dos vistas. Solo el lead que vino del bot tiene chat.
    const botones = screen.getAllByRole('button', { name: 'Ver chat' });
    expect(botones).toHaveLength(2);
    for (const boton of botones) expect(boton.parentElement?.closest('[role="button"]')).toBeNull();
    fireEvent.click(botones[0]);
    expect(replace).toHaveBeenCalledWith('?tab=conversaciones&c=conv1', { scroll: false });
  });
});

describe('Tablero: ficha del lead', () => {
  it('se abre al tocar la tarjeta y se cierra con el botón', async () => {
    montar('gestor');
    await screen.findAllByText('Ana');
    expect(screen.queryByRole('complementary', { name: 'Ficha del lead' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Beto' }));
    const ficha = await screen.findByRole('complementary', { name: 'Ficha del lead' });
    expect(ficha.textContent).toContain('Beto');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar ficha' }));
    expect(screen.queryByRole('complementary', { name: 'Ficha del lead' })).toBeNull();
  });

  it('?lead= abre la ficha de ese lead', async () => {
    busqueda.valor = 'tab=tablero&lead=l1';
    montar('gestor');
    const ficha = await screen.findByRole('complementary', { name: 'Ficha del lead' });
    expect(ficha.textContent).toContain('Ana');
  });
});

describe('Tablero: descartados', () => {
  const tableroCon = (descartados: number) => ({ ...tablero, chips: { ...tablero.chips, descartados } });
  // Como la base: después del PATCH, Beto ya no está en el tablero (sale de la vista).
  function fetchCon(t: typeof tablero) {
    let descartado = false;
    const sinBeto = { ...t, columns: { ...t.columns, nuevo: { leads: [leads[0]], nextCursor: null, total: 1 } } };
    const f = vi.fn(async (url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => {
        if (init?.method === 'PATCH') { descartado = true; return { ...leads[1], discarded_at: '2026-12-11T10:00:00Z' }; }
        return url.startsWith('/api/admin/leads/tablero') ? (descartado ? sinBeto : t) : url.startsWith('/api/admin/leads') ? leads : [];
      },
    }));
    vi.stubGlobal('fetch', f);
    return f;
  }

  it('el chip "Descartados" aparece solo si hay alguna', async () => {
    fetchCon(tableroCon(0));
    const { unmount } = montar('gestor');
    await screen.findAllByText('Ana');
    expect(screen.queryByRole('button', { name: /Descartados/ })).toBeNull();
    unmount();
    fetchCon(tableroCon(3));
    montar('gestor');
    await screen.findAllByText('Ana');
    expect(screen.getByRole('button', { name: /Descartados/ })).toBeTruthy();
  });

  it('descartar desde la ficha pide confirmación, manda el PATCH y vuelve a pedir el tablero', async () => {
    const f = fetchCon(tableroCon(0));
    confirmar.mockResolvedValue(true);
    montar('gestor');
    await screen.findAllByText('Ana');
    fireEvent.click(screen.getByRole('button', { name: 'Beto' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar consulta' }));
    await waitFor(() => expect(f).toHaveBeenCalledWith('/api/admin/leads/l2', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ discarded: true }) })));
    expect(confirmar).toHaveBeenCalled();
    // La ficha queda abierta, ahora con "Recuperar".
    expect(await screen.findByRole('button', { name: 'Recuperar consulta' })).toBeTruthy();
    await waitFor(() => expect(f.mock.calls.filter(([u]) => String(u).startsWith('/api/admin/leads/tablero')).length).toBeGreaterThan(1));
  });

  it('si no confirma, no descarta', async () => {
    const f = fetchCon(tableroCon(0));
    confirmar.mockResolvedValue(false);
    montar('gestor');
    await screen.findAllByText('Ana');
    fireEvent.click(screen.getByRole('button', { name: 'Beto' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar consulta' }));
    await waitFor(() => expect(confirmar).toHaveBeenCalled());
    expect(f.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')).toBe(false);
  });
});

describe('Tablero: la misma persona en varias consultas', () => {
  it('marca la tarjeta y la ficha lista las otras; tocar una la abre', async () => {
    const vieja = { ...leads[1], id: 'l3', unit_name: '4B', status: 'contactado', created_at: '2026-11-01T10:00:00Z' };
    const conRepetidos = { ...tablero, repetidos: { l2: 1 } };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      json: async () => {
        if (url.startsWith('/api/admin/leads/tablero')) return conRepetidos;
        if (url.includes('relacionadas=l2')) return { leads: [vieja] };
        if (url.includes('relacionadas=')) return { leads: [] };
        if (url.includes('id=l3')) return { lead: vieja };
        return url.startsWith('/api/admin/leads') ? leads : [];
      },
    })));
    montar('gestor');
    await screen.findAllByText('Ana');
    // La de Beto (escritorio y celular) dice "2 consultas"; la de Ana no.
    expect(screen.getAllByText('2 consultas').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Beto' }));
    const otras = await screen.findByRole('region', { name: 'Otras consultas de esta persona' });
    expect(otras.textContent).toContain('4B');
    expect(otras.textContent).toContain('Contactado');
    fireEvent.click(within(otras).getByRole('button'));
    await waitFor(() => expect(screen.getByRole('complementary', { name: 'Ficha del lead' }).textContent).toContain('4B'));
  });
});
