# Transiciones entre vistas 360°, panorámicas livianas y precarga del recorrido — diseño

Fecha: 2026-12-15 · Etapa 1 de 2 (la etapa 2, clips renderizados en D5 por flecha, se diseña aparte).

## Por qué

El usuario saca las panorámicas en D5 Render. Ahí, al pasar de una escena a otra, la cámara vuela por el modelo 3D y uno se siente adentro. En nuestro visor el cambio es un fundido de 1 s que además **espera** a que la panorámica nítida esté en la GPU (`components/tour/scene-ready.ts`). Mientras tanto la vista queda quieta y, si tarda más de 300 ms, aparece «Cargando 360°». Las dos cosas que más lo sacan de la inmersión, en su orden:

1. El cartel de carga.
2. El salto entre escenas: un corte, sin sensación de moverse, y se llega mirando para cualquier lado.

El usuario quiere además que **todas** las panorámicas se vayan bajando de fondo y queden guardadas, para que las transiciones no se traben y saltar a un nodo lejano sea inmediato.

### Lo que se midió (2026-12-15)

La causa principal de la espera es el peso. Las panorámicas se suben sin comprimir: `preparePanorama` solo re-encodea si pasan de 8192 px o de 15 MB.

| Proyecto | Panorámicas | Total | Promedio | Formato |
|---|---|---|---|---|
| duplex-rincones-de-manantiales-2 (demo de la landing) | 47 | 538 MB | 11,4 MB | PNG 6144×3072 de D5 |
| torre-i | 43 | 99 MB | 2,3 MB | JPEG ~2900×1440 (algunas PNG), `no-cache` |
| duplex-rincones-de-manantiales | 10 | 24 MB | 2,4 MB | |
| vivienda-unifamiliar-en-canales-de-plottier | 6 | 17,5 MB | 2,9 MB | |

Prueba con una PNG del demo (12,0 MB), misma resolución, con sharp (mozjpeg):

- JPEG q90: **0,66 MB**
- JPEG q85: 0,44 MB
- WebP q90: 0,36 MB

En un recorte 1:1 de una zona oscura, que es donde se notan los defectos, no hubo diferencia visible entre la PNG y JPEG q90. Con JPEG q90, el demo entero pasaría de 538 MB a unos 30 MB.

## Objetivos

- **Panorámicas livianas sin perder nitidez:** JPEG calidad 90, misma resolución. Para las nuevas al subirlas; para las ya subidas, con un script de una sola vez.
- **Precarga de todo el recorrido** de fondo, en orden de cercanía, guardada en la caché del navegador.
- Al tocar una flecha, el movimiento **empieza en el acto**: la cámara gira hacia la flecha y avanza mientras se funde a la escena nueva, que se abre mirando hacia donde se iba.
- **Saltos a nodos lejanos que se sienten como caminar:** si el destino está a 2–3 flechas en la misma planta, la cámara pasa rápido por las vistas intermedias.
- «Cargando 360°» pasa a ser la excepción (conexión muy lenta), no algo de todos los días.

## No objetivos

- Vuelo real por el modelo 3D (Matterport, proyectar fotos sobre geometría). Descartado.
- Clips de video por flecha: etapa 2.
- Service worker o Cache Storage propio: alcanza la caché HTTP. Las subidas nuevas y las migradas van con `max-age=31536000`.
- Pasar por el plano en los saltos lejanos (la vista se aleja al plano, el punto viaja, se entra al destino). Se consideró y se eligió caminar por las intermedias.
- WebP: pesa la mitad que JPEG q90, pero JPEG q90 ya resuelve el problema y es lo que ya usa el resto del sitio. Se puede revisar después.
- Achicar la resolución de las panorámicas.

## Anti-objetivos (sería un fracaso aunque funcione)

- Que se note la compresión: bandas en degradés oscuros o bordes sucios. Fue el motivo para esperar la nítida (ver memoria «calidad de imágenes»).
- Que el movimiento termine y la escena nueva **quede pixelada quieta**. Fue justamente lo que llevó a sacar las livianas (ver `scene-ready.ts`).
- Que el movimiento se trabe a la mitad esperando la imagen.
- Marear: giros bruscos de 180°, zoom exagerado, recorridos largos que el usuario tenga que «esperar».
- Que la precarga dispare el egress sin control. El proyecto está en Pro (el Free ya se pasó una vez y dejó el sitio caído), pero lo que excede lo incluido se paga. Precargar todo es razonable **porque** las panorámicas pasan a pesar ~0,7 MB: unos 30 MB por visita completa del demo.
- Que la migración rompa un recorrido: una URL vieja que quede apuntando a un archivo borrado.

