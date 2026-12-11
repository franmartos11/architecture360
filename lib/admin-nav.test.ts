import { describe, it, expect } from 'vitest';
import { companyNavItems, isNavItemActive, navVariant, PLATFORM_NAV } from './admin-nav';

const labels = (o: Parameters<typeof companyNavItems>[0]) => companyNavItems(o).map((i) => i.label);

describe('companyNavItems', () => {
  it('editor: solo Proyectos y Equipo', () => {
    expect(labels({ role: 'editor', inSupport: false })).toEqual(['Proyectos', 'Equipo']);
  });
  it('gestor y administrador: todo', () => {
    const all = ['Tablero', 'Consultas', 'Visitas', 'Proyectos', 'Equipo'];
    expect(labels({ role: 'gestor', inSupport: false })).toEqual(all);
    expect(labels({ role: 'administrador', inSupport: false })).toEqual(all);
  });
  it('soporte: nunca Equipo', () => {
    expect(labels({ role: 'administrador', inSupport: true })).toEqual(['Tablero', 'Consultas', 'Visitas', 'Proyectos']);
  });
  it('sin rol: nada', () => {
    expect(companyNavItems({ role: null, inSupport: false })).toEqual([]);
  });
  it('hrefs y keys', () => {
    const items = companyNavItems({ role: 'administrador', inSupport: false });
    expect(items.map((i) => i.href)).toEqual(['/admin/tablero', '/admin/consultas', '/admin/visitas', '/admin/proyectos', '/admin/empresa']);
    expect(items[1].key).toBe('consultas');
  });
});

describe('navVariant', () => {
  it('plataforma y debajo', () => {
    expect(navVariant('/admin/plataforma')).toBe('platform');
    expect(navVariant('/admin/plataforma/empresas')).toBe('platform');
  });
  it('el resto es company', () => {
    expect(navVariant('/admin/tablero')).toBe('company');
    expect(navVariant('/admin/plataformas')).toBe('company');
    expect(navVariant(null)).toBe('company');
  });
});

describe('PLATFORM_NAV', () => {
  it('cinco secciones', () => {
    expect(PLATFORM_NAV.map((i) => i.label)).toEqual(['Resumen', 'Empresas', 'Personas', 'Soporte', 'Uso de IA']);
    expect(PLATFORM_NAV[0].href).toBe('/admin/plataforma');
  });
});

describe('isNavItemActive', () => {
  const company = companyNavItems({ role: 'administrador', inSupport: false });
  const activeKey = (path: string) => company.find((i) => isNavItemActive(i, path, 'company'))?.key ?? null;
  const platformKey = (path: string) => PLATFORM_NAV.find((i) => isNavItemActive(i, path, 'platform'))?.key ?? null;

  it('empresa: consultas con query o subruta', () => {
    expect(activeKey('/admin/consultas?x')).toBe('consultas');
    expect(activeKey('/admin/consultas/abc')).toBe('consultas');
  });
  it('empresa: Proyectos en /admin/proyectos', () => {
    expect(activeKey('/admin/proyectos')).toBe('proyectos');
  });
  it('empresa: tablero y equipo', () => {
    expect(activeKey('/admin/tablero')).toBe('tablero');
    expect(activeKey('/admin/empresa')).toBe('equipo');
  });
  it('plataforma: resumen solo exacto, empresas con subrutas', () => {
    expect(platformKey('/admin/plataforma')).toBe('resumen');
    expect(platformKey('/admin/plataforma/empresas/123')).toBe('empresas');
    expect(platformKey('/admin/plataforma/uso-ia')).toBe('uso-ia');
  });
  it('todos los ítems tienen ícono', () => {
    for (const i of [...company, ...PLATFORM_NAV]) expect(i.icon.length).toBeGreaterThan(5);
  });
});
