import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Chequeos estáticos del bloque "Empresas y cupo" de schema.sql. El archivo se
// vuelve a correr entero y cada bloque redefine políticas y funciones de más
// arriba, así que lo que importa es el estado FINAL: la última definición de
// cada función y las políticas que quedan vivas después de todos los
// `drop policy` / `create policy` en orden. Las pruebas contra una base real
// están en supabase/tests/empresas-verificacion.sql.

const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');

const EMPRESA_TABLES = ['companies', 'company_members', 'company_invitations', 'company_migration_conflicts'];

type Policy = { name: string; table: string; command: string; body: string };

// Recorre los create/drop de políticas en orden: un drop posterior al último
// create la saca del estado final.
function finalPolicies(): Policy[] {
  const vivas = new Map<string, Policy>();
  const re = /(create|drop) policy (?:if exists )?"([^"]+)"\s+on ([\w.]+)([\s\S]*?);/g;
  for (const m of schema.matchAll(re)) {
    const [, verb, name, table, rest] = m;
    const key = `${table}:${name}`;
    if (verb === 'drop') {
      vivas.delete(key);
    } else {
      const command = /^\s*for (\w+)/.exec(rest)?.[1] ?? 'all';
      vivas.set(key, { name, table, command, body: m[0] });
    }
  }
  return [...vivas.values()];
}

// Texto de la última `create or replace function <name>(`, hasta el cierre de
// su cuerpo ($$;).
function lastFunction(name: string): string {
  const start = schema.lastIndexOf(`create or replace function ${name}(`);
  if (start < 0) return '';
  const open = schema.indexOf('$$', start);
  const close = schema.indexOf('$$;', open + 2);
  return schema.slice(start, close + 3);
}

const BLOCK_HEADER = '-- ═══ Empresas y cupo (2026-12-09) ═══';
const block = schema.includes(BLOCK_HEADER) ? schema.slice(schema.indexOf(BLOCK_HEADER)) : '';

const OWNER_UID = /owner_id\s*=\s*auth\.uid\(\)|auth\.uid\(\)\s*=\s*(?:\w+\.)?owner_id/;

