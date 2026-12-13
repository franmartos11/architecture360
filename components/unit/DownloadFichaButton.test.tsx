// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const track = vi.fn();
vi.mock('@/components/analytics/SiteTracker', () => ({ useTrack: () => track }));

import DownloadFichaButton from './DownloadFichaButton';
import { LocaleProvider } from '@/lib/i18n/client';

const U = '11111111-1111-4111-8111-111111111111';

describe('DownloadFichaButton', () => {
  afterEach(() => { cleanup(); localStorage.clear(); track.mockReset(); });

  it('link de descarga sin ref', () => {
    render(<DownloadFichaButton projectSlug="torre-sol" unitDbId={U} unitName="N01-07" variant="desktop" />);
    const a = screen.getByRole('link', { name: /Descargar ficha/ });
    expect(a.getAttribute('href')).toBe(`/api/ficha/torre-sol/${U}`);
    expect(a.hasAttribute('download')).toBe(true);
    expect(a.textContent).toContain('Descargar ficha');
  });

  it('suma el ref de la inmobiliaria del visitante', async () => {
    localStorage.setItem('atrium_ref', JSON.stringify({ ref: 'inmo-sur', at: Date.now() }));
    render(<DownloadFichaButton projectSlug="torre-sol" unitDbId={U} unitName="N01-07" variant="mobile" />);
    const a = screen.getByRole('link', { name: /Descargar ficha/ });
    await waitFor(() => expect(a.getAttribute('href')).toBe(`/api/ficha/torre-sol/${U}?ref=inmo-sur`));
  });

  it('ref guardado después de montar (primera visita): el link del click lo lleva', () => {
    render(<DownloadFichaButton projectSlug="torre-sol" unitDbId={U} unitName="N01-07" variant="desktop" />);
    localStorage.setItem('atrium_ref', JSON.stringify({ ref: 'inmo-sur', at: Date.now() }));
    const a = screen.getByRole('link', { name: /Descargar ficha/ });
    fireEvent.click(a);
    expect(a.getAttribute('href')).toBe(`/api/ficha/torre-sol/${U}?ref=inmo-sur`);
  });

  it('en la página en inglés pide la ficha en inglés (con el ref)', async () => {
    localStorage.setItem('atrium_ref', JSON.stringify({ ref: 'inmo-sur', at: Date.now() }));
    render(
      <LocaleProvider locale="en" disponibles={['es', 'en']}>
        <DownloadFichaButton projectSlug="torre-sol" unitDbId={U} unitName="N01-07" variant="desktop" />
      </LocaleProvider>,
    );
    const a = screen.getByRole('link', { name: /Download fact sheet/ });
    await waitFor(() => expect(a.getAttribute('href')).toBe(`/api/ficha/torre-sol/${U}?ref=inmo-sur&lang=en`));
    fireEvent.click(a);
    expect(a.getAttribute('href')).toBe(`/api/ficha/torre-sol/${U}?ref=inmo-sur&lang=en`);
  });

  it('registra la descarga con la unidad', () => {
    render(<DownloadFichaButton projectSlug="torre-sol" unitDbId={U} unitName="N01-07" variant="desktop" />);
    fireEvent.click(screen.getByRole('link', { name: /Descargar ficha/ }));
    expect(track).toHaveBeenCalledWith('ficha', { unitId: U });
  });
});

describe('DownloadFichaButton — descarga', () => {
  const realFetch = globalThis.fetch;
  const createObjectURL = vi.fn(() => 'blob:ficha');
  const revokeObjectURL = vi.fn();
  let clicked: { href: string; download: string }[] = [];
  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = realFetch;
    clicked = [];
    createObjectURL.mockClear();
    vi.spyOn(console, 'error').mockRestore();
  });
  Object.assign(URL, { createObjectURL, revokeObjectURL });

  it('guarda el PDF con el nombre que manda el servidor', async () => {
    globalThis.fetch = vi.fn(async () => new Response(new Blob(['%PDF-1.3']), {
      status: 200,
      headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="ficha-torre-sol-n01-07.pdf"' },
    })) as typeof fetch;
    render(<DownloadFichaButton projectSlug="torre-sol" unitDbId={U} unitName="N01-07" variant="desktop" />);
    fireEvent.click(screen.getByRole('link', { name: /Descargar ficha/ }));
    await waitFor(() => expect(clicked).toEqual([{ href: 'blob:ficha', download: 'ficha-torre-sol-n01-07.pdf' }]));
    expect(globalThis.fetch).toHaveBeenCalledWith(`/api/ficha/torre-sol/${U}`);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(clickSpy).toHaveBeenCalled();
  });

  it('si llega una página de error (HTML) no la descarga y avisa', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () => new Response('<html>504</html>', {
      status: 504, headers: { 'content-type': 'text/html; charset=utf-8' },
    })) as typeof fetch;
    render(<DownloadFichaButton projectSlug="torre-sol" unitDbId={U} unitName="N01-07" variant="mobile" />);
    fireEvent.click(screen.getByRole('link', { name: /Descargar ficha/ }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(clicked).toEqual([]);
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
