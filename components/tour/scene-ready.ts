import type { Scene } from 'marzipano';

// Esperar la panorámica nítida antes de mostrar una escena.
//
// Antes el visor mostraba primero una liviana (1024 px, calidad 0.6) y
// después la completa: en 360 esa liviana se estira tanto que se ve
// pixelada, y el recorrido no parecía premium. Ahora una escena se muestra
// recién cuando su panorámica completa está bajada y subida a la GPU:
// mientras tanto queda la escena anterior (o el velo de carga, al arrancar).
//
// Se usa el mismo mecanismo de Marzipano que antes fijaba la liviana:
// fijar ("pin") el nivel hace que se cargue aunque la escena no se vea, y
// el TextureStore avisa 'textureLoad' cuando la textura está lista. Esperar
// a la textura, y no solo a la descarga, evita que la foto aparezca de golpe
// a mitad del fundido mientras se decodifica.

/** Si no llega en este tiempo, se muestra igual: mejor tarde que nunca. */
export const SCENE_READY_TIMEOUT_MS = 20_000;

export interface SceneReady {
  /** Se cumple cuando la panorámica está lista (o falló, o se pasó el tiempo). Nunca rechaza. */
  ready: Promise<void>;
  /** Suelta la fijación. Llamarlo después de mostrar la escena (o al abandonar la espera). */
  release: () => void;
}

/** ¿La panorámica de la escena ya está en la GPU? (sin fijarla ni esperar) */
export function isSceneReady(scene: Scene): boolean {
  const layer = scene.layer();
  const store = layer.textureStore();
  const geometry = layer.geometry();
  return geometry.levelTiles(geometry.levelList[0]).every(tile => store.query(tile).hasTexture);
}

export function whenSceneReady(scene: Scene, timeoutMs = SCENE_READY_TIMEOUT_MS): SceneReady {
  const layer = scene.layer();
  const store = layer.textureStore();
  const loaded = () => isSceneReady(scene);

  if (loaded()) return { ready: Promise.resolve(), release: () => {} };

  let pinned = false;
  let settle = () => {};
  const ready = new Promise<void>(resolve => {
    const timer = setTimeout(() => settle(), timeoutMs);
    const onLoad = () => { if (loaded()) settle(); };
    settle = () => {
      clearTimeout(timer);
      store.removeEventListener('textureLoad', onLoad);
      store.removeEventListener('textureError', settle);
      settle = () => {};
      resolve();
    };
    // Los avisos se escuchan antes de fijar: si la imagen ya estaba en caché
    // la textura puede quedar lista enseguida.
    store.addEventListener('textureLoad', onLoad);
    store.addEventListener('textureError', settle);
  });
  layer.pinFirstLevel();
  pinned = true;
  if (loaded()) settle();

  return {
    ready,
    release: () => {
      settle();
      if (!pinned) return;
      pinned = false;
      // Si el visor ya se destruyó, su capa no existe más: no hay nada que soltar.
      try { layer.unpinFirstLevel(); } catch { /* visor destruido */ }
    },
  };
}
