import { easeInOutCubic, shortestYawTarget, type ViewParams } from './transition-math';

/** Lo que hace falta de una vista de Marzipano para moverla. */
export interface TweenableView {
  yaw(): number;
  pitch(): number;
  fov(): number;
  setParameters(params: Partial<ViewParams>): void;
}

/**
 * Lleva la cámara a `to` en `ms` con la curva `ease`, un cuadro por requestAnimationFrame. El
 * yaw va por el lado corto. Solo toca los canales de `to`: un giro (yaw,
 * pitch) y un avance (fov) pueden correr a la vez. `done` se cumple con
 * true al terminar y con false si se canceló (y desde ahí no se toca más la vista).
 */
export function animateView(view: TweenableView, to: Partial<ViewParams>, ms: number, ease: (t: number) => number = easeInOutCubic): { done: Promise<boolean>; cancel(): void } {
  const from: ViewParams = { yaw: view.yaw(), pitch: view.pitch(), fov: view.fov() };
  const keys = (['yaw', 'pitch', 'fov'] as const).filter(k => to[k] !== undefined);
  const target: Partial<ViewParams> = { ...to };
  if (to.yaw !== undefined) target.yaw = shortestYawTarget(from.yaw, to.yaw);
  const at = (t: number) => {
    const p: Partial<ViewParams> = {};
    for (const k of keys) p[k] = from[k] + (target[k]! - from[k]) * t;
    return p;
  };
  let frame: number | null = null;
  let finish: (completed: boolean) => void = () => {};
  const done = new Promise<boolean>(resolve => { finish = resolve; });

  if (ms <= 0) {
    view.setParameters(at(1));
    finish(true);
    return { done, cancel: () => {} };
  }

  const start = performance.now();
  const step = () => {
    const t = Math.min(1, (performance.now() - start) / ms);
    view.setParameters(at(ease(t)));
    if (t < 1) {
      frame = requestAnimationFrame(step);
    } else {
      frame = null;
      finish(true);
    }
  };
  frame = requestAnimationFrame(step);

  return {
    done,
    cancel: () => {
      if (frame != null) cancelAnimationFrame(frame);
      frame = null;
      finish(false);
    },
  };
}
