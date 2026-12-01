import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';

// El inglés NO puede entrar al JS del navegador (ver el registro en t.ts):
// solo lo importa lib/i18n/diccionarios-servidor.ts.
function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) return n === 'node_modules' || n.startsWith('.') ? [] : archivos(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
}

describe('registro de diccionarios', () => {
  it('t.ts trae solo el castellano', () => {
    expect(readFileSync('lib/i18n/t.ts', 'utf8')).not.toMatch(/messages\/en/);
  });

  it('ningún archivo de cliente importa el diccionario inglés ni el registro del servidor', () => {
    const culpables = ['app', 'components', 'hooks', 'lib'].flatMap(archivos).filter(f => {
      const s = readFileSync(f, 'utf8');
      return /^['"]use client['"]/m.test(s) && /messages\/en|diccionarios-servidor/.test(s);
    });
    expect(culpables).toEqual([]);
  });

  it('con el inglés registrado (como en el servidor), crearT("en") traduce', async () => {
    const { crearT } = await import('./t');
    expect(crearT('en')('sitio.lead.celular')).toBe('Mobile');
  });
});
