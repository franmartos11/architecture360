import type { Scene } from 'marzipano';
import { animateView } from './camera-tween';
import { whenSceneReady, isSceneReady } from './scene-ready';
import { planFlight, STEP_ZOOM, type Flight, type FlightLeg } from './flight';
import {
  FLY_PITCH_FACTOR, LOADING_HINT_MS, PREVIEW_SWAP_MS, REDUCED_FADE_MS, easeInOutCubic, type ViewParams,
} from './transition-math';
import type { TransitionLeg } from './tour-path';

// Cambio de escena con movimiento (ver el diseño de transiciones 360° y
// flight.ts, que calcula cada cuadro): un solo movimiento de cámara que gira
// hacia la flecha y avanza, con un corte corto a la escena nueva en el pico
// de velocidad; la nueva sigue avanzando y aterriza en su vista de reposo.
//   - Al llegar al corte entra la nítida si está; si no, su liviana
//     desenfocada (y la nítida la reemplaza al aterrizar o cuando llegue);
//     si no hay ninguna, la cámara frena suave y sigue avanzando apenas
//     hasta que llegue, y ahí arranca un vuelo nuevo. «Cargando 360°» recién
//     a los 2,5 s.
//   - Un salto sin flecha (más de una vista de distancia) no vuela: espera
//     la nítida y hace el fundido simple de siempre.
//   - Las flechas se apagan al arrancar y se prenden al aterrizar.
// Gana siempre el último pedido. Lección de scene-ready: el pin de una
// escena se suelta recién cuando ya se dibujó.

/** La panorámica se suelta cuando la escena ya se dibujó: soltarla antes la descartaría. */
const RELEASE_MARGIN_MS = 500;
/** Volver a la escena que ya está a la vista: se acomoda a su vista de reposo. */
const SETTLE_MS = 600;
/** Flechas: se apagan al arrancar, se prenden al aterrizar. */
const HOTSPOTS_OUT_MS = 150;
const HOTSPOTS_IN_MS = 350;
/** Esperando una imagen que no llegó al corte: frenada suave (constante de tiempo) y avance mínimo. */
const HOLD_EASE_MS = 450;
const HOLD_CREEP_PER_S = 0.04;

export interface TransitionDeps {
  sceneFor(nodeId: string): Scene | undefined;
  /** Escena temporal con la liviana (se crea al pedirla); null si el nodo no tiene o no está bajada. */
  previewSceneFor(nodeId: string): Scene | null;
  dropPreviewScene(nodeId: string): void;
  currentScene(): Scene | null;
  /** Vista inicial del nodo (initialView): adónde se mira si la llegada no dice otra cosa, y el campo visual en que se aterriza. */
  restView(nodeId: string): ViewParams;
  setBlur(on: boolean): void;
  setLoadingHint(on: boolean): void;
  /** Durante el vuelo la escena que entra viene más abierta que el límite normal del visor. */
  setWideFov(on: boolean): void;
  pauseAutorotate(paused: boolean): void;
  pauseQueue(paused: boolean): void;
  reducedMotion(): boolean;
  /** El visitante llegó (a la nítida o a su liviana): cambia la vista actual. */
  onArrive(nodeId: string): void;
}

export interface TransitionRunner {
  go(legs: TransitionLeg[], arrival: { yaw: number; pitch: number } | null): void;
  /** Adónde va la transición en curso; null en reposo. */
  destination(): string | null;
  dispose(): void;
}

const setHotspots = (scene: Scene, visible: boolean, ms: number) => {
  const el = scene.hotspotContainer().domElement();
  el.style.transition = ms ? `opacity ${ms}ms ease` : '';
  el.style.opacity = visible ? '1' : '0';
};

const viewOf = (scene: Scene): ViewParams => {
  const v = scene.view();
  return { yaw: v.yaw(), pitch: v.pitch(), fov: v.fov() };
};

