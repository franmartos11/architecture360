import 'server-only';
import { loadPlatformConflictos, loadPlatformEmpresas, loadPlatformPersonas, loadPlatformSoporte } from '@/lib/platform-data';
import type { User } from '@supabase/supabase-js';
import type { PlatformInitial } from './use-platform-data';

/**
 * Las cargas que la pantalla necesita para pintar (Resumen: sin soporte; Empresas: con soporte), en paralelo.
 * El uso de IA no va: es opcional y lento, el hook lo pide solo después de pintar (`ia` queda undefined).
 */
export async function loadPlatformInitial(user: Pick<User, 'id' | 'email'>, withSupport: boolean): Promise<PlatformInitial> {
  try {
    const [empresas, personas, conflictos, soporte] = await Promise.all([
      loadPlatformEmpresas(),
      loadPlatformPersonas(),
      loadPlatformConflictos(),
      // Opcional: si falla, la pantalla anda igual (el cliente también lo tomaba como null).
      withSupport ? loadPlatformSoporte(user).catch(() => null) : Promise.resolve(undefined),
    ]);
    return {
      // Las filas son el mismo JSON que sirve la API; los tipos del cliente lo describen.
      empresas: empresas as unknown as PlatformInitial['empresas'],
      personas: personas.people as PlatformInitial['personas'],
      conflictos: conflictos.conflicts as PlatformInitial['conflictos'],
      ...(soporte !== undefined ? { soporte: soporte as PlatformInitial['soporte'] } : {}),
    };
  } catch (e) {
    console.error('[plataforma]', e);
    return { error: 'No se pudo cargar el panel. Probá de nuevo en un rato.' };
  }
}
