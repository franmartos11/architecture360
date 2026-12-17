import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@supabase/ssr', () => ({ createServerClient: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitOrRespond: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/project-host', async () => {
  const actual = await vi.importActual<typeof import('@/lib/project-host')>('@/lib/project-host');
  return {
    isPlatformHost: actual.isPlatformHost,
    normalizeHost: actual.normalizeHost,
    resolveHostProject: vi.fn(),
    canonicalDomainForSlug: vi.fn(),
    isActiveCustomDomainOrigin: vi.fn(),
    isCustomDomainWithoutSite: vi.fn(),
  };
});

import { resolveHostProject, canonicalDomainForSlug, isActiveCustomDomainOrigin, isCustomDomainWithoutSite } from '@/lib/project-host';
import { proxy } from './proxy';

const get = (url: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(url, { method: init.method ?? 'GET', headers: init.headers });

beforeEach(() => {
  vi.mocked(resolveHostProject).mockReset().mockResolvedValue(null);
  vi.mocked(canonicalDomainForSlug).mockReset().mockResolvedValue(null);
  vi.mocked(isActiveCustomDomainOrigin).mockReset().mockResolvedValue(false);
  vi.mocked(isCustomDomainWithoutSite).mockReset().mockResolvedValue(false);
});

describe('proxy: dominios por proyecto', () => {
  it('dominio propio: reescribe por dentro a /proyecto/[slug] sin redirigir', async () => {
    vi.mocked(resolveHostProject).mockResolvedValue({ slug: 'torre', kind: 'custom' });
    const res = await proxy(get('https://www.torre.com/unidades', { headers: { host: 'www.torre.com' } }));
    expect(res.headers.get('x-middleware-rewrite')).toContain('/proyecto/torre/unidades');
    expect(res.status).toBe(200);
    expect(canonicalDomainForSlug).not.toHaveBeenCalled(); // nada de bucles
  });

  it('subdominio de un proyecto con dominio propio: 308 al dominio propio, conservando path y query', async () => {
    vi.mocked(resolveHostProject).mockResolvedValue({ slug: 'torre', kind: 'subdomain' });
    vi.mocked(canonicalDomainForSlug).mockResolvedValue('www.torre.com');
    const res = await proxy(get('https://torre.plataforma.com/unidades?piso=3', { headers: { host: 'torre.plataforma.com' } }));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://www.torre.com/unidades?piso=3');
  });

  it('/proyecto/[slug]/... en el dominio de la plataforma: 308 al dominio propio sin el prefijo', async () => {
    vi.mocked(canonicalDomainForSlug).mockResolvedValue('www.torre.com');
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre/masterplan', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://www.torre.com/masterplan');
  });

  it('la landing (/proyecto/[slug]) redirige a la raíz del dominio propio', async () => {
    vi.mocked(canonicalDomainForSlug).mockResolvedValue('www.torre.com');
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre', { headers: { host: 'app.plataforma.com' } }));
    expect(res.headers.get('location')).toBe('https://www.torre.com/');
  });

  it('sin dominio propio activo (o borrador): no redirige', async () => {
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });

  it('un POST no se redirige', async () => {
    vi.mocked(canonicalDomainForSlug).mockResolvedValue('www.torre.com');
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre', { method: 'POST', headers: { host: 'app.plataforma.com' } }));
    expect(res.headers.get('location')).toBeNull();
  });

  it('el resto del sitio de la plataforma no consulta dominios', async () => {
    await proxy(get('https://app.plataforma.com/portfolio/ana', { headers: { host: 'app.plataforma.com' } }));
    expect(canonicalDomainForSlug).not.toHaveBeenCalled();
  });
});

