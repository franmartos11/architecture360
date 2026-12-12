// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/company/server', () => ({ requireSalesCompany: vi.fn(), companyProjects: vi.fn() }));
vi.mock('@/lib/company/consultas-data', () => ({
  loadConsultas: vi.fn(),
  loadConsulta: vi.fn(),
  PASOS: ['vencido', 'hoy'],
  isUuid: (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
}));
vi.mock('@/lib/company/equipo-data', () => ({ loadEquipo: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn(() => { throw new Error('NEXT_REDIRECT'); }) }));
const viewProps = vi.fn();
vi.mock('./ConsultasView', () => ({
  default: (p: Record<string, unknown>) => { viewProps(p); return <div data-testid="view" />; },
}));

import { requireSalesCompany, companyProjects } from '@/lib/company/server';
import { loadConsulta, loadConsultas } from '@/lib/company/consultas-data';
import { loadEquipo } from '@/lib/company/equipo-data';
import { CompanyDataError } from '@/lib/company/data-error';
import { redirect } from 'next/navigation';
import ConsultasPage from './page';

const company = { id: 'c1', name: 'Acme' };
const ANA = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
const data = (ids: string[] = []) => ({ leads: ids.map((id) => ({ id })), counts: {}, nextCursor: null, projects: [] });
const DEFAULTS = { stage: 'all', project: '', responsable: '', orden: '', q: '', paso: '' };

const render_ = async (sp: Record<string, string | string[] | undefined> = {}) =>
  render(await ConsultasPage({ searchParams: Promise.resolve(sp) }));
const props = () => viewProps.mock.calls.at(-1)![0] as Record<string, unknown>;

beforeEach(() => {
  viewProps.mockReset();
  vi.mocked(requireSalesCompany).mockReset().mockResolvedValue({ working: { company, user: { id: 'u1' } } } as never);
  vi.mocked(companyProjects).mockReset().mockResolvedValue([{ id: 'p1', name: 'A', slug: 'a', published: true }]);
  vi.mocked(loadConsultas).mockReset().mockResolvedValue(data() as never);
  vi.mocked(loadConsulta).mockReset().mockResolvedValue({ id: ID } as never);
  vi.mocked(loadEquipo).mockReset().mockResolvedValue({ members: [{ userId: ANA, name: 'Ana', role: 'gestor' }] });
});
afterEach(cleanup);

describe('ConsultasPage', () => {
  it('401: va al login', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({}, { status: 401 }) } as never);
    await expect(render_()).rejects.toThrow('NEXT_REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/admin/login');
  });

  it('403: muestra el mensaje de hoy y no carga datos', async () => {
    vi.mocked(requireSalesCompany).mockResolvedValue({ response: NextResponse.json({}, { status: 403 }) } as never);
    await render_();
    expect(screen.getByRole('heading', { name: 'Consultas' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Esto es para administradores y gestores de la empresa.');
    expect(loadConsultas).not.toHaveBeenCalled();
    expect(loadEquipo).not.toHaveBeenCalled();
  });

  it('feliz: bandeja y equipo en paralelo, con los filtros por defecto', async () => {
    let resolveList!: (v: unknown) => void;
    vi.mocked(loadConsultas).mockReturnValue(new Promise((r) => { resolveList = r; }) as never);
    const page = ConsultasPage({ searchParams: Promise.resolve({}) });
    await vi.waitFor(() => expect(loadConsultas).toHaveBeenCalled());
    // El equipo no espera a la bandeja.
    expect(loadEquipo).toHaveBeenCalledWith(company);
    resolveList(data(['l1']));
    render(await page);
    expect(loadConsultas).toHaveBeenCalledWith(company, {});
    expect(props()).toMatchObject({
      initialData: data(['l1']), initialError: null, initialLead: null, initialFilters: DEFAULTS,
      initialTeam: [{ userId: ANA, label: 'Ana' }],
    });
    expect(props().renderedAt).toEqual(expect.any(Number));
    expect(props().meId).toBe('u1');
  });

  it('modo soporte: carga con la empresa atendida', async () => {
    const supported = { id: 'c-soporte', name: 'Atendida' };
    vi.mocked(requireSalesCompany).mockResolvedValue({ working: { company: supported, user: { id: 'u1' }, support: { id: 's1' } } } as never);
    await render_();
    expect(loadConsultas).toHaveBeenCalledWith(supported, {});
    expect(loadEquipo).toHaveBeenCalledWith(supported);
    expect(companyProjects).not.toHaveBeenCalledWith('c1');
  });

  it('la bandeja falla: la vista recibe initialError con el texto de hoy', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadConsultas).mockRejectedValue(new Error('boom'));
    await render_();
    expect(props()).toMatchObject({ initialData: null, initialError: 'No se pudieron cargar las consultas.' });
    spy.mockRestore();
  });

  it('el equipo falla: la bandeja igual llega, con el equipo vacío', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(loadEquipo).mockRejectedValue(new Error('boom'));
    await render_();
    expect(props()).toMatchObject({ initialData: data(), initialError: null, initialTeam: [] });
    spy.mockRestore();
  });

  it('?orden=viejas elegido a mano: se pide y se pasa (sin elegir, el de la pestaña)', async () => {
    await render_({ orden: 'viejas' });
    expect(loadConsultas).toHaveBeenCalledWith(company, { orden: 'viejas' });
    expect(props().initialFilters).toEqual({ ...DEFAULTS, orden: 'viejas' });
  });

  it('filtros válidos de la URL: se cargan y se pasan a la vista', async () => {
    await render_({ status: 'descartadas', project: 'p1', responsable: ANA, orden: 'recientes', q: ' ana ', paso: 'vencido' });
    expect(loadConsultas).toHaveBeenCalledWith(company, { status: 'descartadas', project: 'p1', responsable: ANA, orden: 'recientes', q: 'ana', paso: 'vencido' });
    expect(props().initialFilters).toEqual({ stage: 'descartadas', project: 'p1', responsable: ANA, orden: 'recientes', q: 'ana', paso: 'vencido' });
  });

  it('filtros inválidos: cada uno vuelve a su valor por defecto en vez de un 400', async () => {
    await render_({ status: 'otra', project: 'ajeno', responsable: 'cualquiera', orden: 'x', paso: 'manana' });
    expect(loadConsultas).toHaveBeenCalledTimes(1);
    expect(loadConsultas).toHaveBeenCalledWith(company, {});
    expect(props()).toMatchObject({ initialFilters: DEFAULTS, initialError: null });
  });

  it('?responsable= que no es de la empresa (400 de la carga): vuelve a cargar con todos', async () => {
    vi.mocked(loadConsultas)
      .mockRejectedValueOnce(new CompanyDataError('Ese responsable no es administrador ni gestor de la empresa.', 400))
      .mockResolvedValueOnce(data(['l1']) as never);
    await render_({ responsable: ANA, status: 'nuevo' });
    expect(loadConsultas).toHaveBeenNthCalledWith(2, company, { status: 'nuevo' });
    expect(props()).toMatchObject({ initialData: data(['l1']), initialError: null, initialFilters: { ...DEFAULTS, stage: 'nuevo' } });
  });

  it('?consulta= que no está en la lista: se busca aparte y llega como initialLead', async () => {
    await render_({ consulta: ID });
    expect(loadConsulta).toHaveBeenCalledWith(company, ID);
    expect(props().initialLead).toEqual({ id: ID });
  });

  it('?consulta= que está en la lista: no se busca aparte, initialLead null (la vista la toma de la lista)', async () => {
    vi.mocked(loadConsultas).mockResolvedValue(data([ID]) as never);
    await render_({ consulta: ID });
    expect(loadConsulta).not.toHaveBeenCalled();
    expect(props().initialLead).toBeNull();
  });

  it('?consulta= inexistente o mal formada: initialLead null, sin romper', async () => {
    vi.mocked(loadConsulta).mockRejectedValue(new CompanyDataError('Consulta no encontrada.', 404));
    await render_({ consulta: ID });
    expect(props()).toMatchObject({ initialLead: null, initialError: null });
  });

  it('parámetros repetidos: toma el primero, como la ruta', async () => {
    await render_({ status: ['nuevo', 'cerrado'] });
    expect(loadConsultas).toHaveBeenCalledWith(company, { status: 'nuevo' });
  });
});