## Enfoques considerados

**Transición.**

| | Qué es | A favor | En contra |
|---|---|---|---|
| A. Clip de D5 por flecha | Video corto del trayecto, renderizado en D5 | Es exactamente la sensación de D5 | Un render por pasaje y por sentido; solo sirve en proyectos de D5 |
| B. Movimiento simulado | Girar hacia la flecha, avanzar, fundir, abrir la nueva mirando hacia donde se iba | Anda ya en todos los proyectos, también con fotos reales, sin cargar nada | Se siente «avanzar», no volar por el modelo |
| **C. B de base + A donde haya clip** | **Elegido por el usuario** | B mejora todo hoy y A suma el efecto D5 donde valga la pena | Dos etapas |

**Salto a un nodo lejano.**

| | Qué es | Elegido |
|---|---|---|
| A. Directo | Avance recto, fundido y apertura en el destino | Sí, como respaldo |
| **B. Caminar por las intermedias** | Pasar rápido por las vistas del camino (2–3 flechas, misma planta), como Street View | **Sí, el principal** |
| C. Pasar por el plano | Alejarse al plano, el punto viaja, entrar al destino | No: saca de la foto y es lo más trabajoso |

## 1. Panorámicas livianas

### Al subir (`lib/panorama.ts` → `preparePanorama`)

- Toda panorámica que no sea JPEG (PNG, WebP, y la PNG que sale del recorte estéreo) se re-encodea a **JPEG calidad 0,90**, a la misma resolución (sigue el tope de 8192 px). Hoy solo se re-encodea por tamaño, y a 0,85.
- Una JPEG se re-encodea solo si el resultado pesa **≤ 70 %** de la original. Si no, se sube la original, para no perder calidad por re-encodear de más.
- Si el navegador no puede (el canvas falla, por ejemplo en iOS con más de 16,7 Mpx), se sube la original como hoy. Las panorámicas se suben casi siempre desde escritorio.
- La liviana (`makePanoramaPreview`) se arma desde el archivo ya preparado, como hoy.

### Las ya subidas: script de una sola vez

Se extiende `scripts/backfill-panorama-previews.ts`, o se hace uno hermano con el mismo patrón, para que en la misma pasada:

1. Recorra las mismas columnas: `projects.common_areas_tour`, `buildings.amenities_tour`, `units.tour_data`, más `units.tour_image_url` (panorámica suelta legada) y `floors.view_panorama` (360 por piso, también en la carpeta `tours`). *(decisión de Claude)*
2. Por cada URL de panorámica completa: la baje, la pase a JPEG q90 con sharp (mozjpeg) a la misma resolución y aplique la misma regla del 70 %. Si no conviene re-encodear y el archivo no tiene caché de un año (las JPEG de torre-i van con `no-cache`), se copia igual tal cual, como el `--recache` de hoy, para que la caché del navegador funcione entre visitas *(decisión de Claude)*. La suba a una **ruta nueva** (`.jpg`) con `max-age=31536000` y reemplace la URL **en todos los lugares donde aparezca**. Una misma URL puede estar en varias unidades por las copias entre unidades, así que el mapeo URL vieja → nueva es global, no por fila.
3. Si al nodo le falta la liviana, la genere en la misma pasada (lo que ya hace el backfill).
4. Corra de prueba por defecto (lista qué haría y cuánto ahorra) y escriba solo con `--apply`. Escribe en producción: **lo corre el usuario**.
5. **No borre los archivos viejos en la misma pasada.** Las páginas públicas tienen caché (1 h, tag `project:slug`) y seguirían pidiendo la URL vieja. El borrado va aparte (`--delete-old`), para correr después: borra solo las URLs viejas que ya no aparezcan en **ninguna columna con URLs** de la base, con la misma lista que usa `lib/supabase/delete-project-storage.ts`, no solo las columnas migradas. *(decisión de Claude)*

Costo de una vez: bajar ~680 MB de Storage (egress) y liberar unos 600 MB de almacenamiento tras el borrado.

## 2. Precarga de fondo

Una cola única **por página** (módulo compartido, no una por visor), de a **una descarga por vez**, que se reordena cada vez que cambia la escena actual:

