import { describe, it, expect, vi } from 'vitest';
import { correrTraduccion, type DepsTrabajo } from './trabajo';
import { huella } from './campos';
import type { FilaTraduccion } from './repo';
import { USO_VACIO } from '@/lib/whatsapp-bot/ia/uso';
import { proyectoDePrueba } from '@/lib/test-helpers/proyecto-traducible';
import type { Project } from '@/types';

vi.mock('server-only', () => ({}));

/** Proyecto chico: tres campos (descripción, bajada, nombre de una amenity). */
const chico = (over: Partial<Project> = {}) => proyectoDePrueba({
  description: 'Uno', tagline: 'Dos', beforeAfter: [], themeConfig: undefined, commonAreasTour: undefined,
  constructionProgress: undefined, buildings: [], units: [], aerialSlides: [], amenities: [{ id: 'a', name: 'Tres', images: [] }],
  pointsOfInterest: [], bimModels: [], collaborators: [], ...over,
});

const fila = (clave: string, fuente: string, texto: string, extra: Partial<FilaTraduccion> = {}): FilaTraduccion =>
  ({ clave, fuente, fuente_hash: huella(fuente), texto, editada: false, revisar: false, ...extra });

function deps(over: Partial<DepsTrabajo> = {}): DepsTrabajo & Record<string, ReturnType<typeof vi.fn>> {
  return {
    tomarCandado: vi.fn().mockResolvedValue(true),
    soltarCandado: vi.fn().mockResolvedValue(undefined),
    cargarProyecto: vi.fn().mockResolvedValue(chico()),
    cargarPlanes: vi.fn().mockResolvedValue([]),
    leerFilas: vi.fn().mockResolvedValue([]),
    guardarFilas: vi.fn().mockResolvedValue(undefined),
    borrarClaves: vi.fn().mockResolvedValue(undefined),
    traducir: vi.fn(async (textos: string[], _locale: string, alTanda?: (r: unknown) => Promise<void>) => {
      const r = { traducciones: new Map(textos.map(t => [t, `EN ${t}`])), uso: { ...USO_VACIO, llamadas: 1, inputTokens: 10 }, fallidos: 0 };
      await alTanda?.(r);
      return r;
    }),
    registrarUso: vi.fn().mockResolvedValue(undefined),
    revalidar: vi.fn().mockResolvedValue(undefined),
    ...over,
  } as never;
}

const correr = (d: DepsTrabajo, opciones: Partial<Parameters<typeof correrTraduccion>[2]> = {}) =>
  correrTraduccion(d, 'p1', { modo: 'auto', locale: 'en', ...opciones });

const guardadas = (d: DepsTrabajo) => (vi.mocked(d.guardarFilas).mock.calls[0]?.[2] ?? []) as FilaTraduccion[];