describe('proxy: redirección y dominio sin sitio', () => {
  it('la redirección al dominio propio se cachea una hora, no para siempre', async () => {
    vi.mocked(canonicalDomainForSlug).mockResolvedValue('www.torre.com');
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(308);
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
  });

  it('dominio propio de un proyecto despublicado: "sitio no disponible", no la home de la plataforma', async () => {
    vi.mocked(isCustomDomainWithoutSite).mockResolvedValue(true);
    const res = await proxy(get('https://www.torre.com/', { headers: { host: 'www.torre.com' } }));
    expect(res.headers.get('x-middleware-rewrite')).toContain('/proyecto/_sin-sitio');
  });

  it('un host de la plataforma sin proyecto sigue de largo (la home)', async () => {
    const res = await proxy(get('https://app.plataforma.com/', { headers: { host: 'app.plataforma.com' } }));
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
    expect(res.status).toBe(200);
  });
});

describe('proxy: CORS de /api con dominio propio', () => {
  const api = (origin: string) =>
    proxy(get('https://www.torre.com/api/leads', { method: 'POST', headers: { origin, host: 'www.torre.com' } }));

  it('deja pasar el Origin de un dominio propio activo', async () => {
    vi.mocked(isActiveCustomDomainOrigin).mockResolvedValue(true);
    const res = await api('https://www.torre.com');
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://www.torre.com');
  });

  it('rechaza con 403 un Origin que no es ni propio ni un dominio activo', async () => {
    const res = await api('https://atacante.com');
    expect(res.status).toBe(403);
  });

  it('deja pasar POST /api/settings desde el dominio de la plataforma (con y sin www)', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.atrium360.app');
    vi.stubEnv('NEXT_PUBLIC_ROOT_DOMAIN', '');
    try {
      for (const origin of ['https://www.atrium360.app', 'https://atrium360.app']) {
        const res = await proxy(get(`${origin}/api/settings`, {
          method: 'POST',
          headers: { origin, host: new URL(origin).host },
        }));
        expect(res.status).toBe(200);
        expect(res.headers.get('access-control-allow-origin')).toBe(origin);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('deja pasar same-origin en alias *.vercel.app y rechaza cross-origin desde otro *.vercel.app', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'www.atrium360.app');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_ROOT_DOMAIN', '');
    try {
      const same = await proxy(get('https://architecture360.vercel.app/api/settings', {
        method: 'POST',
        headers: { origin: 'https://architecture360.vercel.app', host: 'architecture360.vercel.app' },
      }));
      expect(same.status).toBe(200);

      const cross = await proxy(get('https://www.atrium360.app/api/settings', {
        method: 'POST',
        headers: { origin: 'https://atacante.vercel.app', host: 'www.atrium360.app' },
      }));
      expect(cross.status).toBe(403);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('rechaza con 403 un dominio propio no activo aunque coincida Origin y Host', async () => {
    const res = await proxy(get('https://desconocido.com/api/leads', {
      method: 'POST',
      headers: { origin: 'https://desconocido.com', host: 'desconocido.com' },
    }));
    expect(res.status).toBe(403);
  });
});

describe('proxy: el panel no se sirve en el dominio de un cliente', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app.plataforma.com');
    vi.stubEnv('NEXT_PUBLIC_ROOT_DOMAIN', '');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('/admin en un dominio propio: 307 al mismo path en la plataforma, sin tocar la base', async () => {
    const res = await proxy(get('https://www.torre.com/admin/leads?tab=chats', { headers: { host: 'www.torre.com' } }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://app.plataforma.com/admin/leads?tab=chats');
    expect(resolveHostProject).not.toHaveBeenCalled();
  });

  it('también el login (si no, la sesión quedaría en cookies del dominio del cliente)', async () => {
    const res = await proxy(get('https://www.torre.com/admin/login', { headers: { host: 'www.torre.com' } }));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://app.plataforma.com/admin/login');
  });

  it('/api/admin en un dominio propio: 404', async () => {
    vi.mocked(isActiveCustomDomainOrigin).mockResolvedValue(true);
    const res = await proxy(get('https://www.torre.com/api/admin/leads', { headers: { host: 'www.torre.com', origin: 'https://www.torre.com' } }));
    expect(res.status).toBe(404);
  });

  it('en la plataforma, /admin sigue su camino normal', async () => {
    const res = await proxy(get('https://app.plataforma.com/admin/login', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).not.toBe(307);
    expect(res.headers.get('location')).toBeNull();
  });

  it('sin NEXT_PUBLIC_SITE_URL, el dominio de producción de Vercel es de la plataforma (con y sin www)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'www.plataforma.app');
    for (const host of ['www.plataforma.app', 'plataforma.app']) {
      const res = await proxy(get(`https://${host}/admin/login`, { headers: { host } }));
      expect(res.status).not.toBe(404);
      expect(res.status).not.toBe(307);
    }
    const cliente = await proxy(get('https://www.torre.com/admin', { headers: { host: 'www.torre.com' } }));
    expect(cliente.status).toBe(307);
    expect(cliente.headers.get('location')).toBe('https://www.plataforma.app/admin');
  });

  it('sin NEXT_PUBLIC_SITE_URL ni dominio de Vercel no hay a dónde mandarlo: 404', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '');
    const res = await proxy(get('https://www.torre.com/admin', { headers: { host: 'www.torre.com' } }));
    expect(res.status).toBe(404);
  });
});

describe('proxy: idioma en la dirección', () => {
  const idioma = (res: Response) => res.headers.get('x-middleware-request-x-atrium-lang');

  it('subdominio con /en: reescribe a la ruta de siempre en inglés, con la query', async () => {
    vi.mocked(resolveHostProject).mockResolvedValue({ slug: 'torre', kind: 'subdomain' });
    const res = await proxy(get('https://torre.plataforma.com/en/unidades?ref=perez', { headers: { host: 'torre.plataforma.com' } }));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://torre.plataforma.com/proyecto/torre/unidades?ref=perez');
    expect(idioma(res)).toBe('en');
  });

  it('subdominio con /en solo: la portada en inglés', async () => {
    vi.mocked(resolveHostProject).mockResolvedValue({ slug: 'torre', kind: 'subdomain' });
    const res = await proxy(get('https://torre.plataforma.com/en', { headers: { host: 'torre.plataforma.com' } }));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://torre.plataforma.com/proyecto/torre');
    expect(idioma(res)).toBe('en');
  });

  it('dominio de la plataforma: /proyecto/torre/en/unidades se reescribe en inglés', async () => {
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre/en/unidades', { headers: { host: 'app.plataforma.com' } }));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://app.plataforma.com/proyecto/torre/unidades');
    expect(idioma(res)).toBe('en');
  });

  it('sin /en todo sigue igual, en castellano (y un header de afuera se pisa)', async () => {
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre/unidades?ref=perez', { headers: { host: 'app.plataforma.com', 'x-atrium-lang': 'en' } }));
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
    expect(res.headers.get('location')).toBeNull();
    expect(idioma(res)).toBe('es');
  });

  it('/es/... redirige a la dirección sin prefijo', async () => {
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre/es/unidades?ref=x', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://app.plataforma.com/proyecto/torre/unidades?ref=x');
    vi.mocked(resolveHostProject).mockResolvedValue({ slug: 'torre', kind: 'subdomain' });
    const r2 = await proxy(get('https://torre.plataforma.com/es', { headers: { host: 'torre.plataforma.com' } }));
    expect(r2.status).toBe(308);
    expect(r2.headers.get('location')).toBe('https://torre.plataforma.com/');
  });

  it('la redirección al dominio propio conserva /en y la query', async () => {
    vi.mocked(canonicalDomainForSlug).mockResolvedValue('www.torre.com');
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre/en/unidades?ref=x', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe('https://www.torre.com/en/unidades?ref=x');
  });

  it('en el dominio propio, /en se reescribe en inglés', async () => {
    vi.mocked(resolveHostProject).mockResolvedValue({ slug: 'torre', kind: 'custom' });
    const res = await proxy(get('https://www.torre.com/en/amenities', { headers: { host: 'www.torre.com' } }));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://www.torre.com/proyecto/torre/amenities');
    expect(idioma(res)).toBe('en');
  });

  it('una unidad con punto en el código ("1.2") no se confunde con un archivo', async () => {
    const res = await proxy(get('https://app.plataforma.com/proyecto/torre/en/edificio/b/unidad/1.2', { headers: { host: 'app.plataforma.com' } }));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://app.plataforma.com/proyecto/torre/edificio/b/unidad/1.2');
    expect(res.headers.get('x-middleware-request-x-atrium-lang')).toBe('en');
  });
});

describe('proxy: corte de acceso por empresa', () => {
  // SUPABASE_CONFIGURED se evalúa al cargar el módulo: hay que setear las env
  // vars y recargar el proxy (con su mock de @supabase/ssr) para entrar a la rama de sesión.
  const cargar = async (rpc: ReturnType<typeof vi.fn>) => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app.plataforma.com');
    vi.resetModules();
    const { createServerClient } = await import('@supabase/ssr');
    vi.mocked(createServerClient).mockReturnValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'u1', email: 'a@b.com' } } }) },
      rpc,
    } as never);
    return (await import('./proxy')).proxy;
  };
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('empresa pending: GET /admin/proyectos redirige 307 a /admin/acceso', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { state: 'pending' }, error: null });
    const proxyConEnv = await cargar(rpc);
    const res = await proxyConEnv(get('https://app.plataforma.com/admin/proyectos', { headers: { host: 'app.plataforma.com' } }));
    expect(rpc).toHaveBeenCalledWith('my_access_state');
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/admin/acceso');
  });

  it('API con empresa pending: 403 en JSON', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { state: 'pending' }, error: null });
    const proxyConEnv = await cargar(rpc);
    const res = await proxyConEnv(get('https://app.plataforma.com/api/admin/upload', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Tu empresa todavía no tiene acceso.' });
  });

  it('función inexistente: deja pasar (orden de deploy)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'no existe' } });
    const proxyConEnv = await cargar(rpc);
    const res = await proxyConEnv(get('https://app.plataforma.com/admin/proyectos', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(200);
    spy.mockRestore();
  });

  it('otro error de la RPC en una página: fail-closed (redirige a /admin/acceso)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } });
    const proxyConEnv = await cargar(rpc);
    const res = await proxyConEnv(get('https://app.plataforma.com/admin/proyectos', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/admin/acceso');
    spy.mockRestore();
  });

  it('otro error de la RPC en la API: 503 (no el 403 de empresa)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } });
    const proxyConEnv = await cargar(rpc);
    const res = await proxyConEnv(get('https://app.plataforma.com/api/admin/upload', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'No pudimos verificar tu acceso. Probá de nuevo en un momento.' });
    spy.mockRestore();
  });

  it('otro error de la RPC en una API siempre abierta (/api/admin/acceso): pasa', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } });
    const proxyConEnv = await cargar(rpc);
    const res = await proxyConEnv(get('https://app.plataforma.com/api/admin/acceso', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(200);
    spy.mockRestore();
  });

  it('/admin/plataforma para una cuenta común: 404', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { state: 'approved' }, error: null });
    const proxyConEnv = await cargar(rpc);
    const res = await proxyConEnv(get('https://app.plataforma.com/admin/plataforma', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(404);
  });
});

