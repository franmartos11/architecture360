import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Chequeos estáticos del bloque "Reparto automático de consultas" de
// schema.sql (el trigger que asigna por turno). Lo que importa es la última
// definición de la función, que es la que queda al re-ejecutar el archivo.

const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');

function lastFunction(name: string): string {
  const start = schema.lastIndexOf(`create or replace function ${name}(`);
  if (start < 0) return '';
  const open = schema.indexOf('$$', start);
  const close = schema.indexOf('$$;', open + 2);
  return schema.slice(start, close + 3);
}

const fn = lastFunction('asignar_consulta_por_turno');

describe('schema.sql: reparto de consultas por turno', () => {
  it('las columnas se agregan sin pisar datos, apagado por defecto', () => {
    expect(schema).toContain('alter table companies add column if not exists reparto_activo boolean not null default false;');
    expect(schema).toContain('alter table company_members add column if not exists recibe_consultas boolean not null default false;');
    expect(schema).toContain('alter table company_members add column if not exists ultima_consulta_at timestamptz;');
  });

  it('el trigger corre antes de insertar cada consulta', () => {
    expect(schema).toMatch(/drop trigger if exists leads_asignar_por_turno on leads;\s*create trigger leads_asignar_por_turno before insert on leads\s*for each row execute function asignar_consulta_por_turno\(\);/);
  });

  it('nunca pisa un responsable que ya viene puesto', () => {
    expect(fn).toMatch(/if new\.assigned_to is not null then\s*return new;/);
  });

  it('security definer con search_path fijo', () => {
    expect(fn).toContain('security definer set search_path = public, pg_temp');
  });

  it('solo con el reparto prendido, y bloquea la empresa para que dos a la vez no caigan en la misma persona', () => {
    expect(fn).toContain('c.reparto_activo');
    expect(fn).toContain('for update of c');
  });

  it('elige entre administradores y gestores que reciben consultas, al que hace más que no recibe', () => {
    expect(fn).toContain("recibe_consultas and role in ('administrador', 'gestor')");
    expect(fn).toContain('order by ultima_consulta_at asc nulls first');
    expect(fn).toContain('update company_members set ultima_consulta_at = now()');
  });
});
