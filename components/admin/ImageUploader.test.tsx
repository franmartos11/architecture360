// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/lib/signed-upload', () => ({
  uploadViaSignedUrl: vi.fn().mockResolvedValue({ ok: true, data: { url: 'https://x/subida.png' } }),
}));

import { uploadViaSignedUrl } from '@/lib/signed-upload';
import ImageUploader from './ImageUploader';

describe('ImageUploader — pegar una URL', () => {
  afterEach(cleanup);

  it('con commitUrlOnBlur no avisa por cada tecla, solo al terminar y si es una URL', () => {
    const onChange = vi.fn();
    render(<ImageUploader value="" onChange={onChange} folder="tours" commitUrlOnBlur />);
    fireEvent.click(screen.getByRole('button', { name: '...o pegar una URL en cambio' }));
    const input = screen.getByPlaceholderText('Pegá una URL directamente');
    fireEvent.change(input, { target: { value: 'h' } });
    fireEvent.change(input, { target: { value: 'https://a.com/p.jpg' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('https://a.com/p.jpg');
  });

  it('con commitUrlOnBlur ignora un texto que no es URL', () => {
    const onChange = vi.fn();
    render(<ImageUploader value="" onChange={onChange} folder="tours" commitUrlOnBlur />);
    fireEvent.click(screen.getByRole('button', { name: '...o pegar una URL en cambio' }));
    const input = screen.getByPlaceholderText('Pegá una URL directamente');
    fireEvent.change(input, { target: { value: 'hola' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('ImageUploader — a dónde sube', () => {
  afterEach(cleanup);
  const subir = (container: HTMLElement) => {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'yo.png', { type: 'image/png' })] } });
  };

  it('por defecto pide la URL firmada a /api/admin/upload', async () => {
    const onChange = vi.fn();
    const { container } = render(<ImageUploader value="" onChange={onChange} folder="units" compress={false} />);
    subir(container);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('https://x/subida.png'));
    expect(vi.mocked(uploadViaSignedUrl).mock.calls.at(-1)?.[0]).toBe('/api/admin/upload');
  });

  it('con endpoint usa esa ruta (Mi perfil: /api/admin/profile/upload)', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <ImageUploader value="" onChange={onChange} folder="profiles" compress={false} endpoint="/api/admin/profile/upload" />
    );
    subir(container);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(vi.mocked(uploadViaSignedUrl).mock.calls.at(-1)?.slice(0, 3)).toEqual([
      '/api/admin/profile/upload',
      expect.any(File),
      { folder: 'profiles' },
    ]);
  });
});
