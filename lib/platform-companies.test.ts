import { describe, it, expect } from 'vitest';
import { buildCompanyRows, companyEstado, countByEstado, filterCompanies, parseEstado, parseSenal, type CompanyListRow } from './platform-companies';

const rows: CompanyListRow[] = [
  { id: 'a', name: 'Zeta', status: 'approved', signals: ['inactive'] },
  { id: 'b', name: 'álamo', status: 'approved', signals: [] },
  { id: 'c', name: 'Beta', status: 'pending', signals: [] },
  { id: 'd', name: 'Gamma', status: 'blocked', signals: [] },
  { id: 'e', name: 'Épsilon', status: 'approved', signals: ['full', 'uncontacted'] },
];

describe('parseEstado / parseSenal', () => {
  it('acepta solo valores conocidos', () => {
    expect(parseEstado('pendientes')).toBe('pendientes');
    expect(parseEstado('todas')).toBeNull();
    expect(parseEstado(null)).toBeNull();
    expect(parseSenal('quiet')).toBe('quiet');
    expect(parseSenal('x')).toBeNull();
  });
});

describe('companyEstado y countByEstado', () => {
  it('mapea el estado y cuenta', () => {
    expect(companyEstado('approved')).toBe('activas');
    expect(companyEstado('pending')).toBe('pendientes');
    expect(companyEstado('blocked')).toBe('bloqueadas');
    expect(countByEstado(rows)).toEqual({ activas: 3, pendientes: 1, bloqueadas: 1, prueba: 0 });
  });

  it('las pruebas (vigentes o vencidas) van en su propio filtro, no en activas', () => {
    expect(companyEstado('trial')).toBe('prueba');
    expect(parseEstado('prueba')).toBe('prueba');
    const withTrial = [...rows, { id: 't', name: 'Prueba', status: 'trial', signals: [] }];
    expect(countByEstado(withTrial)).toEqual({ activas: 3, pendientes: 1, bloqueadas: 1, prueba: 1 });
    expect(filterCompanies(withTrial, { estado: 'prueba' }).map((r) => r.id)).toEqual(['t']);
  });
});

describe('filterCompanies', () => {
  it('filtra por estado y ordena por nombre sin tildes', () => {
    expect(filterCompanies(rows, { estado: 'activas' }).map((r) => r.id)).toEqual(['b', 'e', 'a']);
    expect(filterCompanies(rows, { estado: 'bloqueadas' }).map((r) => r.id)).toEqual(['d']);
  });
  it('filtra por señal', () => {
    expect(filterCompanies(rows, { estado: 'activas', senal: 'inactive' }).map((r) => r.id)).toEqual(['a']);
    expect(filterCompanies(rows, { estado: 'activas', senal: 'uncontacted' }).map((r) => r.id)).toEqual(['e']);
  });
  it('combina estado, señal y búsqueda', () => {
    expect(filterCompanies(rows, { estado: 'activas', senal: 'full', q: 'epsi' }).map((r) => r.id)).toEqual(['e']);
    expect(filterCompanies(rows, { estado: 'activas', senal: 'full', q: 'zeta' })).toEqual([]);
    expect(filterCompanies(rows, { estado: 'pendientes', senal: 'full', q: 'beta' })).toEqual([]);
  });
  it('busca por nombre ignorando mayúsculas y tildes', () => {
    expect(filterCompanies(rows, { estado: 'activas', q: 'ALAMO' }).map((r) => r.id)).toEqual(['b']);
    expect(filterCompanies(rows, { estado: 'activas', q: 'epsi' }).map((r) => r.id)).toEqual(['e']);
    expect(filterCompanies(rows, { estado: 'activas', q: '  ' })).toHaveLength(3);
  });
});

describe('buildCompanyRows', () => {
  const c = {
    id: 'a', name: 'A', status: 'approved', projectCount: 1, maxProjects: 1,
    projects: [{ leads: 0, uncontacted: 2 }, { leads: 0, uncontacted: 0 }],
  };
  it('suma consultas y arma señales', () => {
    const [r] = buildCompanyRows([c], () => 40);
    expect(r.leads30).toBe(0);
    expect(r.uncontacted).toBe(2);
    expect(r.days).toBe(40);
    expect(r.signals).toEqual(['inactive', 'quiet', 'full', 'uncontacted']);
  });
  it('sin datos de ingresos no marca "sin ingresar"', () => {
    const [r] = buildCompanyRows([c], null);
    expect(r.days).toBeNull();
    expect(r.signals).not.toContain('inactive');
  });
});
