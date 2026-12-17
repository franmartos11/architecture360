declare module 'marzipano' {
  interface ViewerOpts {
    controls?: {
      mouseViewMode?: 'drag' | 'qtvr';
      scrollZoom?: boolean;
    };
    stage?: Record<string, unknown>;
  }

  interface ViewParams {
    yaw: number;
    pitch: number;
    fov: number;
  }

  /** Limitador de la vista: recibe y devuelve los parámetros (con width/height). */
  type ViewLimiter = (params: ViewParams) => ViewParams;

  interface AutorotateOpts {
    yawSpeed: number;
    targetPitch: number;
    targetFov: number;
  }

  export class Viewer {
    constructor(domElement: HTMLElement, opts?: ViewerOpts);
    createScene(opts: {
      source: ImageUrlSource;
      geometry: EquirectGeometry;
      view: RectilinearView;
      pinFirstLevel?: boolean;
    }): Scene;
    switchScene(scene: Scene, opts?: Record<string, unknown>): void;
    destroyScene(scene: Scene): void;
    setIdleMovement(timeout: number, movement: Autorotate): void;
    startMovement(movement: Autorotate): void;
    stopMovement(): void;
    /** Frena la vuelta sola y vuelve a contar el tiempo para que arranque. */
    breakIdleMovement(): void;
    destroy(): void;
    /** 'viewChange' sale cada vez que se mueve la cámara de la escena actual (y al cambiar de escena). */
    addEventListener(event: 'viewChange' | 'sceneChange', listener: () => void): void;
    removeEventListener(event: 'viewChange' | 'sceneChange', listener: () => void): void;
    scene(): Scene | null;
    view(): RectilinearView | null;
  }

  export class EquirectGeometry {
    constructor(levels: Array<{ width: number; fallbackOnly?: boolean }>);
  }

  export class RectilinearView {
    constructor(params?: Partial<ViewParams>, limiter?: ViewLimiter);
    static limit: {
      traditional(maxResolution: number, maxVFov: number, maxHFov?: number): ViewLimiter;
    };
    yaw(): number;
    pitch(): number;
    fov(): number;
    setYaw(yaw: number): void;
    setPitch(pitch: number): void;
    setFov(fov: number): void;
    setParameters(params: Partial<ViewParams>): void;
    screenToCoordinates(point: { x: number; y: number }): { yaw: number; pitch: number };
  }

  export class ImageUrlSource {
    constructor(sourceFromTile: (tile: { z: number }) => { url: string; rect?: { x: number; y: number; width: number; height: number } }, opts?: Record<string, unknown>);
    static fromString(url: string, opts?: Record<string, unknown>): ImageUrlSource;
  }

  export class Scene {
    switchTo(
      opts?: {
        transitionDuration?: number;
        /** Cada cuadro del cambio, con t de 0 a 1 (por defecto, la opacidad de la escena nueva). */
        transitionUpdate?: (t: number, newScene: Scene, oldScene: Scene | null) => void;
      },
      done?: () => void
    ): void;
    hotspotContainer(): HotspotContainer;
    view(): RectilinearView;
    layer(): Layer;
    listLayers(): Layer[];
  }

  export class Layer {
    pinFirstLevel(): void;
    unpinFirstLevel(): void;
    setEffects(effects: { opacity?: number }): void;
    textureStore(): TextureStore;
    geometry(): Geometry;
  }

  // opaque tile
  type Tile = object;

  export interface Geometry {
    levelList: object[];
    levelTiles(level: object): Tile[];
  }

  export interface TextureStore {
    query(tile: Tile): { hasTexture: boolean };
    addEventListener(event: 'textureLoad' | 'textureError', listener: () => void): void;
    removeEventListener(event: 'textureLoad' | 'textureError', listener: () => void): void;
  }

  // opaque movement token passed to Viewer#setIdleMovement / #startMovement
  type Autorotate = object;

  export function autorotate(opts: AutorotateOpts): Autorotate;

  export class HotspotContainer {
    domElement(): HTMLElement;
    createHotspot(
      domElement: HTMLElement,
      position: { yaw: number; pitch: number },
      opts?: Record<string, unknown>
    ): Hotspot;
    destroyHotspot(hotspot: Hotspot): void;
  }

  export class Hotspot {
    domElement(): HTMLElement;
    destroy(): void;
    position(): { yaw: number; pitch: number };
    setPosition(coords: { yaw: number; pitch: number }): void;
  }

  const _default: {
    Viewer: typeof Viewer;
    EquirectGeometry: typeof EquirectGeometry;
    RectilinearView: typeof RectilinearView;
    ImageUrlSource: typeof ImageUrlSource;
    autorotate: typeof autorotate;
    Scene: typeof Scene;
  };

  export default _default;
}
