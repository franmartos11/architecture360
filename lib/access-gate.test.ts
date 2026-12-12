import { describe, it, expect } from 'vitest';
import { accessGateDecision, type AccessState } from './access-gate';

const decide = (pathname: string, state: AccessState, email: string | null = 'x@y.com') =>
  accessGateDecision({ pathname, state, email });

describe('accessGateDecision', () => {
  it.each(['pending', 'none', 'blocked'] as const)('%s en una página de admin: redirige a /admin/acceso', (state) => {
    expect(decide('/admin/proyectos', state)).toEqual({ kind: 'redirect', to: '/admin/acceso' });
  });

  it.each(['trial', 'trial_expired'] as const)('%s pasa en el panel y en la API', (state) => {
    expect(decide('/admin/proyectos', state)).toEqual({ kind: 'pass' });
    expect(decide('/api/admin/units', state)).toEqual({ kind: 'pass' });
  });

  it('pending en rutas API de admin: forbidden', () => {
    expect(decide('/api/admin/places-search', 'pending')).toEqual({ kind: 'forbidden' });
    expect(decide('/api/admin/upload', 'pending')).toEqual({ kind: 'forbidden' });
  });

  it.each([
    '/admin/login', '/admin/signup', '/admin/auth/callback', '/admin/acceso',
    '/admin/portfolio', '/api/admin/profile', '/api/admin/profile/cv', '/api/admin/profile/upload', '/api/admin/acceso/solicitar',
  ])('pending pasa en %s', (p) => {
    expect(decide(p, 'pending')).toEqual({ kind: 'pass' });
  });

  it('approved pasa en el resto', () => {
    expect(decide('/admin/edificios/x', 'approved')).toEqual({ kind: 'pass' });
    expect(decide('/api/admin/leads', 'approved')).toEqual({ kind: 'pass' });
  });

  it('plataforma: pasa para el admin global aunque no tenga empresa', () => {
    expect(decide('/admin/plataforma', 'none', 'franmartos11@gmail.com')).toEqual({ kind: 'pass' });
    expect(decide('/api/admin/plataforma/empresas', 'none', 'FranMartos11@gmail.com')).toEqual({ kind: 'pass' });
  });

  it('plataforma: not-found para cualquier otro, aunque esté approved', () => {
    expect(decide('/admin/plataforma', 'approved')).toEqual({ kind: 'not-found' });
    expect(decide('/api/admin/plataforma/empresas', 'approved')).toEqual({ kind: 'not-found' });
    expect(decide('/admin/plataforma/x', 'approved', null)).toEqual({ kind: 'not-found' });
  });

  it('un prefijo de string parecido no se cuela', () => {
    expect(decide('/admin/portfolios-raros', 'pending')).toEqual({ kind: 'redirect', to: '/admin/acceso' });
    expect(decide('/admin/accesorios', 'pending')).toEqual({ kind: 'redirect', to: '/admin/acceso' });
    expect(decide('/admin/plataformas', 'approved')).toEqual({ kind: 'pass' });
  });
});
