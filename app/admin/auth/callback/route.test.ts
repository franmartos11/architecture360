import { describe, it, expect, vi, beforeEach } from 'vitest';

const exchangeCodeForSession = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession } }),
}));

import { GET } from './route';

const location = async (query: string) => {
  const res = await GET(new Request(`https://app.plataforma.com/admin/auth/callback?${query}`));
  return res.headers.get('location');
};

beforeEach(() => exchangeCodeForSession.mockReset().mockResolvedValue({ error: null }));

describe('GET /admin/auth/callback', () => {
  it('sin next va a /admin/proyectos', async () => {
    expect(await location('code=c')).toBe('https://app.plataforma.com/admin/proyectos');
  });

  it('respeta un next interno, con su query', async () => {
    expect(await location(`code=c&next=${encodeURIComponent('/admin/leads?tab=chats')}`)).toBe('https://app.plataforma.com/admin/leads?tab=chats');
  });

  it.each(['@evil.com', '//evil.com', '/\\evil.com', 'https://evil.com', 'evil.com'])('next=%s no sale del sitio', async (next) => {
    const loc = await location(`code=c&next=${encodeURIComponent(next)}`);
    expect(new URL(loc!).host).toBe('app.plataforma.com');
    expect(loc).toBe('https://app.plataforma.com/admin/proyectos');
  });

  it('si el código falla vuelve al login', async () => {
    exchangeCodeForSession.mockResolvedValue({ error: new Error('x') });
    expect(await location('code=c&next=/admin/tablero')).toBe('https://app.plataforma.com/admin/login?error=google');
  });
});
