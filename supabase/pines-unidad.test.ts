import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Los pines del plano (floors.unit_dots) guardan el CÓDIGO de la unidad.
// Renombrar una unidad dejaba el pin huérfano y el plano público mostraba
// un "?" en vez de la etiqueta. El trigger units_rename_floor_dots lo mueve
// al código nuevo en el mismo UPDATE, venga de la ficha o del asistente.
const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');

describe('schema.sql: pines del plano siguen al código de la unidad', () => {
  const fnStart = schema.lastIndexOf('create or replace function units_rename_floor_dots()');
  const fn = schema.slice(fnStart, schema.indexOf('$$;', fnStart));

  it('define la función y el trigger solo para cambios de código', () => {
    expect(fnStart).toBeGreaterThan(-1);
    expect(schema).toMatch(/create trigger units_rename_floor_dots\s+after update of code on units\s+for each row when \(old\.code is distinct from new\.code\)/);
  });

  it('reemplaza el código viejo por el nuevo solo en el piso de la unidad', () => {
    expect(fn).toContain("e.d->>'unitId' = old.code");
    expect(fn).toContain("jsonb_set(e.d, '{unitId}', to_jsonb(new.code))");
    expect(fn).toContain('where f.id = new.floor_id');
  });

  it('descarta un pin huérfano que ya tuviera el código nuevo y conserva el orden', () => {
    expect(fn).toContain("e.d->>'unitId' is distinct from new.code");
    expect(fn).toContain('order by e.ord');
  });

  it('corre con search_path fijo (security definer)', () => {
    expect(fn).toMatch(/security definer set search_path = public/);
  });
});
