import { describe, it, expect, afterEach, vi } from 'vitest';

// ROOT_DOMAIN se lee una sola vez al importar el módulo (igual que en
// project-subdomain.ts/project-url.ts) — se reimporta fresco por escenario.
async function load(env: {
  rootDomain?: string;
  vercelUrl?: string;
  vercelBranchUrl?: string;
  vercelProdUrl?: string;
  siteUrl?: string;
  nodeEnv?: string;
}) {
  vi.resetModules();
  vi.unstubAllEnvs();
  if (env.rootDomain !== undefined) vi.stubEnv('NEXT_PUBLIC_ROOT_DOMAIN', env.rootDomain);
  if (env.vercelUrl !== undefined) vi.stubEnv('VERCEL_URL', env.vercelUrl);
  if (env.vercelBranchUrl !== undefined) vi.stubEnv('VERCEL_BRANCH_URL', env.vercelBranchUrl);
  if (env.vercelProdUrl !== undefined) vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', env.vercelProdUrl);
  if (env.siteUrl !== undefined) vi.stubEnv('NEXT_PUBLIC_SITE_URL', env.siteUrl);
  if (env.nodeEnv !== undefined) vi.stubEnv('NODE_ENV', env.nodeEnv);
  return import('./cors');
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isAllowedOrigin', () => {
  it('sin Origin (curl, server-to-server) siempre se deja pasar', async () => {
    const { isAllowedOrigin } = await load({});
    expect(isAllowedOrigin(null)).toBe(true);
  });

  it('localhost y subdominios locales están permitidos fuera de producción', async () => {
    const { isAllowedOrigin } = await load({ nodeEnv: 'development' });
    expect(isAllowedOrigin('http://localhost:3000')).toBe(true);
    expect(isAllowedOrigin('http://127.0.0.1:3000')).toBe(true);
    expect(isAllowedOrigin('http://torre.localhost:3000')).toBe(true);
    expect(isAllowedOrigin('http://localhost.evil.com:3000')).toBe(false);
  });

  it('localhost NO está permitido en producción', async () => {
    const { isAllowedOrigin } = await load({ nodeEnv: 'production', siteUrl: 'http://localhost:3000' });
    expect(isAllowedOrigin('http://localhost:3000')).toBe(false);
  });

  it('el propio deploy y branch preview de Vercel están permitidos', async () => {
    const { isAllowedOrigin } = await load({
      vercelUrl: 'my-app-abc123.vercel.app',
      vercelBranchUrl: 'my-app-git-main.vercel.app',
      nodeEnv: 'production',
    });
    expect(isAllowedOrigin('https://my-app-abc123.vercel.app')).toBe(true);
    expect(isAllowedOrigin('https://my-app-git-main.vercel.app')).toBe(true);
  });

  it('VERCEL_PROJECT_PRODUCTION_URL permite tanto apex como www', async () => {
    const { isAllowedOrigin } = await load({
      vercelProdUrl: 'atrium360.app',
      nodeEnv: 'production',
    });
    expect(isAllowedOrigin('https://atrium360.app')).toBe(true);
    expect(isAllowedOrigin('https://www.atrium360.app')).toBe(true);
    expect(isAllowedOrigin('https://otro.atrium360.app')).toBe(false);
  });

  it('NEXT_PUBLIC_SITE_URL permite la URL configurada con y sin www (sin NEXT_PUBLIC_ROOT_DOMAIN)', async () => {
    const { isAllowedOrigin } = await load({
      siteUrl: 'https://www.atrium360.app',
      nodeEnv: 'production',
    });
    expect(isAllowedOrigin('https://www.atrium360.app')).toBe(true);
    expect(isAllowedOrigin('https://atrium360.app')).toBe(true);
    expect(isAllowedOrigin('http://www.atrium360.app')).toBe(false);
    expect(isAllowedOrigin('https://evil-atrium360.app')).toBe(false);
    expect(isAllowedOrigin('https://sub.atrium360.app')).toBe(false);
  });

  it('el dominio propio y sus subdominios están permitidos (solo https)', async () => {
    const { isAllowedOrigin } = await load({ rootDomain: 'midominio.com', nodeEnv: 'production' });
    expect(isAllowedOrigin('https://midominio.com')).toBe(true);
    expect(isAllowedOrigin('https://www.midominio.com')).toBe(true);
    expect(isAllowedOrigin('https://torre-del-mar.midominio.com')).toBe(true);
    expect(isAllowedOrigin('http://midominio.com')).toBe(false);
  });

  it('un origin de otro sitio no está permitido', async () => {
    const { isAllowedOrigin } = await load({ rootDomain: 'midominio.com', nodeEnv: 'production' });
    expect(isAllowedOrigin('https://sitio-malicioso.com')).toBe(false);
  });

  it('un Origin mal formado no rompe, solo se rechaza', async () => {
    const { isAllowedOrigin } = await load({ rootDomain: 'midominio.com', nodeEnv: 'production' });
    expect(isAllowedOrigin('no-es-una-url')).toBe(false);
  });
});

describe('corsHeaders', () => {
  it('sin Origin, sin headers', async () => {
    const { corsHeaders } = await load({});
    expect(corsHeaders(null)).toEqual({});
  });

  it('con Origin, refleja el origin y permite credenciales', async () => {
    const { corsHeaders } = await load({});
    const headers = corsHeaders('https://midominio.com');
    expect(headers['Access-Control-Allow-Origin']).toBe('https://midominio.com');
    expect(headers['Access-Control-Allow-Credentials']).toBe('true');
    expect(headers.Vary).toBe('Origin');
  });
});

describe('isSameRequestOrigin', () => {
  it('acepta cuando scheme y host coinciden (incluso con puertos por defecto o proxies)', async () => {
    const { isSameRequestOrigin } = await load({});
    expect(isSameRequestOrigin('https://www.atrium360.app', 'www.atrium360.app', 'https')).toBe(true);
    expect(isSameRequestOrigin('https://www.atrium360.app', 'www.atrium360.app:443', 'https, http')).toBe(true);
    expect(isSameRequestOrigin('http://localhost:3000', 'localhost:3000', 'http:')).toBe(true);
  });

  it('rechaza cuando difiere el host o el protocolo', async () => {
    const { isSameRequestOrigin } = await load({});
    expect(isSameRequestOrigin('https://evil.vercel.app', 'www.atrium360.app', 'https')).toBe(false);
    expect(isSameRequestOrigin('http://www.atrium360.app', 'www.atrium360.app', 'https')).toBe(false);
    expect(isSameRequestOrigin('https://www.atrium360.app', 'www.atrium360.app:8443', 'https')).toBe(false);
    expect(isSameRequestOrigin(null, 'www.atrium360.app', 'https')).toBe(false);
  });
});
