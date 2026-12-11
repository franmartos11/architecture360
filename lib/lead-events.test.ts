import { describe, it, expect } from 'vitest';
import { diffLeadChanges, buildEventRows, arrivalEvent, withArrival, validateNote, type LeadSnapshot } from './lead-events';

const before: LeadSnapshot = {
  status: 'nuevo', assigned_to: null, next_step: null, next_step_at: null,
  name: 'Juan', email: 'j@x.com', phone: '1155', unit_id: null, unit_name: null, discarded_at: null,
};
const NOW = new Date('2026-12-10T15:00:00Z');
const diff = (patch: Parameters<typeof diffLeadChanges>[1], ctx: Parameters<typeof diffLeadChanges>[2] = {}) => diffLeadChanges(before, patch, { now: NOW, ...ctx });

describe('diffLeadChanges', () => {
  it('sin cambios o con los mismos valores: nada para escribir ni eventos', () => {
    expect(diff({})).toEqual({ updates: {}, events: [] });
    expect(diff({ status: 'nuevo', name: 'Juan', email: 'j@x.com', phone: '1155', assignedTo: null, discarded: false, unitId: null })).toEqual({ updates: {}, events: [] });
  });

  it('etapa', () => {
    expect(diff({ status: 'contactado' })).toEqual({
      updates: { status: 'contactado' },
      events: [{ kind: 'etapa', body: 'Etapa: Nuevo → Contactado' }],
    });
  });

  it('responsable y des-asignar', () => {
    expect(diff({ assignedTo: 'u1' }, { assigneeLabel: 'Ana' })).toEqual({
      updates: { assigned_to: 'u1' },
      events: [{ kind: 'responsable', body: 'Responsable: Ana' }],
    });
    const assigned = { ...before, assigned_to: 'u1' };
    expect(diffLeadChanges(assigned, { assignedTo: null }, {})).toEqual({
      updates: { assigned_to: null },
      events: [{ kind: 'responsable', body: 'Responsable: sin asignar' }],
    });
  });

  it('próximo paso y fecha: un solo evento', () => {
    const r = diff({ nextStep: 'Llamar', nextStepAt: '2026-12-15' });
    expect(r.updates).toEqual({ next_step: 'Llamar', next_step_at: '2026-12-15' });
    expect(r.events).toEqual([{ kind: 'proximo_paso', body: 'Próximo paso: Llamar (15/12/2026)' }]);
  });

  it('solo la fecha cambia: usa el texto que ya había', () => {
    const b = { ...before, next_step: 'Llamar', next_step_at: '2026-12-15' };
    const r = diffLeadChanges(b, { nextStepAt: '2026-12-20' }, {});
    expect(r.updates).toEqual({ next_step_at: '2026-12-20' });
    expect(r.events).toEqual([{ kind: 'proximo_paso', body: 'Próximo paso: Llamar (20/12/2026)' }]);
  });

  it('borrar el próximo paso', () => {
    const b = { ...before, next_step: 'Llamar', next_step_at: '2026-12-15' };
    const r = diffLeadChanges(b, { nextStep: null, nextStepAt: null }, {});
    expect(r.updates).toEqual({ next_step: null, next_step_at: null });
    expect(r.events).toEqual([{ kind: 'proximo_paso', body: 'Próximo paso: sin definir' }]);
  });

  it('descartar y recuperar', () => {
    expect(diff({ discarded: true })).toEqual({
      updates: { discarded_at: NOW.toISOString() },
      events: [{ kind: 'descartada', body: 'Consulta descartada' }],
    });
    const gone = { ...before, discarded_at: '2026-12-01T00:00:00Z' };
    expect(diffLeadChanges(gone, { discarded: false }, {})).toEqual({
      updates: { discarded_at: null },
      events: [{ kind: 'recuperada', body: 'Consulta recuperada' }],
    });
    // descartar una ya descartada no es un cambio
    expect(diffLeadChanges(gone, { discarded: true }, {}).events).toEqual([]);
  });

  it('contacto: un solo evento aunque cambien varios campos', () => {
    const r = diff({ name: 'Juan Pérez', phone: '1166', email: null });
    expect(r.updates).toEqual({ name: 'Juan Pérez', phone: '1166', email: null });
    expect(r.events).toEqual([{ kind: 'contacto', body: 'Contacto actualizado: nombre, email, teléfono' }]);
  });

  it('unidad: actualiza unit_id y unit_name', () => {
    expect(diff({ unitId: 'un1' }, { unitName: '3B' })).toEqual({
      updates: { unit_id: 'un1', unit_name: '3B' },
      events: [{ kind: 'unidad', body: 'Unidad: 3B' }],
    });
    const b = { ...before, unit_id: 'un1', unit_name: '3B' };
    expect(diffLeadChanges(b, { unitId: null }, {})).toEqual({
      updates: { unit_id: null, unit_name: null },
      events: [{ kind: 'unidad', body: 'Unidad: sin unidad' }],
    });
  });

  it('varios cambios a la vez: un evento por campo', () => {
    const r = diff({ status: 'cerrado', assignedTo: 'u1', discarded: true }, { assigneeLabel: 'Ana' });
    expect(r.events.map((e) => e.kind)).toEqual(['etapa', 'responsable', 'descartada']);
  });
});

