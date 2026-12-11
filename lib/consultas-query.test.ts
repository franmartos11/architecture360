import { describe, it, expect } from 'vitest';
import { consultasQuery } from './consultas-query';

const DEFAULTS = { stage: 'all', project: '', responsable: '', orden: 'viejas', q: '' } as const;

describe('consultasQuery', () => {
  it('los filtros por defecto no piden nada', () => {
    expect(consultasQuery(DEFAULTS).toString()).toBe('');
  });

  it('cada filtro con su parámetro, siempre en el mismo orden', () => {
    const q = consultasQuery({ stage: 'descartadas', project: 'p1', responsable: 'sin', orden: 'recientes', q: 'ana' });
    expect(q.toString()).toBe('project=p1&responsable=sin&status=descartadas&q=ana&orden=recientes');
  });

  it('una etapa va como status; orden viejas no se manda', () => {
    expect(Object.fromEntries(consultasQuery({ ...DEFAULTS, stage: 'nuevo' }))).toEqual({ status: 'nuevo' });
  });
});