describe('schema.sql: empresas y cupo', () => {
  it('encuentra las policies finales (que el test no pase en vacío)', () => {
    expect(finalPolicies().length).toBeGreaterThan(50);
  });

  it('el bloque va al final con su cabecera y la referencia al spec', () => {
    expect(block).not.toBe('');
    expect(block).toContain('docs/superpowers/specs/2026-12-09-empresas-y-panel-global-design.md');
  });

  it.each(EMPRESA_TABLES)('crea la tabla %s (idempotente) con RLS', table => {
    expect(schema).toContain(`create table if not exists ${table} (`);
    expect(schema).toContain(`alter table ${table} enable row level security;`);
  });

  it('company_members: una persona, una empresa', () => {
    const def = /create table if not exists company_members \(([\s\S]*?)\n\);/.exec(schema)?.[1] ?? '';
    expect(def).toContain('user_id uuid not null unique');
  });

  it('company_invitations: una sola pendiente por (empresa, mail), mail en minúsculas', () => {
    expect(block).toMatch(/create unique index if not exists \w+\s+on company_invitations ?\(company_id, email\) where status = 'pending'/);
    expect(block).toContain('check (email = lower(email))');
  });

  it.each(EMPRESA_TABLES)('%s no tiene policies de escritura para usuarios', table => {
    const abiertas = finalPolicies().filter(p => p.table === table && p.command !== 'select');
    expect(abiertas.map(p => `${p.name} (for ${p.command})`)).toEqual([]);
  });

  it('company_migration_conflicts no tiene ninguna policy (solo service role)', () => {
    expect(finalPolicies().filter(p => p.table === 'company_migration_conflicts')).toEqual([]);
  });

  it('ninguna policy final da permisos por owner_id = auth.uid(), salvo las permitidas', () => {
    const permitidas = (p: Policy) =>
      (p.table === 'fonts' && p.name === 'owner manage fonts') ||
      (p.table === 'saved_themes' && p.name === 'owner manage saved_themes') ||
      (p.table === 'projects' && p.name === 'owner insert projects');
    const conOwner = finalPolicies().filter(p => OWNER_UID.test(p.body) && !permitidas(p));
    expect(conOwner.map(p => `${p.table}: ${p.name}`)).toEqual([]);
  });

  it('crear una transferencia de propiedad exige rango 4 (no alcanza con ser owner_id)', () => {
    const p = finalPolicies().find(x => x.table === 'project_ownership_transfers' && x.name === 'owner create ownership transfers');
    expect(p?.command).toBe('insert');
    expect(p?.body).toMatch(/project_role_rank\(project_ownership_transfers\.project_id\)\)? >= 4/);
    expect(p?.body).not.toMatch(/owner_id/);
    expect(block).toContain('create policy "owner create ownership transfers"');
  });

  it('las "public read …" (to anon) no llaman funciones que anon no puede ejecutar', () => {
    // Una policy "to anon" que nombra project_role_rank / my_company_id falla
    // entera para el visitante (permission denied), aunque el OR no llegue a
    // evaluarla: el sitio público dejaría de cargar.
    const anon = finalPolicies().filter(p => /\bto anon\b/.test(p.body));
    expect(anon.length).toBeGreaterThan(5);
    const rotas = anon.filter(p => /project_role_rank|my_company_id|my_company_role/.test(p.body));
    expect(rotas.map(p => `${p.table}: ${p.name}`)).toEqual([]);
  });

  it('las public read del contenido quedan solo en "published"', () => {
    const tablas = ['projects', 'buildings', 'floors', 'units', 'aerial_slides', 'aerial_hotspots', 'amenities', 'points_of_interest', 'content_translations'];
    for (const t of tablas) {
      const p = finalPolicies().find(x => x.table === t && x.name === `public read ${t}`);
      expect(p, t).toBeDefined();
      expect(p!.body, t).toMatch(/published/);
      expect(p!.body, t).not.toMatch(/owner_id/);
    }
  });

  it('crear proyectos: solo administrador de la propia empresa, a su nombre', () => {
    const p = finalPolicies().find(x => x.table === 'projects' && x.name === 'owner insert projects');
    expect(p?.command).toBe('insert');
    expect(p?.body).toMatch(/company_id = \(select my_company_id\(\)\)/);
    expect(p?.body).toMatch(/\(select my_company_role\(\)\) = 'administrador'/);
    expect(p?.body).toMatch(OWNER_UID);
  });

  it('members read projects ve la fila nueva de un insert … returning (compara columnas, no solo el rango)', () => {
    const p = finalPolicies().find(x => x.table === 'projects' && x.name === 'members read projects');
    // Desde la prueba de 30 días (2026-12-12): puede editar = aprobada o en prueba, vencida o no.
    expect(p?.body).toMatch(/company_id = \(select my_company_id\(\)\) and company_can_edit\(company_id\)/);
    expect(p?.body).toMatch(/project_role_rank\(projects\.id\)\)? >= 1/);
  });

  it('borrar proyectos y leer dominios van por rango', () => {
    const del = finalPolicies().find(x => x.table === 'projects' && x.name === 'owner delete projects');
    expect(del?.body).toMatch(/project_role_rank\(projects\.id\)\)? >= 4/);
    const dom = finalPolicies().find(x => x.table === 'project_domains' && x.name === 'owner read project_domains');
    expect(dom?.body).toMatch(/project_role_rank\(project_domains\.project_id\)\)? >= 3/);
  });

  it('project_role_rank lee el rol de empresa, no los miembros por proyecto', () => {
    const fn = lastFunction('project_role_rank');
    expect(fn).not.toBe('');
    expect(fn).not.toMatch(/project_members/);
    expect(fn).toMatch(/company_members/);
    expect(fn).toMatch(/company_can_edit/);
  });

  it('public_project_chat se apaga con la empresa inactiva', () => {
    expect(lastFunction('public_project_chat')).toMatch(/company_is_active\(p\.company_id\)/);
  });

  it('guard_project_owner_fields: show_in_portfolio por rango 4 y company_id fijo', () => {
    const fn = lastFunction('guard_project_owner_fields');
    expect(fn).toMatch(/project_role_rank\(old\.id\) < 4/);
    expect(fn).not.toMatch(/auth\.uid\(\) <> old\.owner_id/);
    expect(fn).toMatch(/new\.company_id is distinct from old\.company_id/);
  });

  it('el trigger de cupo bloquea la fila de la empresa y usa los códigos de error', () => {
    const fn = lastFunction('enforce_company_project_quota');
    expect(fn).toMatch(/from companies[\s\S]*for update/);
    expect(fn).toContain("'EMPRESA_NO_APROBADA'");
    expect(fn).toContain("'CUPO_AGOTADO'");
    expect(block).toMatch(/create trigger enforce_company_project_quota\s+before insert on projects/);
  });

  it.each([
    ['my_company_id()', 'authenticated'],
    ['my_company_role()', 'authenticated'],
    ['my_access_state()', 'authenticated'],
    ['company_is_active(uuid)', 'anon, authenticated'],
  ])('%s: security definer, search_path fijo, grant a %s', (sig, roles) => {
    const name = sig.slice(0, sig.indexOf('('));
    const fn = lastFunction(name);
    expect(fn).toMatch(/security definer/);
    expect(fn).toMatch(/set search_path = public, pg_temp/);
    expect(block).toContain(`revoke execute on function ${sig} from public, anon;`);
    expect(block).toContain(`grant execute on function ${sig} to ${roles};`);
  });
});