1. **Completas de las vecinas:** destinos de las flechas y la siguiente en el orden de pasos (puede ser la primera del capítulo siguiente), tope 3. Es lo que ya hace `neighborImageUrls`. La precarga suelta que hoy hace `ProjectTour` del capítulo siguiente pasa a este tramo y se borra.
2. **Livianas de todo el recorrido,** las más cercanas primero.
3. **Completas de todo el recorrido** (todos los capítulos), las más cercanas primero. Cercanía: primero el capítulo actual por saltos de flecha, después el orden de pasos, y después los demás capítulos en el orden del recorrido.

Reglas:

- Mientras hay una transición en curso, la cola **se pausa**, para no competir con la imagen que se está esperando.
- La precarga completa arranca **desde el inicio**, sin esperar señales de interés ni topes por tamaño: Supabase está en plan **Pro** (confirmado por el usuario el 2026-12-15).
- Con `navigator.connection.saveData` activo, solo los tramos 1 y 2.
- Si hay varios visores (el comparador), manda el último con el que se interactuó. Al desmontarse un visor, sus pedidos salen de la cola.
- Las descargas usan `Image` con `crossOrigin = 'anonymous'`, igual que hoy, para que Marzipano reuse la caché del navegador.
- «Lista» en el visor sigue siendo lo que dice `whenSceneReady` (textura en GPU). La precarga solo llena la caché HTTP.
- Las constantes (tope de vecinas, saltos, duraciones) van juntas y con nombre.

## 3. Transición entre vistas vecinas

Al tocar una flecha de la escena actual (S) hacia la escena destino (T):

> **Rehecho 2026-12-16 tras dos pruebas del usuario («muy brusca», «debe sentirse premium… parece mal hecho por los tiempos»).** El análisis cuadro a cuadro mostró: giro con pico de 575°/s (latigazo); escena nueva quieta (el límite de 100° horizontal del visor recortaba el "entrar más abierta"); tres movimientos encadenados con relojes distintos; doble exposición de 400 ms con la cámara frenando; flechas flotando durante el movimiento. Ahora es **un solo movimiento de cámara** calculado por cuadro (`components/tour/flight.ts`):

1. **Un solo reloj.** El giro (si la flecha está a más de 8°) dura `350 + 750·(ángulo/180°)` ms con velocidad trapezoidal (acelera suave, crucero, frena suave): pico ~250°/s a 180°. El avance (1 s; +650 ms por cada paso extra de una caminata) arranca cuando el giro va por el 45 %, así el corte llega con el giro casi terminado y se ve hacia dónde se va.
2. **Una sola cámara.** La escena que entra gira junto con la que se va (lo que falta girar se aplica a las dos). El pitch va solo un 30 % hacia el de la flecha.
3. **Todo hacia adelante.** Las dos escenas se acercan a la misma velocidad (fov ×1/1,5 por paso en escala logarítmica); la que entra viene más abierta y aterriza exactamente en su fov de reposo tal como lo deja el límite normal del visor. Durante el vuelo el límite se abre (hasta 140°) para eso.
4. **Corte corto en el pico de velocidad.** La opacidad de la nueva sube entre el 25 % y el 75 % del avance del paso (≈140 ms de doble exposición real), donde el movimiento lo disimula.
5. **Flechas.** Se apagan al arrancar (150 ms) y se prenden al aterrizar (350 ms); en las intermedias de una caminata no aparecen.
6. **Si al llegar al corte T no está lista:**
   - **Con liviana** (`node.previewUrl`): entra la liviana en el mismo vuelo, y un leve desenfoque sobre el lienzo (CSS `filter: blur()` sobre el canvas, no sobre los hotspots). Cuando llega la nítida, se reemplaza con un fundido corto (~300 ms) y se quita el desenfoque. Las flechas de T se muestran recién con la nítida.
     La nítida la reemplaza al aterrizar (o cuando llegue), con el mismo encuadre.
   - **Sin liviana:** S frena suave (sin corte de velocidad) y sigue avanzando apenas; cuando T llega arranca un vuelo nuevo desde ahí. Si la espera vence (20 s), se muestra igual.
   - En los dos casos, «Cargando 360°» aparece solo si pasan **~2,5 s** desde el toque sin la nítida (hoy son 300 ms).
7. **Interrupciones.** Igual que hoy, gana el último pedido: se cancela lo pendiente y el nuevo movimiento arranca desde la vista actual.

### Hacia dónde se mira al llegar

