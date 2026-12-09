import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Chequeos estáticos de supabase/empresas-migracion.sql (se corre una sola
// vez en producción, después del bloque "Empresas y cupo" de schema.sql).
// La corrida contra una base real (vista previa, migración y migración otra
// vez sin cambios) está en el reporte de la tarea.

const PATH = join(__dirname, 'empresas-migracion.sql');
const sql = existsSync(PATH) ? readFileSync(PATH, 'utf8') : '';

const PREVIEW_HEADER = '-- ═══ 1. Vista previa (solo lectura) ═══';
const MIGRATION_HEADER = '-- ═══ 2. Migración (idempotente) ═══';

// Sin comentarios de línea: los chequeos miran el SQL, no la explicación.
function code(text: string): string {
  return text.replace(/--.*$/gm, '');
}

function part(from: string, to?: string): string {
  const start = sql.indexOf(from);
  if (start < 0) return '';
  const end = to ? sql.indexOf(to, start) : -1;
  return sql.slice(start, end < 0 ? undefined : end);
}

const preview = part(PREVIEW_HEADER, MIGRATION_HEADER);
const migration = part(MIGRATION_HEADER);

// Sentencias de la migración (el archivo no tiene bloques $$, así que
// cortar por ';' alcanza).
const statements = code(migration)
  .split(';')
  .map((s) => s.replace(/\s+/g, ' ').trim().toLowerCase())
  .filter(Boolean);

const withInsertInto = (table: string) =>
  statements.filter((s) => new RegExp(`\\binsert into ${table}\\b`).test(s));

describe('empresas-migracion.sql', () => {
  it('existe y tiene las dos partes, en orden', () => {
    expect(sql).not.toBe('');
    expect(sql.indexOf(PREVIEW_HEADER)).toBeGreaterThanOrEqual(0);
    expect(sql.indexOf(MIGRATION_HEADER)).toBeGreaterThan(sql.indexOf(PREVIEW_HEADER));
  });

  it('la cabecera ordena la corrida: vista previa dentro de begin/rollback, después schema + migración de corrido', () => {
    // Cabecera como texto corrido (sin los "--" de cada línea).
    const header = sql.slice(0, sql.indexOf(PREVIEW_HEADER)).replace(/\n--\s*/g, ' ');
    // La vista previa necesita las tablas del bloque de schema: se la corre
    // con ese bloque dentro de una transacción que se deshace.
    expect(header).toMatch(/begin;[\s\S]*Empresas y cupo[\s\S]*vista previa[\s\S]*rollback;/i);
    const rollbackAt = header.indexOf('rollback;');
    const deCorrido = header.search(/de corrido/i);
    expect(deCorrido).toBeGreaterThan(rollbackAt);
  });

  it('la vista previa no escribe nada (sin insert, update, delete ni DDL)', () => {
    expect(code(preview)).toMatch(/\bselect\b/i);
    expect(code(preview)).not.toMatch(/\b(insert|update|delete|alter|create|drop|truncate)\b/i);
  });

  it('cada insert into companies está protegido: solo dueños con proyectos sin empresa y sin company_members', () => {
    const inserts = withInsertInto('companies');
    expect(inserts.length).toBeGreaterThan(0);
    for (const s of inserts) {
      expect(s).toMatch(/company_id is null/);
      expect(s).toMatch(/not exists \( ?select 1 from company_members/);
    }
  });

  it('la empresa nueva sale aprobada, con nombre de perfil o mail, cupo = proyectos y el dueño de administrador', () => {
    const [s] = withInsertInto('companies');
    expect(s).toContain("'approved'");
    expect(s).toContain("coalesce(nullif(pr.display_name, ''), nullif(split_part(u.email, '@', 1), '')");
    expect(s).toMatch(/count\(\*\)/);
    expect(s).toMatch(/approved_at/);
    expect(s).toMatch(/\binsert into company_members\b/);
    expect(s).toContain("'administrador'");
  });

  it('los miembros entran solo si no tienen empresa y todos sus proyectos aceptados son de una sola', () => {
    const inserts = withInsertInto('company_members').filter((s) => s.includes('project_members'));
    expect(inserts).toHaveLength(1);
    const [s] = inserts;
    expect(s).toContain("pm.status = 'accepted'");
    expect(s).toMatch(/not exists \( ?select 1 from company_members/);
    expect(s).toMatch(/having count\(distinct p\.company_id\) = 1/);
    expect(s).toMatch(/on conflict \(user_id\) do nothing/);
  });

  it('los conflictos se guardan una fila por proyecto, sin duplicar', () => {
    const inserts = withInsertInto('company_migration_conflicts');
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toContain("pm.status = 'accepted'");
    expect(inserts[0]).toMatch(/on conflict do nothing$/);
  });

  it('proyectos, fuentes y temas solo completan company_id vacío (no pisan lo cargado)', () => {
    for (const table of ['projects', 'fonts', 'saved_themes']) {
      const updates = statements.filter((s) => s.startsWith(`update ${table} `));
      expect(updates, table).toHaveLength(1);
      expect(updates[0], table).toMatch(new RegExp(`${table}\\.company_id is null`));
    }
  });

  it('no borra nada', () => {
    expect(code(sql)).not.toMatch(/\b(delete|truncate|drop)\b/i);
  });

  it('termina exigiendo company_id en projects', () => {
    expect(statements.at(-1)).toBe('alter table projects alter column company_id set not null');
  });
});