describe('proxy: marca de sesión validada (para no volver a llamar a Auth)', () => {
  const MARK = 'x-middleware-request-x-atrium-session';
  const cargar = async (user: { id: string; email: string } | null, renovar = false) => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app.plataforma.com');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'clave');
    vi.resetModules();
    const { createServerClient } = await import('@supabase/ssr');
    vi.mocked(createServerClient).mockImplementation(((_url: string, _key: string, opts: { cookies: { setAll: (c: { name: string; value: string; options: object }[]) => void } }) => ({
      auth: {
        getUser: vi.fn(async () => {
          // Supabase renueva el token durante getUser y escribe las cookies nuevas.
          if (renovar) opts.cookies.setAll([{ name: 'sb-token', value: 'nuevo', options: { path: '/' } }]);
          return { data: { user } };
        }),
      },
      rpc: vi.fn().mockResolvedValue({ data: { state: 'approved' }, error: null }),
    })) as never);
    return (await import('./proxy')).proxy;
  };
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('con sesión: le pasa al servidor la marca firmada con el usuario que validó Auth', async () => {
    const proxyConEnv = await cargar({ id: 'u1', email: 'a@b.com' });
    const res = await proxyConEnv(get('https://app.plataforma.com/admin/proyectos', { headers: { host: 'app.plataforma.com' } }));
    expect(res.status).toBe(200);
    const { readSessionMark } = await import('@/lib/supabase/session-mark');
    expect(await readSessionMark(res.headers.get(MARK), 'clave')).toEqual({ id: 'u1', email: 'a@b.com' });
  });

  it('una marca mandada desde el navegador se pisa con la del usuario validado', async () => {
    const { signSessionMark, readSessionMark } = await import('@/lib/supabase/session-mark');
    const falsa = await signSessionMark({ id: 'admin', email: 'admin@x.com' }, 'clave');
    const proxyConEnv = await cargar({ id: 'u1', email: 'a@b.com' });
    const res = await proxyConEnv(get('https://app.plataforma.com/admin/consultas', { headers: { host: 'app.plataforma.com', 'x-atrium-session': falsa! } }));
    expect(res.status).toBe(200);
    expect(await readSessionMark(res.headers.get(MARK), 'clave')).toEqual({ id: 'u1', email: 'a@b.com' });
  });

  it('sin sesión (login): la marca que venga del navegador se borra', async () => {
    const proxyConEnv = await cargar(null);
    const res = await proxyConEnv(get('https://app.plataforma.com/admin/login', { headers: { host: 'app.plataforma.com', 'x-atrium-session': 'lo-que-sea.firma' } }));
    expect(res.status).toBe(200);
    expect(res.headers.get(MARK)).toBeNull();
    expect(res.headers.get('x-middleware-override-headers') ?? '').not.toContain('x-atrium-session');
  });

  it('las cookies que renovó Supabase siguen yendo en la respuesta', async () => {
    const proxyConEnv = await cargar({ id: 'u1', email: 'a@b.com' }, true);
    const res = await proxyConEnv(get('https://app.plataforma.com/admin/proyectos', { headers: { host: 'app.plataforma.com' } }));
    expect(res.cookies.get('sb-token')?.value).toBe('nuevo');
    expect(res.headers.get('x-middleware-request-cookie')).toContain('sb-token=nuevo');
  });
});

