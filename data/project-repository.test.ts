import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'anon';
});
vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock('next/server', () => ({ after: vi.fn((cb: () => unknown) => cb()) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/auth', () => ({ getRequestUser: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/supabase/public', () => ({ createPublicClient: vi.fn() }));
vi.mock('./bim-repository', () => ({ getPublicBimModelsByProject: vi.fn().mockResolvedValue([]) }));
vi.mock('@/lib/chat/public-chat', () => ({ leerChatPublico: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/i18n/server', () => ({ getLocale: vi.fn() }));
vi.mock('@/lib/i18n/contenido/ejecutar', () => ({ traducirProyecto: vi.fn().mockResolvedValue({ estado: 'ok' }) }));

import { after } from 'next/server';
import { createPublicClient } from '@/lib/supabase/public';
import { getLocale } from '@/lib/i18n/server';
import { traducirProyecto } from '@/lib/i18n/contenido/ejecutar';
import { huella } from '@/lib/i18n/contenido/campos';
import { getSiteProject, getPublicProjectBySlug, ProjectLoadError } from './project-repository';

/** Cliente falso: cada tabla devuelve sus filas, sin importar la cadena de filtros. */
function clienteFalso(tablas: Record<string, unknown>, falla?: string, opciones: { trial?: { data: unknown; error: unknown } } = {}) {
  const consultadas: string[] = [];
  const chain = (data: unknown, error: unknown = null): unknown => {
    const p: unknown = new Proxy(() => {}, {
      get(_t, prop) {
        if (prop === 'then') return (res: (r: unknown) => void) => res({ data: error ? null : data, error });
        if (prop === 'maybeSingle' || prop === 'single') return () => Promise.resolve({ data: error ? null : data, error });
        return () => p;
      },
    });
    return p;
  };
  return {
    consultadas,
    from: (t: string) => { consultadas.push(t); return chain(t in tablas ? tablas[t] : [], t === falla ? { message: 'timeout' } : null); },
    rpc: (fn?: string) => Promise.resolve(fn === 'public_project_trial' && opciones.trial !== undefined ? opciones.trial : { data: null, error: null }),
  };
}

const fila = (locales: string[]) => ({
  id: 'p1', slug: `torre-${locales.join('-')}`, name: 'Torre', description: 'Un edificio frente al parque.', location: '',
  masterplan_image: '', project_type: 'edificio', sale_mode: 'venta', published: true, locales,
});

describe('getSiteProject', () => {
  beforeEach(() => {
    vi.mocked(traducirProyecto).mockClear();
    vi.mocked(after).mockClear();
  });

  it('en inglés devuelve el contenido traducido y sin traducciones adentro', async () => {
    const sb = clienteFalso({
      projects: fila(['es', 'en']),
      content_translations: [{ locale: 'en', clave: 'proyecto:description', fuente_hash: huella('Un edificio frente al parque.'), texto: 'A building facing the park.' }],
    });
    vi.mocked(createPublicClient).mockReturnValue(sb as never);
    vi.mocked(getLocale).mockResolvedValue('en');
    const vista = await getSiteProject('torre-es-en');
    expect(vista?.project.description).toBe('A building facing the park.');
    expect(vista?.project.traducciones).toBeUndefined();
    expect(traducirProyecto).not.toHaveBeenCalled();
  });

  it('con pendientes en inglés programa una traducción automática', async () => {
    vi.mocked(createPublicClient).mockReturnValue(clienteFalso({ projects: { ...fila(['es', 'en']), slug: 'pendiente' } }) as never);
    vi.mocked(getLocale).mockResolvedValue('en');
    const vista = await getSiteProject('pendiente');
    expect(vista?.project.description).toBe('Un edificio frente al parque.');
    expect(after).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(traducirProyecto).toHaveBeenCalledWith('p1', { modo: 'auto' }));
  });

  it('en castellano no programa nada y tampoco deja traducciones adentro', async () => {
    vi.mocked(createPublicClient).mockReturnValue(clienteFalso({ projects: { ...fila(['es', 'en']), slug: 'castellano' } }) as never);
    vi.mocked(getLocale).mockResolvedValue('es');
    const vista = await getSiteProject('castellano');
    expect(vista?.project.traducciones).toBeUndefined();
    expect(after).not.toHaveBeenCalled();
  });

  it('con el idioma pedido (la ficha PDF) usa ese y no el de la página', async () => {
    const sb = clienteFalso({
      projects: { ...fila(['es', 'en']), slug: 'pedido-en' },
      content_translations: [{ locale: 'en', clave: 'proyecto:description', fuente_hash: huella('Un edificio frente al parque.'), texto: 'A building facing the park.' }],
    });
    vi.mocked(createPublicClient).mockReturnValue(sb as never);
    vi.mocked(getLocale).mockClear().mockResolvedValue('es');
    const vista = await getSiteProject('pedido-en', 'en');
    expect(vista?.project.description).toBe('A building facing the park.');
    expect(getLocale).not.toHaveBeenCalled();
    expect((await getSiteProject('pedido-en', 'es'))?.project.description).toBe('Un edificio frente al parque.');
  });

  it('la vista trae las traducciones de los planes de pago del idioma pedido (sin otra consulta)', async () => {
    const sb = clienteFalso({
      projects: { ...fila(['es', 'en']), slug: 'con-planes' },
      content_translations: [
        { locale: 'en', clave: 'plan:pa:name', fuente_hash: huella('Plan 36 cuotas'), texto: '36-installment plan' },
        { locale: 'en', clave: 'proyecto:description', fuente_hash: huella('Un edificio frente al parque.'), texto: 'A building facing the park.' },
      ],
    });
    vi.mocked(createPublicClient).mockReturnValue(sb as never);
    vi.mocked(getLocale).mockResolvedValue('es');
    const en = await getSiteProject('con-planes', 'en');
    expect(en?.traduccionesPlanes).toEqual([{ locale: 'en', clave: 'plan:pa:name', fuente_hash: huella('Plan 36 cuotas'), texto: '36-installment plan' }]);
    // Salen de la misma lectura del proyecto, no de una consulta aparte.
    expect(sb.consultadas.filter(t => t === 'content_translations')).toHaveLength(1);
    expect((await getSiteProject('con-planes', 'es'))?.traduccionesPlanes).toEqual([]);
  });

  it('un proyecto sin inglés no consulta content_translations', async () => {
    const sb = clienteFalso({ projects: fila(['es']) });
    vi.mocked(createPublicClient).mockReturnValue(sb as never);
    vi.mocked(getLocale).mockResolvedValue('es');
    await getSiteProject('torre-es');
    expect(sb.consultadas).toContain('amenities');
    expect(sb.consultadas).not.toContain('content_translations');
  });
});

describe('carga de código', () => {
  it('el repositorio no importa de entrada el trabajo de traducción (SDK de Claude, bot): se carga recién al traducir', async () => {
    const { readFileSync } = await import('node:fs');
    const fuente = readFileSync(new URL('./project-repository.ts', import.meta.url), 'utf8');
    expect(fuente).not.toMatch(/^import .*['"]@\/lib\/i18n\/contenido\/ejecutar['"]/m);
    expect(fuente).toMatch(/import\(['"]@\/lib\/i18n\/contenido\/ejecutar['"]\)/);
  });
});

describe('getPublicProjectBySlug: botón de consulta', () => {
  it('sin nada configurado: formulario, sin número', async () => {
    vi.mocked(createPublicClient).mockReturnValue(clienteFalso({ projects: { ...fila(['es']), slug: 'contacto-nada' } }) as never);
    const p = await getPublicProjectBySlug('contacto-nada');
    expect(p?.contacto).toEqual({ modo: 'formulario', whatsapp: null });
  });

  it('WhatsApp con número manual, sin bot: lo resuelve al número manual', async () => {
    vi.mocked(createPublicClient).mockReturnValue(clienteFalso({ projects: {
      ...fila(['es']), slug: 'contacto-manual',
      contacto_modo: 'whatsapp', contacto_whatsapp_origen: 'manual', contacto_whatsapp_manual: '5491122334455',
    } }) as never);
    const p = await getPublicProjectBySlug('contacto-manual');
    expect(p?.contacto).toEqual({ modo: 'whatsapp', whatsapp: '5491122334455' });
    expect(p?.whatsappNumber).toBeUndefined(); // el número del bot no se pisa con el manual
  });
});

describe('getPublicProjectBySlug: isTrial', () => {
  it.each([
    ['empresa en prueba', { data: true, error: null }, true],
    ['empresa aprobada', { data: false, error: null }, false],
    ['la RPC falla', { data: null, error: { message: 'caído' } }, false],
  ])('%s → isTrial %s', async (_n, trial, esperado) => {
    vi.mocked(createPublicClient).mockReturnValue(clienteFalso({ projects: { ...fila(['es']), slug: `trial-${esperado}-${trial.error ? 'err' : 'ok'}` } }, undefined, { trial }) as never);
    const p = await getPublicProjectBySlug(`trial-${esperado}-${trial.error ? 'err' : 'ok'}`);
    expect(p?.isTrial).toBe(esperado);
  });
});

describe('getPublicProjectBySlug: errores de la base', () => {
  it('si falla la consulta del proyecto tira (500), no devuelve "no existe" (404)', async () => {
    vi.mocked(createPublicClient).mockReturnValue(clienteFalso({ projects: { ...fila(['es']), slug: 'cae-proyecto' } }, 'projects') as never);
    await expect(getPublicProjectBySlug('cae-proyecto')).rejects.toBeInstanceOf(ProjectLoadError);
  });

  it('si falla una tabla hija tira, en vez de cachear el proyecto sin esos datos', async () => {
    vi.mocked(createPublicClient).mockReturnValue(clienteFalso({ projects: { ...fila(['es']), slug: 'cae-amenities' } }, 'amenities') as never);
    await expect(getPublicProjectBySlug('cae-amenities')).rejects.toThrow(/amenities/);
  });

  it('sin errores y sin fila: "no existe" (undefined)', async () => {
    vi.mocked(createPublicClient).mockReturnValue(clienteFalso({ projects: null }) as never);
    await expect(getPublicProjectBySlug('no-existe')).resolves.toBeUndefined();
  });
});
