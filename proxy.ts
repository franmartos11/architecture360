import { type NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { accessGateDecision, isMissingFunctionError, type AccessState } from '@/lib/access-gate';
import { isAllowedOrigin, isSameRequestOrigin, corsHeaders } from '@/lib/cors';
import { rateLimitOrRespond } from '@/lib/rate-limit';
import { separarIdioma } from '@/lib/i18n/path';
import { LOCALE_HEADER, type Locale } from '@/lib/i18n/locales';
import { FEATURES } from '@/lib/features';
import { SESSION_MARK_HEADER, signSessionMark } from '@/lib/supabase/session-mark';
import { isSocialRoute } from '@/lib/social-routes';
import { configuredSiteUrl } from '@/lib/site-url';
import { resolveHostProject, canonicalDomainForSlug, isActiveCustomDomainOrigin, isCustomDomainWithoutSite, isPlatformHost, normalizeHost } from '@/lib/project-host';

// Nota: mientras no exista un proyecto Supabase configurado (ver
// .env.local.example), este proxy no hace nada — así el sitio
// sigue funcionando con data/mockData.ts y el login viejo del admin
// tal como está hoy. En cuanto se completen las env vars, empieza a
// proteger /admin con sesión real de Supabase Auth.
const SUPABASE_CONFIGURED =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// Dominio propio para subdominios por proyecto (mi-proyecto.tudominio.com),
// al estilo de cómo Vercel le da su propia URL a cada deploy — no se puede
// lograr eso mismo debajo de *.vercel.app porque ese dominio es de Vercel,
// no nuestro. Mientras esta env var no esté seteada, toda esta sección es
// un no-op y el sitio sigue andando por /proyecto/[slug] como hasta ahora.
//
// Para activarlo el día que haya dominio propio:
//   1. Comprar el dominio (ej: architecture360.com).
//   2. DNS: registro CNAME/A wildcard *.architecture360.com → Vercel.
//   3. Vercel → Project Settings → Domains → agregar *.architecture360.com.
//   4. Setear NEXT_PUBLIC_ROOT_DOMAIN=architecture360.com (sin protocolo,
//      sin www) en las env vars del proyecto.
// La resolución de "¿qué proyecto es este subdominio?" vive en
// lib/project-subdomain.ts — compartida con lib/project-url.ts (que arma
// los links salientes) para que las dos partes nunca queden desincronizadas.

// Un pedido a un archivo con extensión (imagen, ícono, etc.) nunca es una
// ruta de página — no tiene sentido evaluarlo como subdominio de proyecto.
// Solo extensiones de archivo reales: un código de unidad con punto ("1.2")
// es una página, no un asset.
const ASSET_EXT = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp|css|js|mjs|map|json|txt|xml|pdf|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|glb|gltf|bin|wasm|hdr|ktx2|webmanifest)$/i;

