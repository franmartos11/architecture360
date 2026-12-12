import { describe, it, expect } from 'vitest';
import { consultasQuery } from './consultas-query';

const DEFAULTS = { stage: 'all', project: '', responsable: '', orden: '', q: '' } as const;

describe('consultasQuery', () => {
  it('los filtros por defecto no piden nada', () => {
    expect(consultasQuery(DEFAULTS).toString()).toBe('');
  });

  it('cada filtro con su parámetro, siempre en el mismo orden', () => {
    const q = consultasQuery({ stage: 'descartadas', project: 'p1', responsable: 'sin', orden: 'recientes', q: 'ana' });
    expect(q.toString()).toBe('project=p1&responsable=sin&status=descartadas&q=ana&orden=recientes');
    expect(consultasQuery({ ...DEFAULTS, paso: 'vencido' }).toString()).toBe('paso=vencido');
  });

  it('una etapa va como status; sin orden elegido no se manda (el de la pestaña), elegido sí', () => {
    expect(Object.fromEntries(consultasQuery({ ...DEFAULTS, stage: 'nuevo' }))).toEqual({ status: 'nuevo' });
    expect(Object.fromEntries(consultasQuery({ ...DEFAULTS, stage: 'nuevo', orden: 'viejas' }))).toEqual({ status: 'nuevo', orden: 'viejas' });
  });
});