describe('proxy: red social apagada', () => {
  const getUser = vi.fn().mockResolvedValue({ data: { user: { id: 'u1', email: 'a@b.com' } } });
  const cargar = async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app.plataforma.com');
    vi.resetModules();
    const { createServerClient } = await import('@supabase/ssr');
    vi.mocked(createServerClient).mockReset().mockReturnValue({ auth: { getUser }, rpc: vi.fn() } as never);
    const { resolveHostProject: rhp } = await import('@/lib/project-host');
    vi.mocked(rhp).mockResolvedValue(null);
    return { proxy: (await import('./proxy')).proxy, createServerClient };
  };
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const host = { host: 'app.plataforma.com' };

  it.each(['/feed', '/mensajes/abc', '/directorio', '/portfolio/ana/seguidores'])('página %s → reescrita a una ruta privada (404 de Next) sin consultar la sesión', async (path) => {
    const { proxy: p, createServerClient } = await cargar();
    const res = await p(get(`https://app.plataforma.com${path}`, { headers: host }));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://app.plataforma.com/_red-social-apagada');
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it('API social → 404 en JSON', async () => {
    const { proxy: p, createServerClient } = await cargar();
    const res = await p(get('https://app.plataforma.com/api/posts', { method: 'POST', headers: host }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'No encontrado' });
    expect(createServerClient).not.toHaveBeenCalled();
  });

  it.each(['/portfolio/ana', '/api/profiles/search', '/api/comments'])('%s sigue pasando', async (path) => {
    const { proxy: p } = await cargar();
    const res = await p(get(`https://app.plataforma.com${path}`, { headers: host }));
    expect(res.status).toBe(200);
  });
});
