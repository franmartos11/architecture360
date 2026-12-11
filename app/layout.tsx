import type { Metadata } from "next";
import localFont from "next/font/local";
import { CURATED_FONTS } from "@/lib/fonts";
import "./globals.css";
import MotionProvider from '@/components/ui/MotionProvider';
import ToastProvider from '@/components/ui/ToastProvider';
import { REVEAL_BOOT, REVEAL_SCRIPT } from '@/lib/reveal-script';
import { siteUrl } from '@/lib/site-url';

// Fuentes auto-hosteadas desde app/fonts (no se bajan de Google en el build).
// Sin preload (ni esta ni Archivo): el layout raíz envuelve también el
// sitio de cada proyecto, que no las usa, y precargarlas ahí le quitaba
// ancho de banda al CSS del primer dibujo. Donde se usan, el navegador las
// pide al aplicar el estilo.
const inter = localFont({
  src: "./fonts/inter.woff2",
  variable: "--font-inter",
  weight: "300 800",
  preload: false,
});

// Tipografía de marca de Atrium (landing, auth, red social) — se expone acá
// como variable CSS pero no se aplica global: el resto del sitio (admin,
// microsite de cada proyecto con su propio tema) sigue con Montserrat.
// Se usa vía la utility `font-display` (ver --font-display en globals.css).
const archivo = localFont({
  src: "./fonts/archivo.woff2",
  variable: "--font-archivo",
  weight: "500 900",
  preload: false,
});

const SITE_URL = siteUrl();

// Origen del storage de Supabase (sin el path), para el preconnect de abajo.
const SUPABASE_ORIGIN = (() => {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try { return new URL(raw).origin; } catch { return null; }
})();
const DEFAULT_TITLE = "Atrium | Vendé tu desarrollo sin que el comprador tenga que ir a verlo";
const DEFAULT_DESCRIPTION =
  "El comprador elige su unidad en el plano, ve la vista desde su piso y la recorre en 360°. Un asistente con IA atiende cada consulta por WhatsApp y en la web, recomienda unidades, calcula cuotas y agenda visitas. Para edificios, loteos, dúplex y casas.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: DEFAULT_TITLE,
  description: DEFAULT_DESCRIPTION,
  keywords: ["desarrolladoras", "inmobiliaria", "tour virtual 360", "masterplan", "WhatsApp", "venta en pozo", "emprendimientos"],
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: [{ url: '/og-atrium.jpg', width: 1200, height: 630, alt: 'Atrium: vendé tu desarrollo sin que el comprador tenga que ir a verlo' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: [{ url: '/og-atrium.jpg', width: 1200, height: 630, alt: 'Atrium: vendé tu desarrollo sin que el comprador tenga que ir a verlo' }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: REVEAL_BOOT le agrega la clase `js` antes de
    // que React hidrate (ver lib/reveal-script.ts).
    // data-scroll-behavior: el scroll suave de globals.css es para las anclas;
    // así Next lo apaga al cambiar de página (si no, el salto arriba se
    // animaba encima de la transición).
    <html lang="es" className={`${inter.variable} ${archivo.variable} ${CURATED_FONTS.montserrat.className} h-full antialiased`} data-scroll-behavior="smooth" suppressHydrationWarning>
      {/* Todas las imágenes del sitio salen de Supabase Storage y se piden
          recién cuando el HTML ya se parseó — abrir la conexión (DNS + TLS)
          de entrada le saca ese costo al camino crítico.
          Van sueltos, sin <head>: React los sube solo, y un <head> escrito a
          mano acá le pisa a Next dónde inyectar su metadata (la meta
          description terminaba dentro del <body>). */}
      {SUPABASE_ORIGIN && (
        <>
          <link rel="preconnect" href={SUPABASE_ORIGIN} crossOrigin="anonymous" />
          <link rel="dns-prefetch" href={SUPABASE_ORIGIN} />
        </>
      )}
      <body className="min-h-full flex flex-col bg-[var(--background)] text-[var(--foreground)]">
        {/* Apariciones al scrollear: la marca de "hay JS" va antes de pintar
            nada, el observador al final — ver lib/reveal-script.ts. */}
        <script dangerouslySetInnerHTML={{ __html: REVEAL_BOOT }} />
        <MotionProvider>
          <ToastProvider>
            {children}
          </ToastProvider>
        </MotionProvider>
        <script dangerouslySetInnerHTML={{ __html: REVEAL_SCRIPT }} />
      </body>
    </html>
  );
}
