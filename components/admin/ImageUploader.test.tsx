// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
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
