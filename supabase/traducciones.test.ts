import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Traducciones del contenido (multi-idioma, etapa 2). El sitio público las lee
// con la anon key (solo de proyectos publicados); corregirlas es de editor en
// adelante; el candado de las corridas lo toca solo el servidor (service-role).
const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');

type Policy = { name: string; table: string; command: string; roles: string; body: string };
// Una policy por (tabla, nombre), la última que crea el archivo: bloques
// posteriores (ej. "Empresas y cupo") redefinen algunas con el mismo nombre.
const policies: Policy[] = [
  ...new Map(
    [...schema.matchAll(/create policy "([^"]+)" on (\w+) for (\w+) to ([\w, ]+?)\s*\n([\s\S]*?);/g)]
      .map(m => [`${m[2]}:${m[1]}`, { name: m[1], table: m[2], command: m[3], roles: m[4].trim(), body: m[5] }] as const),
  ).values(),
];
const de = (tabla: string) => policies.filter(p => p.table === tabla);

describe('schema.sql: content_translations', () => {
  it('existe, con RLS, solo inglés y una fila por campo', () => {
    expect(schema).toMatch(/create table if not exists content_translations \(/);
    expect(schema).toMatch(/alter table content_translations enable row level security;/);
    expect(schema).toMatch(/check \(locale in \('en'\)\)/);
    expect(schema).toMatch(/unique \(project_id, locale, clave\)/);
  });

  it('se lee desde afuera solo si el proyecto está publicado (o sos del proyecto)', () => {
    const lectura = de('content_translations').filter(p => p.command === 'select');
    const publica = lectura.filter(p => p.roles.includes('anon'));
    expect(publica).toHaveLength(1);
    expect(publica[0].body).toMatch(/p\.published/);
    const miembros = lectura.filter(p => p.roles === 'authenticated');
    expect(miembros).toHaveLength(1);
    expect(miembros[0].body).toMatch(/project_role_rank\(content_translations\.project_id\)\)? >= 1/);
  });

  it('ninguna policy para anon usa project_role_rank (anon no puede ejecutarla)', () => {
    for (const p of de('content_translations').filter(p => p.roles.includes('anon'))) {
      expect(p.body).not.toMatch(/project_role_rank/);
    }
  });

  it('corregir es de editor en adelante, y anon no escribe', () => {
    const escritura = de('content_translations').filter(p => p.command !== 'select');
    expect(escritura.map(p => p.command).sort()).toEqual(['delete', 'insert', 'update']);
    for (const p of escritura) {
      expect(p.roles).toBe('authenticated');
      expect(p.body).toMatch(/project_role_rank\(content_translations\.project_id\)\)? >= 1/);
    }
    const conCheck = escritura.filter(p => p.command !== 'delete');
    for (const p of conCheck) expect(p.body).toMatch(/with check/);
  });
});

describe('schema.sql: content_translation_runs', () => {
  it('tiene RLS y ninguna policy: solo la toca el servidor', () => {
    expect(schema).toMatch(/create table if not exists content_translation_runs \(/);
    expect(schema).toMatch(/alter table content_translation_runs enable row level security;/);
    expect(schema).not.toMatch(/create policy "[^"]+" on content_translation_runs/);
  });
});

describe('schema.sql: wa_uso_ia', () => {
  it('acepta el origen traduccion', () => {
    const checks = [...schema.matchAll(/add constraint wa_uso_ia_origen_check\s+check \(origen in \(([^)]*)\)\)/g)];
    expect(checks.at(-1)?.[1]).toContain("'traduccion'");
  });
});
