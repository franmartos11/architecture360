import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// A donde vuelve el navegador después de autenticarse con Google — Supabase
// deja el ?code acá para intercambiarlo por la sesión (ver proxy.ts, que
// deja pasar esta ruta sin sesión previa porque es justo la que la crea).
const DEFAULT_NEXT = '/admin/proyectos';

// `next` viene en la URL: solo se acepta una ruta de este mismo sitio. Sin
// esto, `next=@otro.com` armaba `https://sitio@otro.com` y mandaba afuera.
function safeNext(next: string | null, origin: string): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return DEFAULT_NEXT;
  try {
    const url = new URL(next, origin);
    return url.origin === origin ? `${url.pathname}${url.search}${url.hash}` : DEFAULT_NEXT;
  } catch {
    return DEFAULT_NEXT;
  }
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = safeNext(searchParams.get('next'), origin);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  return NextResponse.redirect(`${origin}/admin/login?error=google`);
}