describe('correrTraduccion', () => {
  it('con el candado tomado no hace nada', async () => {
    const d = deps({ tomarCandado: vi.fn().mockResolvedValue(false) });
    expect(await correr(d)).toEqual({ estado: 'ocupado', traducidos: 0, fallidos: 0, pendientes: 0 });
    expect(d.traducir).not.toHaveBeenCalled();
    expect(d.soltarCandado).not.toHaveBeenCalled();
    expect(d.tomarCandado).toHaveBeenCalledWith('p1', 'auto');
  });

  it('sin proyecto suelta el candado y avisa', async () => {
    const d = deps({ cargarProyecto: vi.fn().mockResolvedValue(undefined) });
    expect((await correr(d)).estado).toBe('sin-proyecto');
    expect(d.soltarCandado).toHaveBeenCalledWith('p1', { fallo: null });
  });

  it('traduce solo lo que falta o cambió', async () => {
    const d = deps({ leerFilas: vi.fn().mockResolvedValue([fila('proyecto:description', 'Uno', 'One'), fila('proyecto:tagline', 'Viejo', 'Old')]) });
    const r = await correr(d);
    expect(d.traducir).toHaveBeenCalledWith(['Dos', 'Tres'], 'en', expect.any(Function));
    expect(r).toEqual({ estado: 'ok', traducidos: 2, fallidos: 0, pendientes: 0 });
    expect(guardadas(d)).toEqual([
      { clave: 'proyecto:tagline', fuente: 'Dos', fuente_hash: huella('Dos'), texto: 'EN Dos', editada: false, revisar: false },
      { clave: 'amenity:a:name', fuente: 'Tres', fuente_hash: huella('Tres'), texto: 'EN Tres', editada: false, revisar: false },
    ]);
  });

  it('incluye los planes de pago', async () => {
    const d = deps({ cargarProyecto: vi.fn().mockResolvedValue(chico({ description: '', tagline: '', amenities: [] })), cargarPlanes: vi.fn().mockResolvedValue([{ id: 'x', name: 'Contado' }]) });
    await correr(d);
    expect(guardadas(d).map(f => f.clave)).toEqual(['plan:x:name']);
  });

  it('una traducción corregida no se pisa mientras el castellano no cambie', async () => {
    const d = deps({ leerFilas: vi.fn().mockResolvedValue([
      fila('proyecto:description', 'Uno', 'My one', { editada: true }),
      fila('proyecto:tagline', 'Dos', 'Two'), fila('amenity:a:name', 'Tres', 'Three'),
    ]) });
    const r = await correr(d);
    expect(d.traducir).not.toHaveBeenCalled();
    expect(r).toEqual({ estado: 'ok', traducidos: 0, fallidos: 0, pendientes: 0 });
  });

  it('si el castellano cambió, re-traduce la corregida y la marca para revisar', async () => {
    const d = deps({ leerFilas: vi.fn().mockResolvedValue([
      fila('proyecto:description', 'Uno viejo', 'My one', { editada: true }),
      fila('proyecto:tagline', 'Dos', 'Two'), fila('amenity:a:name', 'Tres', 'Three'),
    ]) });
    await correr(d);
    expect(guardadas(d)).toEqual([
      expect.objectContaining({ clave: 'proyecto:description', texto: 'EN Uno', editada: false, revisar: true }),
    ]);
  });

  it('"Volver a traducir" fuerza la clave aunque esté vigente', async () => {
    const d = deps({ leerFilas: vi.fn().mockResolvedValue([
      fila('proyecto:description', 'Uno', 'One', { editada: true }), fila('proyecto:tagline', 'Dos', 'Two'), fila('amenity:a:name', 'Tres', 'Three'),
    ]) });
    await correr(d, { modo: 'panel', reTraducir: ['proyecto:description'] });
    expect(d.traducir).toHaveBeenCalledWith(['Uno'], 'en', expect.any(Function));
    expect(guardadas(d)).toEqual([expect.objectContaining({ clave: 'proyecto:description', texto: 'EN Uno', editada: false, revisar: false })]);
  });

  it('borra las filas de campos que ya no existen, salvo las corregidas a mano', async () => {
    const d = deps({ leerFilas: vi.fn().mockResolvedValue([
      fila('amenity:borrada:name', 'Sauna', 'Sauna'),
      fila('amenity:otra:name', 'Spa', 'My spa', { editada: true }),
    ]) });
    await correr(d);
    expect(d.borrarClaves).toHaveBeenCalledWith('p1', 'en', ['amenity:borrada:name']);
  });

  it('registra el uso, tira la caché y suelta el candado', async () => {
    const d = deps();
    await correr(d);
    expect(d.registrarUso).toHaveBeenCalledWith('p1', expect.objectContaining({ llamadas: 1, inputTokens: 10 }));
    expect(d.revalidar).toHaveBeenCalledTimes(1);
    expect(d.soltarCandado).toHaveBeenCalledWith('p1', { fallo: null });
  });

  it('si la IA deja textos sin traducir, suelta con falla y guarda lo que tradujo', async () => {
    const d = deps({ traducir: vi.fn(async (_t: string[], _l: string, alTanda?: (r: unknown) => Promise<void>) => {
      const r = { traducciones: new Map([['Uno', 'One']]), uso: { ...USO_VACIO, llamadas: 1 }, fallidos: 2 };
      await alTanda?.(r);
      return r;
    }) as never });
    const r = await correr(d);
    expect(r).toEqual({ estado: 'ok', traducidos: 1, fallidos: 2, pendientes: 2 });
    expect(guardadas(d).map(f => f.clave)).toEqual(['proyecto:description']);
    expect(d.soltarCandado).toHaveBeenCalledWith('p1', { fallo: '2 textos sin traducir' });
  });

  it('suelta el candado aunque algo tire', async () => {
    const d = deps({ guardarFilas: vi.fn().mockRejectedValue(new Error('db caída')) });
    await expect(correr(d)).rejects.toThrow('db caída');
    expect(d.soltarCandado).toHaveBeenCalledWith('p1', { fallo: 'db caída' });
  });

  it('guarda y registra cada tanda apenas termina, aunque después la corrida se corte', async () => {
    const uso = { ...USO_VACIO, llamadas: 1, inputTokens: 7 };
    const d = deps({ traducir: vi.fn(async (_t: string[], _l: string, alTanda?: (r: unknown) => Promise<void>) => {
      await alTanda?.({ traducciones: new Map([['Uno', 'One']]), uso, fallidos: 0 });
      throw new Error('se cortó');
    }) as never });
    await expect(correr(d)).rejects.toThrow('se cortó');
    expect(guardadas(d).map(f => f.clave)).toEqual(['proyecto:description']);
    expect(d.registrarUso).toHaveBeenCalledWith('p1', uso);
  });

  it('dos campos con la misma clave se traducen y guardan una sola vez', async () => {
    const unidad = proyectoDePrueba().units[0];
    const repetida = { ...unidad, rooms: [{ id: 'r1', name: 'Baño' }, { id: 'r1', name: 'Baño' }], levels: [], tourData: undefined, otherRoomsDescription: undefined };
    const d = deps({ cargarProyecto: vi.fn().mockResolvedValue(chico({ description: '', tagline: '', amenities: [], units: [repetida] })) });
    await correr(d);
    expect(guardadas(d).map(f => f.clave)).toEqual(['unidad:uuid-1:ambiente:r1:name']);
  });

  it('sin nada pendiente no llama a la IA ni tira la caché', async () => {
    const d = deps({ leerFilas: vi.fn().mockResolvedValue([fila('proyecto:description', 'Uno', 'One'), fila('proyecto:tagline', 'Dos', 'Two'), fila('amenity:a:name', 'Tres', 'Three')]) });
    await correr(d);
    expect(d.traducir).not.toHaveBeenCalled();
    expect(d.guardarFilas).not.toHaveBeenCalled();
    expect(d.revalidar).not.toHaveBeenCalled();
    expect(d.registrarUso).not.toHaveBeenCalled();
  });
});