En orden de prioridad:

1. `hotspot.targetYaw`/`targetPitch` si el admin los cargó (como hoy).
2. Si S y T tienen dirección calibrada (`planPoint.heading`, en grados horario desde arriba del plano, para yaw = 0) **y están sobre el mismo plano** (mismo capítulo y misma planta, `roomLevel`): rumbo del viaje = `heading(S) + yawDeg(flecha)`, y yaw de llegada = `rumbo − heading(T)`, en radianes y normalizado. *Entre plantas o capítulos no se aplica: cada plano tiene su propio «arriba» (decisión de Claude).*
3. Si no, y T tiene la flecha de vuelta a S: de espaldas a ella (`yaw(flecha de vuelta) + 180°`). 258 de las 283 flechas cargadas tienen vuelta *(agregado tras la prueba del usuario)*.
4. Si no, el `initialView` de T (como hoy).

## 4. Saltos a nodos lejanos (minimapa, barra de pasos, capítulos, `controlRef.goTo`)

> **Cambiado 2026-12-17 por el usuario:** la caminata por las vistas intermedias «queda mal»; se eliminó.

- **Vecina (hay flecha directa desde la vista actual):** el vuelo de la sección 3, igual que tocando la flecha.
- **Cualquier otro salto** (más de una vista de distancia, sin camino, otra planta u otro capítulo): el cambio simple de antes, sin vuelo ni liviana: espera la nítida y hace un fundido de 1 s. «Cargando 360°» sigue apareciendo recién a los 2,5 s.

## 5. Movimiento reducido

Con `prefers-reduced-motion: reduce` no hay giro, zoom, desenfoque ni caminata: queda el fundido de hoy, que espera la nítida sin pasar por la liviana. El cartel aparece a los 2,5 s. *(decisión de Claude)*

## Restricciones

- Marzipano es el visor y se queda. Todo el recorrido del proyecto vive en un solo visor con escenas `capitulo::nodo` (ver `ProjectTour`/`mergeChapterTours`). La transición entre capítulos es la misma que entre nodos.
- La liviana como nivel `fallbackOnly` de la misma geometría hacía que algunos visores no pidieran nunca la completa. La liviana tiene que ser una **capa o escena aparte**, que se descarta al llegar la nítida.
- Hay que respetar la lección de `scene-ready.ts`: no soltar el pin de una escena antes de que se haya dibujado.
- Todos los visores que usan `VirtualTour` (ficha de unidad, recorrido del proyecto, comparador, admin de calibración) heredan el comportamiento. En el admin, la calibración de dirección no tiene que verse afectada.
- Sin SQL ni cambios de esquema. Los cambios de URL son datos dentro de columnas jsonb y texto ya existentes, y los hace el script.
- Dev y prod comparten Supabase. Las pruebas en el navegador gastan egress real, y nada de pruebas que escriban (memorias «admin inline autosave» y «egress»).

## Pendiente del usuario (no bloquea el código)

- Correr el script de prueba, después `--apply`, y más tarde `--delete-old`.
- Calibrar la dirección de las vistas en Ambientes → «Vistas 360° en el plano». Sin calibrar, al llegar se mira según el `initialView`.

## Queda en manos de quien lo construya

- Duraciones y curvas exactas: los números de arriba son el punto de partida y se ajustan mirándolo.
- Cómo se implementa la capa liviana temporal en Marzipano (escena extra o segunda capa).
- Cómo se anima la vista (bucle propio con `requestAnimationFrame` o las transiciones de Marzipano), siempre que se pueda cancelar.
- Si el script de migración extiende el backfill o es uno hermano.
- Tests: unitarios para la parte pura (yaw de llegada, camino BFS por planta, armado y orden de la cola, regla del 70 %, mapeo global de URLs), como `panorama-levels.test.ts` y `scene-ready.test.ts`.

## 5. Interruptor por proyecto (2026-12-17)

Configuración → «Cómo se muestra el sitio» → «Transiciones animadas en el 360°». Se guarda en `projects.site_display.tourTransitions` (jsonb, sin SQL); sin guardar = prendidas (`resolveSiteDisplay`). El layout público lo pasa por `TourTransitionsProvider` (lib/tour-transitions-context.tsx) y VirtualTour lo trata como movimiento reducido: todo cambio espera la nítida y hace el fundido de 1 s, sin vuelo ni liviana. Sin proveedor (editor del admin) quedan prendidas.
