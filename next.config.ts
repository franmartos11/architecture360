import type { NextConfig } from "next";

const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN;

const nextConfig: NextConfig = {
  // Sin esto, next dev bloquea los recursos internos (_next/webpack-hmr,
  // chunks) para cualquier host que no sea localhost — protección contra
  // DNS rebinding, pero también rompe en desarrollo el probar un
  // subdominio de proyecto real (ver lib/project-subdomain.ts) apenas se
  // configura NEXT_PUBLIC_ROOT_DOMAIN: la página cargaba en blanco porque
  // el bundle del cliente nunca llegaba a buscarse. No hace falta en
  // producción (ahí no hay HMR ni este chequeo), por eso condicionado a
  // que exista la env var.
  ...(ROOT_DOMAIN ? { allowedDevOrigins: [`*.${ROOT_DOMAIN}`] } : {}),
  // La ficha PDF usa sharp. El rastreo de archivos de Next incluye el
  // binario de sharp pero no la libvips que ese binario carga por su cuenta
  // (la busca el sistema, no un require): en Vercel la función quedaba sin
  // libvips-cpp.so, sharp explotaba al importarse y toda la ruta daba 500.
  // En local andaba porque se usa node_modules completo.
  outputFileTracingIncludes: {
    // La clave es un glob: con [slug] literal no matcheaba (los corchetes
    // son una clase de caracteres).
    '/api/ficha/**': [
      './node_modules/.pnpm/@img+sharp-libvips-*/node_modules/@img/sharp-libvips-*/lib/**/*',
    ],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    // 75 para lo chico (miniaturas, tarjetas) y 85 para las fotos que se
    // ven grandes (hero, vista aérea, galería, lightbox): ver
    // lib/optimized-image.ts. Next 16 rechaza cualquier calidad que no
    // esté en esta lista.
    qualities: [75, 85],
    // Cada subida guarda la foto con un nombre nuevo (api/admin/upload), así
    // que una URL nunca cambia de contenido: la versión optimizada puede
    // vivir en caché 30 días. Con el valor por defecto Vercel volvía a bajar
    // el original de Supabase cada pocas horas, y eso gasta egress.
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
    ],
  },
  experimental: {
    optimizePackageImports: ['framer-motion', 'lucide-react', 'swiper'],
    // Transiciones entre páginas con <ViewTransition> de React: arrancan
    // cuando la página nueva está lista (ver ProjectChrome).
    viewTransition: true,
  },
};

export default nextConfig;
