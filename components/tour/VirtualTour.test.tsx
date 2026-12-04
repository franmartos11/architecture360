// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, waitFor, act } from '@testing-library/react';

// Marzipano de mentira: alcanza con poder mover la cámara y disparar
// 'viewChange' como lo hace el visor real.
const pano = vi.hoisted(() => ({ yaw: 0, viewChange: [] as Array<() => void> }));
vi.mock('marzipano', () => {
  class Viewer {
    addEventListener(event: string, listener: () => void) { if (event === 'viewChange') pano.viewChange.push(listener); }
    removeEventListener() {}
    createScene() {
      return { switchTo: () => pano.viewChange.forEach(l => l()), hotspotContainer: () => ({ createHotspot() {} }) };
    }
    view() { return { yaw: () => pano.yaw }; }
    setIdleMovement() {}
    startMovement() {}
    updateSize() {}
    destroy() {}
  }
  class RectilinearView { static limit = { traditional: () => ({}) }; }
  class EquirectGeometry {}
  return { default: { Viewer, RectilinearView, EquirectGeometry, ImageUrlSource: { fromString: () => ({}) }, autorotate: () => ({}) } };
});

import VirtualTour from './VirtualTour';

const moveCamera = (yawRad: number) => act(() => {
  pano.yaw = yawRad;
  pano.viewChange.forEach(l => l());
});

describe('VirtualTour: seguimiento de la cámara', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    cleanup();
    pano.yaw = 0;
    pano.viewChange = [];
  });

  it('el indicador de sol se mueve cuando cambia la vista (sin bucle por frame)', async () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    render(<VirtualTour imageUrl="https://a.com/p.jpg" orientationDegrees={0} sunAzimuths={{ sunriseAzimuth: 90, sunsetAzimuth: 270 }} />);
    const sunrise = await screen.findByTitle('Sale el sol');
    await waitFor(() => expect(sunrise.style.transform).not.toBe(''));
    const before = sunrise.style.transform;
    moveCamera(Math.PI / 2);
    expect(sunrise.style.transform).not.toBe(before);
    expect(raf).not.toHaveBeenCalled();
    raf.mockRestore();
  });

  it('avisa el yaw a onYawChange en cada cambio de vista', async () => {
    const onYawChange = vi.fn();
    render(<VirtualTour imageUrl="https://a.com/p.jpg" onYawChange={onYawChange} />);
    await waitFor(() => expect(pano.viewChange.length).toBeGreaterThan(0));
    moveCamera(1.25);
    expect(onYawChange).toHaveBeenLastCalledWith(1.25);
  });
});