function isStaticAssetPath(pathname: string) {
  return pathname.startsWith('/_next') || ASSET_EXT.test(pathname);
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isApiRoute = pathname.startsWith('/api');
  const origin = request.headers.get('origin');

  // Un solo lugar para todo /api/**: si el origin no es el propio (ver
  // lib/cors.ts), se corta acá, antes de gastar una consulta a Supabase o
  // de que el handler llegue a correr — así no hace falta repetir este
  // chequeo en cada una de las ~53 rutas.
  if (isApiRoute) {
    const apiHost = request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.host;
    const apiProto = request.headers.get('x-forwarded-proto') || request.nextUrl.protocol;
    const sameOriginPlatform =
      isSameRequestOrigin(origin, apiHost, apiProto) &&
      isPlatformHost(normalizeHost(apiHost.split(',')[0]));

    // Un dominio propio activo (project_domains) también es "el propio frontend":
    // el sitio de un cliente en torre.com hace fetch a /api/leads con ese Origin.
    if (!isAllowedOrigin(origin) && !sameOriginPlatform && !(await isActiveCustomDomainOrigin(origin))) {
      return NextResponse.json({ error: 'Origen no permitido' }, { status: 403 });
    }
    if (request.method === 'OPTIONS') {
      return new NextResponse(null, { status: 204, headers: corsHeaders(origin) });
    }
  }

  // Suma los headers CORS a la respuesta que ya se iba a devolver — se usa
  // en cada punto de salida de acá para abajo en vez de repetir el chequeo
  // "isApiRoute ? ... : ...", así ninguna rama se olvida de aplicarlos.
  const withCors = (response: NextResponse) => {
    if (isApiRoute) {
      for (const [key, value] of Object.entries(corsHeaders(origin))) response.headers.set(key, value);
    }
    return response;
  };

  // Red social apagada (lib/features.ts): sus páginas y APIs no se sirven,
  // aunque el código siga ahí. Se corta antes de consultar dominios o sesión.
  // Las páginas se reescriben a una ruta privada (carpeta con "_", que Next
  // no sirve): responde 404 con la página de "no encontrado" del sitio, en
  // vez de una página en blanco.
  if (!FEATURES.social && isSocialRoute(pathname)) {
    if (isApiRoute) return withCors(NextResponse.json({ error: 'No encontrado' }, { status: 404 }));
    return NextResponse.rewrite(new URL('/_red-social-apagada', request.url));
  }

  const isAdminScope = pathname.startsWith('/admin') || pathname.startsWith('/api/admin');

  if (!isAdminScope) {
    // Fuera del admin (sitio público, marketing, assets): si el visitante
    // entró por un subdominio de proyecto, reescribimos por dentro a
    // /proyecto/[slug] sin que la URL que ve cambie. El admin queda
    // siempre en el dominio raíz a propósito — no es por proyecto.
    //
    // Las rutas /api/** quedan afuera de esta reescritura a propósito: el
    // sitio público llama a /api/leads, /api/comments, etc. con fetch()
    // relativo al host donde está parado — si viene de un subdominio de
    // proyecto, reescribir esas rutas también las mandaría a un path que
    // no existe (/proyecto/slug/api/leads). Los handlers de esas rutas ya
    // reciben el slug/id del proyecto por body o query, no necesitan el
    // Host para saber de qué proyecto se trata.
    if (!isStaticAssetPath(pathname) && !isApiRoute) {
      const host = request.headers.get('host');
      // Subdominio de la plataforma o dominio propio del cliente (con caché).
      const resolved = host ? await resolveHostProject(host) : null;
      const projectSlug = resolved?.slug ?? null;

      // Idioma del sitio público: primer segmento después del proyecto (/en/...).
      // Castellano no lleva prefijo; /es/... redirige a la dirección sin él.
      const viaProyecto = projectSlug ? null : pathname.match(/^\/proyecto\/([^/]+)(\/.*)?$/);
      const idioma = projectSlug ? separarIdioma(pathname) : viaProyecto ? separarIdioma(viaProyecto[2] ?? '/') : null;
      if (idioma?.prefijoEs && (request.method === 'GET' || request.method === 'HEAD')) {
        const sinEs = request.nextUrl.clone();
        const resto = idioma.resto === '/' ? '' : idioma.resto;
        sinEs.pathname = projectSlug ? idioma.resto : `/proyecto/${viaProyecto![1]}${resto}`;
        return withCors(NextResponse.redirect(sinEs, 308));
      }
      // El header siempre lo pone el proxy: uno que venga de afuera se pisa.
      const conIdioma = (locale: Locale) => {
        const h = new Headers(request.headers);
        h.set(LOCALE_HEADER, locale);
        return { request: { headers: h } };
      };

      // Un proyecto con dominio propio activo tiene UNA dirección: el link de la
      // plataforma (/proyecto/slug o su subdominio) redirige ahí, así Google no ve
      // el mismo sitio en tres URLs. Solo GET/HEAD, y nunca si ya estamos en el
      // dominio propio (evita el bucle). Un borrador no redirige: ver canonicalDomainForSlug.
      if ((request.method === 'GET' || request.method === 'HEAD') && resolved?.kind !== 'custom') {
        const viaPath = pathname.match(/^\/proyecto\/([^/]+)(\/.*)?$/);
        const slugParaRedirigir = projectSlug ?? viaPath?.[1] ?? null;
        if (slugParaRedirigir) {
          const dominio = await canonicalDomainForSlug(slugParaRedirigir);
          if (dominio) {
            const resto = projectSlug ? pathname : (viaPath?.[2] ?? '');
            const destino = new URL(`https://${dominio}${resto === '/' ? '' : resto}`);
            destino.search = request.nextUrl.search;
            // 308 (permanente, para que Google pase todo al dominio propio) con
            // caché de una hora: sin Cache-Control el navegador la guarda para
            // siempre, y si después se quita el dominio el visitante seguiría
            // yendo a una dirección muerta.
            const redirigir = NextResponse.redirect(destino, 308);
            redirigir.headers.set('Cache-Control', 'public, max-age=3600');
            return withCors(redirigir);
          }
        }
      }

      if (projectSlug && idioma) {
        const url = request.nextUrl.clone();
        url.pathname = `/proyecto/${projectSlug}${idioma.resto === '/' ? '' : idioma.resto}`;
        return withCors(NextResponse.rewrite(url, conIdioma(idioma.locale)));
      }

      if (viaProyecto && idioma) {
        if (idioma.locale === 'es') return withCors(NextResponse.next(conIdioma('es')));
        const url = request.nextUrl.clone();
        url.pathname = `/proyecto/${viaProyecto[1]}${idioma.resto === '/' ? '' : idioma.resto}`;
        return withCors(NextResponse.rewrite(url, conIdioma(idioma.locale)));
      }

      // Dominio propio de un proyecto despublicado: "sitio no disponible" (404),
      // no la home de la plataforma con la dirección del cliente arriba.
      if (host && (await isCustomDomainWithoutSite(host))) {
        const url = request.nextUrl.clone();
        // Con guion bajo: slugify nunca lo genera, así que no puede ser el de un proyecto real.
        url.pathname = '/proyecto/_sin-sitio';
        return withCors(NextResponse.rewrite(url));
      }
    }
    return withCors(NextResponse.next());
  }

  // El panel vive solo en los dominios de la plataforma. En el dominio de un
  // cliente (activo, pendiente o uno cualquiera que apunte acá) la sesión de
  // Supabase quedaría guardada en cookies de ese dominio: si el cliente después
  // lo apunta a un servidor suyo, se las lleva. Además los redirect URLs de
  // Auth no lo permitirían. No consulta la base: isPlatformHost es por env.
  const requestHost = request.headers.get('host');
  if (requestHost && !isPlatformHost(normalizeHost(requestHost))) {
    if (pathname.startsWith('/api/admin')) {
      return withCors(NextResponse.json({ error: 'No encontrado' }, { status: 404 }));
    }
    try {
      const destino = new URL(`${pathname}${request.nextUrl.search}`, configuredSiteUrl() ?? undefined);
      if (!isPlatformHost(normalizeHost(destino.host))) throw new Error('La dirección de la plataforma no es de la plataforma');
      return NextResponse.redirect(destino, 307);
    } catch {
      return new NextResponse(null, { status: 404 });
    }
  }

  if (!SUPABASE_CONFIGURED) {
    return withCors(NextResponse.next());
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options));
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  const PUBLIC_ADMIN_PATHS = ['/admin/login', '/admin/signup', '/admin/auth/callback'];
  const isAdminApiRoute = pathname.startsWith('/api/admin');
  const isAdminPageRoute = pathname.startsWith('/admin') && !PUBLIC_ADMIN_PATHS.includes(pathname);

  if (isAdminApiRoute && !user) {
    // Las rutas API de admin usan la service_role key internamente (bypasea
    // RLS), así que necesitan su propio chequeo acá — no alcanza con
    // proteger la página, cualquiera podría pegarle directo a la API.
    return withCors(NextResponse.json({ error: 'No autorizado' }, { status: 401 }));
  }

  // Red de contención pareja para las ~30 rutas /api/admin/** que escriben
  // — en vez de repetir un rate-limit puntual en cada una, esto cubre a
  // todas de una (incluidas las que se agreguen después) con un límite
  // generoso: no debería notarlo el uso normal, pero corta un script que
  // castigue la base con creates/updates/deletes en loop.
  if (isAdminApiRoute && user && request.method !== 'GET') {
    const limited = await rateLimitOrRespond(
      { key: `admin-write:user:${user.id}`, windowSeconds: 60, max: 120 },
      'Estás haciendo demasiados cambios seguidos — esperá un momento.'
    );
    if (limited) return withCors(limited);
  }

  if (isAdminPageRoute && !user) {
    const url = request.nextUrl.clone();
    url.pathname = '/admin/login';
    return NextResponse.redirect(url);
  }

  // Corte por empresa: una cuenta cuya empresa no está aprobada no usa el
  // panel (solo lo mínimo para pedir acceso), y /admin/plataforma es del admin
  // global. Las rutas públicas de login no consultan nada.
  if (user && (isAdminApiRoute || isAdminPageRoute)) {
    const { data, error } = await supabase.rpc('my_access_state');
    let state: AccessState;
    let accessCheckFailed = false;
    if (error && isMissingFunctionError(error)) {
      // Red de seguridad mínima, no un modo de funcionamiento: el orden
      // correcto es correr el SQL de empresas ANTES del deploy. Si la app
      // salió primero, no se deja a todos afuera del panel.
      console.error('[proxy] my_access_state no existe: el SQL de empresas NO está aplicado. Se deja pasar.');
      state = 'approved';
    } else if (error) {
      console.error('[proxy] my_access_state falló:', error.message);
      state = 'none'; // fail-closed
      accessCheckFailed = true;
    } else {
      const s = (data as { state?: string } | null)?.state;
      state =
        s === 'approved' || s === 'pending' || s === 'blocked' || s === 'trial' || s === 'trial_expired' ? s : 'none';
    }
    const decision = accessGateDecision({ pathname, state, email: user.email ?? null });
    if (decision.kind === 'redirect') {
      const url = request.nextUrl.clone();
      url.pathname = decision.to;
      url.search = '';
      return NextResponse.redirect(url);
    }
    if (decision.kind === 'forbidden' && accessCheckFailed) {
      // Una caída no es "tu empresa no tiene acceso": que la app lo muestre como error temporal.
      return withCors(
        NextResponse.json({ error: 'No pudimos verificar tu acceso. Probá de nuevo en un momento.' }, { status: 503 })
      );
    }
    if (decision.kind === 'forbidden') {
      return withCors(NextResponse.json({ error: 'Tu empresa todavía no tiene acceso.' }, { status: 403 }));
    }
    if (decision.kind === 'not-found') {
      return withCors(
        isAdminApiRoute
          ? NextResponse.json({ error: 'No encontrado' }, { status: 404 })
          : new NextResponse(null, { status: 404 })
      );
    }
  }

  // Sesión ya validada con Auth (getUser, arriba): se la pasa al servidor en una
  // marca firmada para que el layout y las rutas no vuelvan a llamar a Auth (ver
  // lib/supabase/session-mark.ts). Siempre se pisa o se borra: la que mande el
  // navegador nunca llega. Las cookies que haya renovado Supabase van igual.
  const forwarded = new Headers(request.headers);
  const mark = user ? await signSessionMark({ id: user.id, email: user.email }) : null;
  if (mark) forwarded.set(SESSION_MARK_HEADER, mark);
  else forwarded.delete(SESSION_MARK_HEADER);
  const response = NextResponse.next({ request: { headers: forwarded } });
  for (const cookie of supabaseResponse.cookies.getAll()) response.cookies.set(cookie);
  return withCors(response);
}

// Antes solo corría en /admin y /api/admin. Ahora corre en casi todo (menos
// los assets internos de Next) porque el chequeo de subdominio necesita ver
// el Host de cualquier request pública — el resto de la función sigue
// resolviendo en el primer if para esas rutas, sin tocar Supabase para nada.
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml).*)'],
};
