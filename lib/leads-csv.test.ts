import { describe, it, expect } from 'vitest';
import { leadsCsv } from './leads-csv';
import type { Lead } from '@/types';

const lead = (extra: Partial<Lead>): Lead => ({
  id: 'l1', project_id: 'p1', unit_id: null, unit_name: 'D2-A', name: 'Lucía, la de "arriba"', email: 'l@x.com', phone: '11', method: null,
  message: 'Hola\nquiero ver', source: 'chat_web', ref: 'remax', status: 'contactado', wa_conversacion_id: null, created_at: '2026-12-09T13:00:00Z', ...extra,
});

describe('leadsCsv', () => {
  it('encabezado, canal por su nombre, etapa en palabras y comillas donde hace falta; con BOM para Excel', () => {
    const csv = leadsCsv([lead({}), lead({ id: 'l2', ref: 'otra', status: 'nuevo', calificacion: { temperatura: 'caliente' } as Lead['calificacion'] })], [{ slug: 'remax', name: 'RE/MAX' }]);
    expect(csv.startsWith('﻿Nombre,Email,Teléfono,Unidad,Medio,Origen,Canal,Estado,Interés,Mensaje,Fecha\n')).toBe(true);
    expect(csv).toContain('"Lucía, la de ""arriba"""');
    expect(csv).toContain(',RE/MAX,Contactado,,"Hola\nquiero ver",');
    expect(csv).toContain(',?ref=otra,Nuevo,Caliente,');
    expect(csv).toContain('9/12/2026'); // en hora de Argentina
  });
});