export function createTransitionRunner(deps: TransitionDeps): TransitionRunner {
  let token = 0;
  let active = false;
  let hint: ReturnType<typeof setTimeout> | null = null;
  let heading: string | null = null;
  let frame: number | null = null;
  /** Movimientos de cámara en curso (de la escena vieja y de la nueva). */
  const tweens = new Set<() => void>();
  /** Pins de la transición en curso. */
  let releases: Array<() => void> = [];
  /** Livianas que ya no hacen falta: se tiran cuando no son la escena a la vista. */
  const stalePreviews = new Set<string>();

  const releaseLater = (list: Array<() => void>, ms: number) => {
    if (list.length) setTimeout(() => list.forEach(r => r()), ms);
  };

  const dropStalePreviews = () => {
    const current = deps.currentScene();
    for (const id of [...stalePreviews]) {
      const preview = deps.previewSceneFor(id);
      if (preview && preview === current) continue;
      deps.dropPreviewScene(id);
      stalePreviews.delete(id);
    }
  };

  /** Corta lo que esté en curso y deja todo como en reposo. */
  const stop = () => {
    token += 1;
    tweens.forEach(cancel => cancel());
    tweens.clear();
    if (frame != null) cancelAnimationFrame(frame);
    frame = null;
    if (hint) clearTimeout(hint);
    hint = null;
    releaseLater(releases, RELEASE_MARGIN_MS);
    releases = [];
    if (active) {
      deps.setLoadingHint(false);
      deps.setBlur(false);
      deps.setWideFov(false);
      deps.pauseQueue(false);
      deps.pauseAutorotate(false);
    }
    active = false;
    heading = null;
  };

  const animate = (scene: Scene, to: Partial<ViewParams>, ms: number, ease: (t: number) => number) => {
    const tween = animateView(scene.view(), to, ms, ease);
    tweens.add(tween.cancel);
    void tween.done.then(() => tweens.delete(tween.cancel));
    return tween;
  };

  const ready = (scene: Scene) => {
    const r = whenSceneReady(scene);
    releases.push(r.release);
    return r.ready;
  };

  /** Un cuadro por requestAnimationFrame hasta que `step` devuelva true. false si se cortó. */
  const loop = (step: (now: number) => boolean, mine: number) => new Promise<boolean>(resolve => {
    const tick = () => {
      frame = null;
      if (mine !== token) { resolve(false); return; }
      if (step(performance.now())) { resolve(true); return; }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  });

  const finish = (fadeMs: number) => {
    if (hint) clearTimeout(hint);
    hint = null;
    deps.setLoadingHint(false);
    deps.setBlur(false);
    deps.setWideFov(false);
    releaseLater(releases, fadeMs + RELEASE_MARGIN_MS);
    releases = [];
    deps.pauseQueue(false);
    deps.pauseAutorotate(false);
    active = false;
    heading = null;
    setTimeout(dropStalePreviews, fadeMs + RELEASE_MARGIN_MS);
  };

  async function run(legs: TransitionLeg[], arrival: { yaw: number; pitch: number } | null, mine: number) {
    const stale = () => mine !== token;
    const last = legs[legs.length - 1];
    const target = deps.sceneFor(last.toNodeId);
    if (!target) { finish(0); return; }
    const rest = deps.restView(last.toNodeId);
    const finalView: ViewParams = { yaw: arrival?.yaw ?? rest.yaw, pitch: arrival?.pitch ?? rest.pitch, fov: rest.fov };

    let from = deps.currentScene();
    const settle = legs.length === 1 && target === from;
    // Movimiento reducido, o un salto sin flecha (más de una vista de
    // distancia, otra planta, otro capítulo): el cambio simple de siempre,
    // sin vuelo: espera la nítida y un fundido.
    if (deps.reducedMotion() || (!settle && legs.length === 1 && !legs[0].via)) {
      await ready(target);
      if (stale()) return;
      target.view().setParameters(finalView);
      target.switchTo({ transitionDuration: REDUCED_FADE_MS });
      deps.onArrive(last.toNodeId);
      finish(REDUCED_FADE_MS);
      return;
    }

    if (settle) {
      // Ya está a la vista (p. ej. se volvió mientras avanzaba): sin corte.
      const settled = await animate(target, finalView, SETTLE_MS, easeInOutCubic).done;
      if (!settled || stale()) return;
      setHotspots(target, true, HOTSPOTS_IN_MS);
      deps.onArrive(last.toNodeId);
      finish(0);
      return;
    }
    if (!from) { finish(0); return; }

    // Se aterriza en el fov de reposo tal como lo deja el límite normal del
    // visor (en pantallas anchas es menor que el initialView): se mide con la
    // vista actual antes de abrir el límite para el vuelo.
    const normalFov = (fov: number) => {
      const v = from!.view();
      const keep = v.fov();
      v.setParameters({ fov });
      const clamped = v.fov();
      v.setParameters({ fov: keep });
      return clamped;
    };
    finalView.fov = normalFov(finalView.fov);

    // Todo se pide ya: la nítida de cada tramo y, si no está, su liviana.
    const sharp = legs.map(leg => {
      const scene = deps.sceneFor(leg.toNodeId)!;
      return { scene, ready: ready(scene) };
    });
    const previews = legs.map((leg, i) => {
      if (isSceneReady(sharp[i].scene)) return null;
      const preview = deps.previewSceneFor(leg.toNodeId);
      if (!preview) return null;
      stalePreviews.add(leg.toNodeId);
      return { scene: preview, ready: ready(preview) };
    });
    const views: ViewParams[] = legs.map((leg, i) => {
      if (i === legs.length - 1) return finalView;
      const next = legs[i + 1].via;
      const r = deps.restView(leg.toNodeId);
      return { yaw: next?.yaw ?? r.yaw, pitch: (next?.pitch ?? 0) * FLY_PITCH_FACTOR, fov: normalFov(r.fov) };
    });
    /** Tramos cuya espera ya venció: se muestran igual. */
    const waited = new Set<number>();
    const pick = (i: number): Scene | null => {
      if (isSceneReady(sharp[i].scene)) return sharp[i].scene;
      const p = previews[i];
      if (p && isSceneReady(p.scene)) return p.scene;
      return waited.has(i) ? sharp[i].scene : null;
    };

    deps.setWideFov(true);
    setHotspots(from, false, HOTSPOTS_OUT_MS);

    let first = 0;
    let via = legs[0].via;
    let entered: Scene | null = null;
    while (first < legs.length) {
      const flightLegs: FlightLeg[] = legs.slice(first).map((leg, k) => ({ via: k === 0 ? via : leg.via, enter: views[first + k] }));
      const flight: Flight = planFlight(viewOf(from), flightLegs);
      const start = performance.now();
      const lastLeg = flightLegs.length - 1;
      let leaving: Scene = from;   // la escena que se deja en el tramo en curso
      let entering: Scene | null = null;
      let enteringLeg = -1;
      let mix = 0;
      let holdAt: { t: number; leg: number } | null = null;

      const flew = await loop(now => {
        const t = now - start;
        const f = flight.at(t);
        // Pasó al tramo siguiente: la que entró es ahora la que se deja.
        if (entering && f.leg > enteringLeg) { leaving = entering; entering = null; }
        if (!entering && f.leg > enteringLeg && t >= flight.cutStartMs(f.leg)) {
          const scene = pick(first + f.leg);
          if (!scene) { holdAt = { t, leg: f.leg }; return true; }
          scene.view().setParameters(f.to);
          setHotspots(scene, false, 0);
          scene.switchTo({
            // Termina un poco después que el corte del vuelo: la opacidad la manda el vuelo.
            transitionDuration: Math.max(16, flight.cutEndMs(f.leg) - t + 32),
            transitionUpdate: (tt, n) => {
              const o = tt >= 1 || mine !== token ? tt : mix;
              n.listLayers().forEach(layer => layer.setEffects({ opacity: o }));
            },
          });
          if (scene !== sharp[first + f.leg].scene) deps.setBlur(true);
          entering = scene;
          enteringLeg = f.leg;
          mix = f.mix;
          if (first + f.leg === legs.length - 1) {
            entered = scene;
            if (hint) clearTimeout(hint);
            hint = null;
            deps.setLoadingHint(false);
            deps.onArrive(last.toNodeId);
          }
        }
        leaving.view().setParameters(f.from);
        if (entering && enteringLeg === f.leg) {
          entering.view().setParameters(f.to);
          mix = f.mix;
        }
        return f.done && enteringLeg === lastLeg;
      }, mine);
      if (!flew || stale()) return;
      if (!holdAt) break;

      // La escena del corte no llegó: frenar suave y seguir avanzando apenas.
      const { t: tc, leg } = holdAt as { t: number; leg: number };
      const fc = flight.at(tc);
      const fa = flight.at(tc - 16);
      const holder = leaving;
      const speed = Math.max(0, Math.log(fa.from.fov / fc.from.fov) / 16); // log-fov por ms
      const base = viewOf(holder);
      const holdStart = performance.now();
      let arrived = false;
      const p = previews[first + leg];
      void Promise.race([sharp[first + leg].ready, ...(p ? [p.ready] : [])]).then(() => { arrived = true; });
      const held = await loop(now => {
        const tau = now - holdStart;
        const z = speed * HOLD_EASE_MS * (1 - Math.exp(-tau / HOLD_EASE_MS)) + (HOLD_CREEP_PER_S * Math.log(STEP_ZOOM) * tau) / 1000;
        holder.view().setParameters({ ...base, fov: base.fov * Math.exp(-z) });
        return arrived;
      }, mine);
      if (!held || stale()) return;
      waited.add(first + leg);
      from = holder;
      first += leg;
      via = null;
    }

    // Aterrizó. Si fue en la liviana, la nítida la reemplaza cuando llegue.
    const shown = entered ?? target;
    if (shown !== target) {
      await sharp[legs.length - 1].ready;
      if (stale()) return;
      target.view().setParameters(viewOf(shown));
      setHotspots(target, false, 0);
      target.switchTo({ transitionDuration: PREVIEW_SWAP_MS });
    }
    setHotspots(target, true, HOTSPOTS_IN_MS);
    finish(shown !== target ? PREVIEW_SWAP_MS : 0);
  }

  return {
    go(legs, arrival) {
      stop();
      if (!legs.length) return;
      const mine = token;
      active = true;
      heading = legs[legs.length - 1].toNodeId;
      deps.pauseQueue(true);
      deps.pauseAutorotate(true);
      hint = setTimeout(() => { if (mine === token) deps.setLoadingHint(true); }, LOADING_HINT_MS);
      void run(legs, arrival, mine);
    },
    destination: () => heading,
    dispose() {
      stop();
      // Al desmontarse se tiran todas: el visor se destruye igual.
      for (const id of stalePreviews) deps.dropPreviewScene(id);
      stalePreviews.clear();
    },
  };
}