describe('buildEventRows', () => {
  it('agrega lead, proyecto y usuario a cada evento', () => {
    expect(buildEventRows([{ kind: 'nota', body: 'hola' }], { leadId: 'l1', projectId: 'p1', userId: 'u1' })).toEqual([
      { lead_id: 'l1', project_id: 'p1', user_id: 'u1', kind: 'nota', body: 'hola' },
    ]);
  });
});

describe('arrivalEvent / withArrival', () => {
  it('llegada sintética con la fuente', () => {
    expect(arrivalEvent({ created_at: '2026-12-01T10:00:00Z', source: 'whatsapp_bot' })).toEqual({
      id: 'arrival', kind: 'llegada', body: 'Llegó por WhatsApp', created_at: '2026-12-01T10:00:00Z', user_id: null, synthetic: true,
    });
    expect(arrivalEvent({ created_at: 'x', source: 'manual' }).body).toBe('Cargada a mano');
    expect(arrivalEvent({ created_at: 'x', source: null }).body).toBe('Llegó la consulta');
  });

  it('withArrival pone la llegada al final (más nuevo primero)', () => {
    const out = withArrival([{ id: 'e1', kind: 'nota', body: 'x', created_at: '2026-12-02T00:00:00Z', user_id: 'u1' }], { created_at: '2026-12-01T00:00:00Z', source: 'sitio' });
    expect(out.map((e) => e.id)).toEqual(['e1', 'arrival']);
    expect(out[0]).toMatchObject({ synthetic: false });
  });
});

describe('validateNote', () => {
  it('recorta y acepta 1 a 2000 caracteres', () => {
    expect(validateNote('  hola  ')).toEqual({ body: 'hola' });
    expect(validateNote('a'.repeat(2000))).toEqual({ body: 'a'.repeat(2000) });
  });
  it('saca el markup y los caracteres de control; el largo se mide después', () => {
    expect(validateNote('<b>hola</b><script>x()</script>\x00 che')).toEqual({ body: 'hola che' });
    expect(validateNote('<i>' + 'a'.repeat(2000) + '</i>')).toEqual({ body: 'a'.repeat(2000) });
    expect(validateNote('<b></b>')).toEqual({ error: expect.any(String) });
  });
  it('rechaza vacío, solo espacios, largo y no-texto', () => {
    for (const v of ['', '   ', 'a'.repeat(2001), 5, null, undefined]) expect(validateNote(v)).toEqual({ error: expect.any(String) });
  });
});
