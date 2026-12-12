import { describe, expect, it } from 'vitest';
import {
  TRIAL_CHAT_TURNS_PER_DAY,
  TRIAL_CODE_MINUTES,
  TRIAL_DAYS,
  TRIAL_MAX_PROJECTS,
  TRIAL_WARN_DAYS,
  companyCanEdit,
  companyIsLive,
  generateTrialCode,
  trialDaysLeft,
} from './trial';

describe('topes de la prueba', () => {
  it('tiene los valores acordados', () => {
    expect(TRIAL_DAYS).toBe(30);
    expect(TRIAL_MAX_PROJECTS).toBe(1);
    expect(TRIAL_CODE_MINUTES).toBe(30);
    expect(TRIAL_CHAT_TURNS_PER_DAY).toBe(50);
    expect(TRIAL_WARN_DAYS).toBe(7);
  });
});

describe('companyIsLive', () => {
  it('una prueba vigente está en línea hasta su fecha de fin', () => {
    expect(companyIsLive('trial', '2026-12-20T00:00:00Z', new Date('2026-12-19T23:59:00Z'))).toBe(true);
  });

  it('una prueba vencida no está en línea', () => {
    expect(companyIsLive('trial', '2026-12-20T00:00:00Z', new Date('2026-12-20T00:01:00Z'))).toBe(false);
  });

  it('una prueba sin fecha no está en línea', () => {
    expect(companyIsLive('trial', null, new Date('2026-12-19T00:00:00Z'))).toBe(false);
  });

  it('aprobada sí; pendiente y bloqueada no', () => {
    const now = new Date('2026-12-19T00:00:00Z');
    expect(companyIsLive('approved', null, now)).toBe(true);
    expect(companyIsLive('blocked', null, now)).toBe(false);
    expect(companyIsLive('pending', null, now)).toBe(false);
  });
});

describe('companyCanEdit', () => {
  it('aprobada y en prueba (vencida o no) editan', () => {
    expect(companyCanEdit('trial')).toBe(true);
    expect(companyCanEdit('approved')).toBe(true);
  });

  it('pendiente y bloqueada no editan', () => {
    expect(companyCanEdit('pending')).toBe(false);
    expect(companyCanEdit('blocked')).toBe(false);
  });
});

describe('trialDaysLeft', () => {
  it('cuenta los días enteros que faltan, redondeando hacia arriba', () => {
    expect(trialDaysLeft('2026-12-20T00:00:00Z', new Date('2026-12-08T12:00:00Z'))).toBe(12);
  });

  it('con la fecha ya pasada da 0', () => {
    expect(trialDaysLeft('2026-12-20T00:00:00Z', new Date('2026-12-25T00:00:00Z'))).toBe(0);
  });
});

describe('generateTrialCode', () => {
  it('rellena con ceros a la izquierda', () => {
    expect(generateTrialCode(() => 0)).toBe('000000');
  });

  it('siempre tiene 6 dígitos', () => {
    expect(generateTrialCode(() => 0.999999)).toMatch(/^\d{6}$/);
    expect(generateTrialCode()).toMatch(/^\d{6}$/);
  });
});
