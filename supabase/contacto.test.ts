import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Botón de consulta: cambiar a dónde van las consultas (modo y número de
// WhatsApp) es de administrador en adelante, también escribiendo directo a
// la base con la sesión de un editor (RLS deja a cualquier miembro editar
// projects; el trigger guard_project_owner_fields es el que corta).
const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');

/** Cuerpo de la última definición de la función (la que queda vigente). */
function ultimaDefinicion(nombre: string): string {
  const defs = [...schema.matchAll(new RegExp(`create or replace function ${nombre}\\(\\)[\\s\\S]*?\\n\\$\\$;`, 'g'))];
  expect(defs.length).toBeGreaterThan(0);
  return defs[defs.length - 1][0];
}

describe('schema.sql: botón de consulta', () => {
  it('agrega las tres columnas con su default y sus checks', () => {
    expect(schema).toMatch(/add column if not exists contacto_modo text not null default 'formulario'/);
    expect(schema).toMatch(/add column if not exists contacto_whatsapp_origen text not null default 'bot'/);
    expect(schema).toMatch(/add column if not exists contacto_whatsapp_manual text;/);
    expect(schema).toMatch(/check \(contacto_modo in \('formulario', 'whatsapp'\)\)/);
    expect(schema).toMatch(/check \(contacto_whatsapp_origen in \('bot', 'manual'\)\)/);
  });

  it('el trigger de guarda exige rango de administrador para cambiar cualquiera de las tres', () => {
    const fn = ultimaDefinicion('guard_project_owner_fields');
    for (const col of ['contacto_modo', 'contacto_whatsapp_origen', 'contacto_whatsapp_manual']) {
      expect(fn).toContain(`new.${col} is distinct from old.${col}`);
    }
    // El chequeo de contacto cae dentro de un bloque con project_role_rank(old.id) < 3.
    const bloque = fn.slice(fn.indexOf('new.contacto_modo is distinct from'));
    expect(bloque).toMatch(/project_role_rank\(old\.id\) < 3/);
  });
});
