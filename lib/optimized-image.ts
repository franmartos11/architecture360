import { getImageProps } from 'next/image';

/**
 * Calidad para las fotos que se ven grandes (hero, vista aérea, galería,
 * lightbox). Lo chico queda en la de siempre (75), que ahí no se nota. Tiene
 * que estar en `images.qualities` de next.config.ts.
 */
export const HIGH_QUALITY = 85;

/**
 * src / srcSet / sizes optimizados por next/image para un <img> que no puede
 * ser <Image> (un motion.img, un <img> que necesita su tamaño natural). Sin
 * esto el navegador baja el original subido entero (varios MB) aunque se
 * muestre en 100 px.
 *
 * Quedan tal cual: svg (vectorial: el optimizador no lo toca), blob: y
 * data: (todavía no subidos) y cualquier URL que next/image no acepte (un
 * host fuera de remotePatterns), para no romper la foto.
 */
export function optimizedImgProps(
  src: string,
  sizes: string,
  quality?: number,
): { src: string; srcSet?: string; sizes?: string } {
  if (!src || /\.svg($|\?)/i.test(src) || src.startsWith('blob:') || src.startsWith('data:')) return { src };
  try {
    const { props } = getImageProps({ src, alt: '', fill: true, sizes, quality });
    return { src: props.src, srcSet: props.srcSet, sizes: props.sizes };
  } catch {
    return { src };
  }
}
