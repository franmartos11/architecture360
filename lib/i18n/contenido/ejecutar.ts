import 'server-only';
// Arma las dependencias reales de una corrida de traducción (service-role,
// Claude, wa_uso_ia, caché del sitio) y la corre. Nunca rechaza: se llama
// desde after() en las páginas y desde el panel.
// Spec: docs/superpowers/specs/2026-11-25-multi-idioma-design.md (etapa 2)
import { createAdminClient } from '@/lib/supabase/admin';
import { loadProjectForTranslation } from '@/data/project-repository';
import { readFinancingPlans } from '@/lib/financing-server';
import { crearClienteClaude } from '@/lib/whatsapp-bot/ia/cliente';
import { registrarUsoIa } from '@/lib/whatsapp-bot/repo';
import { revalidateProjectById } from '@/lib/revalidate-project';
import { traducirTextos } from './traductor';
import { correrTraduccion, type ResumenTraduccion } from './trabajo';
import { borrarClaves, guardarFilas, leerFilas, soltarCandado, tomarCandado } from './repo';

const log = (m: string) => console.error(m);

export async function traducirProyecto(
  projectId: string,
  opciones: { modo: 'auto' | 'panel'; reTraducir?: string[] },
): Promise<ResumenTraduccion> {
  try {
    const sb = createAdminClient();
    const cliente = crearClienteClaude(process.env);
    const resumen = await correrTraduccion({
      tomarCandado: (id, modo) => tomarCandado(sb, id, modo),
      soltarCandado: (id, r) => soltarCandado(sb, id, r),
      cargarProyecto: (id) => loadProjectForTranslation(sb, id),
      cargarPlanes: (id) => readFinancingPlans(sb, id),
      leerFilas: (id, locale) => leerFilas(sb, id, locale),
      guardarFilas: (id, locale, filas) => guardarFilas(sb, id, locale, filas),
      borrarClaves: (id, locale, claves) => borrarClaves(sb, id, locale, claves),
      traducir: (textos, locale, alTanda) => traducirTextos(cliente, textos, locale, alTanda),
      registrarUso: (id, uso) => registrarUsoIa(sb, { projectId: id, botId: null, conversacionId: null, origen: 'traduccion', uso }, log),
      revalidar: (id) => revalidateProjectById(id),
    }, projectId, { ...opciones, locale: 'en' });
    if (resumen.estado === 'ok' && (resumen.traducidos || resumen.fallidos)) {
      console.log(`[traduccion] ${projectId}: ${resumen.traducidos} traducidos, ${resumen.fallidos} sin traducir`);
    }
    return resumen;
  } catch (e) {
    console.error(`[traduccion] ${projectId}: la corrida falló:`, e instanceof Error ? e.message : e);
    return { estado: 'error', traducidos: 0, fallidos: 0, pendientes: 0 };
  }
}
