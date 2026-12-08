import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./signed-upload', () => ({ uploadViaSignedUrl: vi.fn() }));
vi.mock('./panorama', () => ({
  preparePanorama: vi.fn(async (file: File) => ({ file, warning: null })),
  makePanoramaPreview: vi.fn(),
}));

import { uploadViaSignedUrl } from './signed-upload';
import { makePanoramaPreview, preparePanorama } from './panorama';
import { uploadPanorama, previewFor, previewFields, rememberPreview, PANORAMA_CACHE_CONTROL } from './panorama-preview';

const full = new File([new Uint8Array(10)], 'living.jpg', { type: 'image/jpeg' });
const preview = new File([new Uint8Array(2)], 'living-preview.jpg', { type: 'image/jpeg' });

describe('uploadPanorama', () => {
  beforeEach(() => {
    vi.mocked(uploadViaSignedUrl).mockReset();
    vi.mocked(makePanoramaPreview).mockReset();
  });

  it('uploads full then preview with cache-control and remembers it', async () => {
    vi.mocked(makePanoramaPreview).mockResolvedValue(preview);
    vi.mocked(uploadViaSignedUrl)
      .mockResolvedValueOnce({ ok: true, data: { url: 'https://s/full-1.jpg' } })
      .mockResolvedValueOnce({ ok: true, data: { url: 'https://s/full-1-preview.jpg' } });
    const onProgress = vi.fn();

    const res = await uploadPanorama(full, { onProgress });

    expect(res).toEqual({ ok: true, url: 'https://s/full-1.jpg', previewUrl: 'https://s/full-1-preview.jpg', warning: null });
    expect(PANORAMA_CACHE_CONTROL).toBe('max-age=31536000');
    const calls = vi.mocked(uploadViaSignedUrl).mock.calls;
    expect(calls[0][1]).toBe(full);
    expect(calls[0][2]).toEqual({ folder: 'tours' });
    expect(calls[0][3]).toMatchObject({ cacheControl: 'max-age=31536000', onProgress });
    expect(calls[1][1]).toBe(preview);
    expect(calls[1][3]).toMatchObject({ cacheControl: 'max-age=31536000' });
    expect(previewFor('https://s/full-1.jpg')).toBe('https://s/full-1-preview.jpg');
    expect(previewFields('https://s/full-1.jpg')).toEqual({ previewUrl: 'https://s/full-1-preview.jpg' });
    expect(vi.mocked(preparePanorama)).toHaveBeenCalledWith(full);
  });

  it('still succeeds without previewUrl when the preview upload fails', async () => {
    vi.mocked(makePanoramaPreview).mockResolvedValue(preview);
    vi.mocked(uploadViaSignedUrl)
      .mockResolvedValueOnce({ ok: true, data: { url: 'https://s/full-2.jpg' } })
      .mockResolvedValueOnce({ ok: false, error: 'boom' });
    const res = await uploadPanorama(full);
    expect(res).toEqual({ ok: true, url: 'https://s/full-2.jpg', warning: null });
    expect(previewFor('https://s/full-2.jpg')).toBeUndefined();
    expect(previewFields('https://s/full-2.jpg')).toEqual({});
  });

  it('without a preview (decode failed) uploads only the full image', async () => {
    vi.mocked(makePanoramaPreview).mockResolvedValue(null);
    vi.mocked(uploadViaSignedUrl).mockResolvedValueOnce({ ok: true, data: { url: 'https://s/full-3.jpg' } });
    expect(await uploadPanorama(full)).toEqual({ ok: true, url: 'https://s/full-3.jpg', warning: null });
    expect(uploadViaSignedUrl).toHaveBeenCalledTimes(1);
  });

  it('full upload failure is returned as is', async () => {
    vi.mocked(uploadViaSignedUrl).mockResolvedValueOnce({ ok: false, error: 'pesa mucho' });
    expect(await uploadPanorama(full)).toEqual({ ok: false, error: 'pesa mucho' });
    expect(makePanoramaPreview).not.toHaveBeenCalled();
  });

  it('rememberPreview is what previewFor reads', () => {
    rememberPreview('https://s/x.jpg', 'https://s/x-preview.jpg');
    expect(previewFor('https://s/x.jpg')).toBe('https://s/x-preview.jpg');
  });
});
