import { describe, it, expect } from 'vitest';
import { primerosPasos, ONBOARDING_SINCE, type PrimerosPasosInput } from './primeros-pasos';

const base: PrimerosPasosInput = {
  createdAt: '2026-12-20T10:00:00Z', hiddenAt: null, status: 'trial',
  projects: [], chatOn: false, botConnected: false, members: 1, invitations: 0,
};
const done = (r: ReturnType<typeof primerosPasos>) => Object.fromEntries((r?.pasos ?? []).map((p) => [p.key, p.done]));

describe('primerosPasos', () => {
  it('el corte es el 15 de diciembre de 2026', () => {
    expect(ONBOARDING_SINCE).toBe('2026-12-12');
  });

  it('empresa creada antes del corte: null', () => {
    expect(primerosPasos({ ...base, createdAt: '2026-12-11T23:59:59Z' })).toBeNull();
  });

  it('empresa nueva sin proyectos: cinco pasos sin hacer, con link', () => {
    const r = primerosPasos(base);
    expect(r?.pasos.map((p) => p.key)).toEqual(['proyecto', 'obligatorio', 'publicar', 'chat', 'equipo']);
    expect(r?.pasos.every((p) => !p.done && p.href.startsWith('/admin/'))).toBe(true);
  });

  it('con proyecto publicado y chat prendido: null (equipo es opcional)', () => {
    expect(primerosPasos({ ...base, projects: [{ published: true, readiness: true }], chatOn: true })).toBeNull();
  });

  it('con hiddenAt: null', () => {
    expect(primerosPasos({ ...base, hiddenAt: '2026-12-21T00:00:00Z' })).toBeNull();
  });

  it('en prueba el paso del chat no menciona WhatsApp; aprobada sí', () => {
    const trial = primerosPasos(base)?.pasos.find((p) => p.key === 'chat');
    expect(trial?.label).toBe('Prendé el chat del sitio');
    expect(trial?.label).not.toMatch(/whatsapp/i);
    const aprobada = primerosPasos({ ...base, status: 'approved' })?.pasos.find((p) => p.key === 'chat');
    expect(aprobada?.label).toBe('Prendé el chat o conectá el WhatsApp del bot');
  });

  it('proyecto sin publicar pero listo: tilda proyecto y lo mínimo', () => {
    expect(done(primerosPasos({ ...base, projects: [{ published: false, readiness: true }] }))).toMatchObject({ proyecto: true, obligatorio: true, publicar: false });
  });

  it('proyecto publicado cuenta como lo mínimo cargado', () => {
    expect(done(primerosPasos({ ...base, projects: [{ published: true, readiness: false }] }))).toMatchObject({ obligatorio: true, publicar: true });
  });

  it('el bot conectado tilda el chat solo en empresas aprobadas', () => {
    expect(done(primerosPasos({ ...base, botConnected: true }))).toMatchObject({ chat: false });
    expect(done(primerosPasos({ ...base, status: 'approved', botConnected: true }))).toMatchObject({ chat: true });
  });

  it('equipo: se tilda con otro miembro o con una invitación, no con el administrador solo', () => {
    expect(done(primerosPasos(base)).equipo).toBe(false);
    expect(done(primerosPasos({ ...base, members: 2 })).equipo).toBe(true);
    expect(done(primerosPasos({ ...base, invitations: 1 })).equipo).toBe(true);
  });

  it('todo hecho menos equipo, null; con falta algo obligatorio, aparece', () => {
    const ok = { ...base, projects: [{ published: true, readiness: true }], chatOn: true };
    expect(primerosPasos(ok)).toBeNull();
    expect(primerosPasos({ ...ok, chatOn: false })).not.toBeNull();
  });
});
