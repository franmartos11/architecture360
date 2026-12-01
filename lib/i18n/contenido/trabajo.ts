// Una corrida de traducción de un proyecto: toma el candado, ve qué falta o
// cambió, lo traduce, guarda, limpia y tira la caché del sitio.
// Orquestación pura: todo lo de afuera llega por `deps` (ver ejecutar.ts).
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)
import type { Project } from '@/types';
import type { FinancingPlan } from '@/lib/financing';
import type { UsoTurno } from '@/lib/whatsapp-bot/ia/uso';
import { extraerPlanes, extraerTraducibles, huella, type Campo } from './campos';
import type { FilaTraduccion } from './repo';
import type { AlTerminarTanda } from './traductor';

type LocaleTraducido = 'en';

export type ResumenTraduccion = {
  /** 'error': la corrida se cortó (ver el log); lo ya guardado queda. */
  estado: 'ok' | 'ocupado' | 'sin-proyecto' | 'error';
  /** Campos traducidos y guardados en esta corrida. */
  traducidos: number;
  /** Campos que la IA no devolvió (quedan pendientes). */
  fallidos: number;
  /** Campos que siguen en castellano al terminar. */
  pendientes: number;
};

export type DepsTrabajo = {
  tomarCandado: (projectId: string, modo: 'auto' | 'panel') => Promise<boolean>;
  soltarCandado: (projectId: string, r: { fallo: string | null }) => Promise<void>;
  cargarProyecto: (projectId: string) => Promise<Project | undefined>;
  cargarPlanes: (projectId: string) => Promise<FinancingPlan[]>;
  leerFilas: (projectId: string, locale: LocaleTraducido) => Promise<FilaTraduccion[]>;
  guardarFilas: (projectId: string, locale: LocaleTraducido, filas: FilaTraduccion[]) => Promise<void>;
  borrarClaves: (projectId: string, locale: LocaleTraducido, claves: string[]) => Promise<void>;
  /** `alTanda` se llama al terminar cada tanda (ver traductor.ts). */
  traducir: (textos: string[], locale: LocaleTraducido, alTanda: AlTerminarTanda) => Promise<{ traducciones: Map<string, string>; uso: UsoTurno; fallidos: number }>;
  registrarUso: (projectId: string, uso: UsoTurno) => Promise<void>;
  revalidar: (projectId: string) => Promise<void>;
};

const VACIO = { traducidos: 0, fallidos: 0, pendientes: 0 };

export async function correrTraduccion(
  deps: DepsTrabajo,
  projectId: string,
  opciones: { modo: 'auto' | 'panel'; locale: LocaleTraducido; reTraducir?: string[] },
): Promise<ResumenTraduccion> {
  const { locale } = opciones;
  if (!(await deps.tomarCandado(projectId, opciones.modo))) return { estado: 'ocupado', ...VACIO };

  let fallo: string | null = null;
  let cambios = 0;
  try {
    const project = await deps.cargarProyecto(projectId);
    if (!project) return { estado: 'sin-proyecto', ...VACIO };
    const campos = [...extraerTraducibles(project), ...extraerPlanes(await deps.cargarPlanes(projectId))];
    const filas = new Map((await deps.leerFilas(projectId, locale)).map(f => [f.clave, f]));
    const forzadas = new Set(opciones.reTraducir ?? []);

    // Una clave repetida (dos ambientes con el mismo id en un jsonb viejo) se
    // trata una vez: dos filas iguales en el mismo upsert lo rechazarían entero.
    const vistas = new Set<string>();
    const pendientes = campos.filter(c => {
      if (vistas.has(c.clave)) return false;
      vistas.add(c.clave);
      const f = filas.get(c.clave);
      return !f || f.fuente_hash !== huella(c.texto) || forzadas.has(c.clave);
    });

    let sinTraducir = 0;
    if (pendientes.length) {
      const porTexto = new Map<string, Campo[]>();
      for (const c of pendientes) porTexto.set(c.texto, [...(porTexto.get(c.texto) ?? []), c]);
      const hechas = new Set<string>();
      // Cada tanda se guarda (y su uso se registra) apenas termina: si la
      // corrida se corta después, lo pagado no se pierde.
      await deps.traducir([...porTexto.keys()], locale, async (parcial) => {
        await deps.registrarUso(projectId, parcial.uso);
        const nuevas: FilaTraduccion[] = [];
        for (const [fuente, texto] of parcial.traducciones) {
          for (const c of porTexto.get(fuente) ?? []) {
            if (hechas.has(c.clave)) continue;
            hechas.add(c.clave);
            const vieja = filas.get(c.clave);
            const fuente_hash = huella(c.texto);
            nuevas.push({
              clave: c.clave, fuente: c.texto, fuente_hash, texto, editada: false,
              // Una corrección a mano que hubo que volver a traducir porque cambió el castellano.
              revisar: vieja?.editada === true && vieja.fuente_hash !== fuente_hash,
            });
          }
        }
        if (nuevas.length) {
          await deps.guardarFilas(projectId, locale, nuevas);
          cambios += nuevas.length;
        }
      });
      sinTraducir = pendientes.length - hechas.size;
    }
    const traducidos = cambios;

    // Filas de campos que ya no existen. Las corregidas a mano se conservan:
    // si el proyecto se leyó incompleto (una consulta que falló), no se pierde
    // trabajo de la desarrolladora; una sobrante no se muestra en ningún lado.
    const huerfanas = [...filas.values()].filter(f => !vistas.has(f.clave) && !f.editada).map(f => f.clave);
    if (huerfanas.length) {
      await deps.borrarClaves(projectId, locale, huerfanas);
      cambios += huerfanas.length;
    }

    if (sinTraducir) fallo = `${sinTraducir} textos sin traducir`;
    return { estado: 'ok', traducidos, fallidos: sinTraducir, pendientes: sinTraducir };
  } catch (e) {
    fallo = e instanceof Error ? e.message : String(e);
    throw e;
  } finally {
    // También si la corrida se cortó: lo que se alcanzó a guardar se ve ya.
    if (cambios) await deps.revalidar(projectId);
    await deps.soltarCandado(projectId, { fallo });
  }
}
