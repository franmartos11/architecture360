import { describe, expect, it } from 'vitest';
import { optimizedImgProps } from './optimized-image';

describe('optimizedImgProps', () => {
  it('pasa una foto subida por el optimizador de next/image, con srcset para cada ancho', () => {
    const p = optimizedImgProps('https://x.supabase.co/storage/v1/object/public/a/foto.jpg', '96px');
    expect(p.src.startsWith('/_next/image?url=')).toBe(true);
    expect(p.srcSet).toContain('/_next/image?url=');
    expect(p.sizes).toBe('96px');
  });
  it('deja tal cual lo que no se optimiza: svg, blob:, data: y vacío', () => {
    for (const src of ['https://x.supabase.co/plano.svg', 'blob:http://local/123', 'data:image/png;base64,AA', '']) {
      expect(optimizedImgProps(src, '100vw')).toEqual({ src });
    }
  });
});
