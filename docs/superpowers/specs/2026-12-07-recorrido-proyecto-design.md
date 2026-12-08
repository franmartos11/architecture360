# Recorrido 360° del proyecto completo — diseño

Fecha: 2026-12-07 · Estado: decisiones aprobadas en la conversación; documento pendiente de aprobación

## Intención

Hoy "Recorrido 360°" del menú del sitio público es solo el recorrido de espacios comunes (`projects.common_areas_tour`). Las 360° de las unidades viven sueltas en la ficha de cada unidad y las de amenities de cada torre en `/edificio/[id]/recorrido`. No hay un recorrido que muestre todo el proyecto.

El usuario quiere que alguien de afuera (por ejemplo, quien recibe un link por WhatsApp y nunca vio el proyecto) toque "Recorrido 360°" y recorra **todo el proyecto de corrido**: espacios comunes, amenities y unidades, sin esperas, con todo cargado o precargado.

## Decisiones del usuario

1. El recorrido incluye todo el proyecto: espacios comunes, amenities y unidades.
2. Unidades: **una por tipología** (enfoque A). Por cada tipología con 360° entra una unidad representante. El capítulo se titula con el nombre de la tipología y ofrece ir al listado de las unidades disponibles de esa tipología. Hay un ajuste opcional en el admin para cambiar la representante.
3. Navegación: **un recorrido con capítulos** (enfoque A). Una sola pantalla con una barra de capítulos. Adentro de cada capítulo siguen las flechas propias y la barra de pasos actual; al terminar uno, "Siguiente: <capítulo> →".
4. **Varias torres: un capítulo por torre.** En un proyecto con más de una torre, la misma tipología en dos torres son dos capítulos ("Studio Balcón A · Torre A" y "· Torre B"), porque cada torre puede nombrar sus plantas por su cuenta. Con una sola torre, el título no lleva la torre.
5. Aprobó el boceto completo (orden, celular, links, admin, carga rápida) con "está bien así, dale".

## Objetivos

- Un único recorrido navegable de punta a punta, armado solo con lo ya cargado, sin trabajo nuevo de carga.
- Que la primera escena aparezca rápido y que pasar a la siguiente (o al capítulo siguiente) no muestre negro.
- Links compartibles a un capítulo o escena.
- "Recorrido 360°" en el menú siempre que haya al menos un capítulo.

## No-objetivos

- Flechas dentro de la imagen entre recorridos distintos (enfoque C: se puede sumar después).
- Cambiar cómo se cargan las 360° en el admin (Ambientes y los editores de recorrido quedan como están).
- Recorridos de lotes (`unitIsLand`).

## Anti-objetivos (sería un fracaso aunque funcione)

- Que al entrar se bajen todas las panorámicas completas a la vez: es lo que pasa hoy (ver "Hallazgos").
- Que el visitante vea la misma tipología repetida.
- Que un capítulo quede inaccesible porque falta una flecha.
- Que se rompan los links existentes (`/recorrido?focus=`, `/edificio/[id]/recorrido`, `?embed=true`).

## Hallazgos del código actual (relevantes)

- `components/tour/VirtualTour.tsx` crea **todas** las escenas al montar, con `pinFirstLevel: true` y un solo nivel `EquirectGeometry([{ width: 4096 }])`. En Marzipano, `TextureStore.pin` carga la textura en el acto, así que se descargan en paralelo todas las panorámicas completas (~3 MB cada una) y la primera compite con el resto. No hay versión liviana: mientras baja, pantalla negra.
- Las imágenes salen de Supabase Storage con `cache-control: private, no-cache`. El upload firmado (`lib/signed-upload.ts`, PUT directo) no manda `cache-control`, así que cada visita las vuelve a pedir y ningún CDN las guarda.
- Los ids de nodo se repiten entre recorridos (`living` en varias unidades): un recorrido combinado tiene que darles prefijo por capítulo.
- Ya existen el modelo de minimapa (`buildMiniMap`), la barra de pasos (`TourStepper`, `buildTourSteps`) y el minimapa (`TourMiniMap`). Hoy se usan con el recorrido de una unidad.
- `Unit` tiene `modelName` (la tipología), `totalArea`, `status` y `tourData`. `ProjectNavInfo.hasTour` sale de `lib/project-content.ts` (`!!project.commonAreasTour`).
- El listado `/unidades` filtra por query string (`lib/unit-filters-url.ts`), pero no por tipología (`tipo` es otra cosa).
- En Torre I (local) hay 17 unidades con 360°, en su mayoría de 3 o 4 tipologías, y varias con las mismas panorámicas copiadas.

## Diseño

### Capítulos (armado automático)

Se agrega una función pura `buildProjectTour(project, settings)` que devuelve una lista ordenada de capítulos:

```ts
interface TourChapter {
  id: string;            // slug estable: 'espacios-comunes', 'amenities-<buildingSlug|id>', '<slug de la tipología>'
  kind: 'common' | 'amenities' | 'typology';
  title: string;         // "Espacios comunes", "Amenities · Torre A", "Studio Balcón A"
  tour: TourData;        // el recorrido original, sin prefijos
  miniMap?: MiniMapModel | null;  // solo tipologías, si la unidad lo tiene
  typology?: { modelName: string; unitId: string; buildingId: string; available: number; unitsHref: string };
}
```

- **Orden:** 1) Espacios comunes (`project.commonAreasTour`); 2) Amenities de cada torre con `amenitiesTour`, en el orden de las torres; 3) tipologías, de menor a mayor `totalArea` de su representante.
- **Tipologías:** agrupar las unidades con recorrido (`tourData` con nodos) por torre + `modelName` normalizado (trim y minúsculas para agrupar; se muestra el original).
  - **Clave de tipología:** `<buildingId>:<modelName normalizado>`.
  - **Id de capítulo:** `<slug de la torre o id>-<slug de la tipología>` si el proyecto tiene más de una torre, o `<slug de la tipología>` si tiene una sola.
  - **Título:** "Studio Balcón A · Torre A" si hay más de una torre; si hay una sola, sin la torre.
  - Una unidad sin `modelName` es su propio grupo, titulado con su código.
  - Se excluyen los lotes.
  - El orden por superficie es global, mezclando torres. En empate, va el orden de las torres.
- **Representante por defecto:** la de recorrido más completo: primero minimapa listo (`minimapReadiness(...).ready`), después más nodos. En empate, piso más bajo y después código.
- **Disponibilidad:** si el proyecto muestra estado de venta, las tipologías sin ninguna unidad disponible no entran. `available` = unidades de esa tipología **en esa torre** con estado disponible (las que tengan o no 360°).
- **Ajustes del admin:** ver "Admin". Un capítulo oculto no entra. Una representante elegida reemplaza a la de por defecto si todavía existe y tiene recorrido; si no, vuelve la de por defecto.
- Capítulos vacíos (sin nodos) no entran.

### Pantalla pública `/recorrido`

- Reemplaza a la actual. Si no hay capítulos, devuelve 404 como hoy cuando no hay recorrido.
- **Arriba:** la barra de capítulos.
  - Desde `md` es una fila de pills con scroll horizontal y el actual marcado.
  - En el celular es un selector compacto ("Capítulo 2 de 6 · Amenities · Torre A ▾").
- **Adentro del capítulo:** el visor de siempre, con sus flechas, `TourStepper` y, en tipologías, `TourMiniMap` si hay modelo.
- **Abajo:**
  - En tipologías, "Studio Balcón A · 6 disponibles" y "Ver unidades" (al listado filtrado por esa tipología).
  - Cuando el visitante está en la última vista del orden de pasos del capítulo (`buildTourSteps(...).order`), aparece "Siguiente: <título> →".
  - En el último capítulo no hay "Siguiente". Aparece la llamada a contacto que ya use el sitio, si `showLeads`.
- **Cambio de capítulo:** fundido corto en el mismo visor, sin recargar la página.
- **URL:** `?capitulo=<id>&escena=<nodeId>`. Se actualiza con `replaceState` al moverse, para que cualquier momento se pueda compartir.
  - `?focus=<nodeId>` viejo sigue andando: busca el nodo en Espacios comunes.
  - **`?embed=true` muestra un solo capítulo, como hoy** (decisión propia). Es la vista previa de un amenity dentro de otra página (`AmenitiesTab` la mete en un iframe), así que va sin barra de capítulos, sin "Siguiente" y sin llamada a contacto. El capítulo sale de `capitulo`, o del nodo de `focus` (o `escena`).
  - **Capítulo inexistente** (por ejemplo, una tipología que se vendió entera): abre el primer capítulo, sin error.
  - **Capítulo oculto en el admin:** solo se saca de la barra y del orden del recorrido completo. Un link directo (botones "Recorrer en 360°" de amenities, `?capitulo=`, `?focus=`, `/edificio/[id]/recorrido`) lo sigue abriendo, como capítulo suelto, sin barra (decisión propia; así ocultar nunca rompe un botón del sitio).
- **Rutas viejas:**
  - `/edificio/[id]/recorrido` redirige a `/recorrido?capitulo=amenities-…` (conserva `focus` como `escena`).
  - Si la torre no tiene recorrido de amenities, 404 como hoy.
- **Sol:** el indicador de sol sigue funcionando con la orientación de cada capítulo:
  - Espacios comunes usa la del proyecto.
  - Amenities usa la de su torre.
  - Las tipologías usan la de su unidad representante (`Unit.orientationDegrees`), como ya hace la ficha de la unidad (`Tour360Tab`).
- **Analítica:** `track('tour')` una vez al entrar. Si el tracker lo admite sin cambios de esquema, también un evento por capítulo visto; si no, queda para después.

### Menú y portada

- `content.tour` (y por lo tanto `hasTour` del menú) pasa a ser "hay al menos un capítulo".
- `explore.tourImage` y `explore.tourDetail` usan el primer capítulo. El detalle dice cuántos capítulos hay ("6 capítulos" / i18n).
- `AboutSection` y `MasterplanCtaSection` usan la misma condición.

### Visor: carga rápida

- **Dos niveles por panorámica:**
  - nivel 0, una versión liviana de unos 1024 px de ancho;
  - nivel 1, la completa.
  - Marzipano admite un `ImageUrlSource` con URL por nivel.
  - `pinFirstLevel` fija solo la liviana: al entrar se precargan todas las livianas (unos 100 KB cada una) y la completa se baja recién al mostrar la escena.
- **Orden de prioridad:**
  - la completa de la escena actual;
  - después las completas de las escenas vecinas (destinos de sus flechas, la siguiente en el orden de pasos y la primera del capítulo siguiente), con un tope de 3 a la vez;
  - el resto, nunca hasta que se visiten.
- **Escenas por capítulo:**
  - Las escenas del capítulo actual se crean al entrar a él, con ids con prefijo (`<capítulo>::<nodeId>`); las flechas apuntan a ids con el mismo prefijo.
  - Al entrar se crean las escenas de todos los capítulos con solo la liviana fijada, para que cambiar de capítulo no muestre negro.
  - Si medir muestra que crear 100+ escenas cuesta demasiado, se crean de a capítulo, el actual y el siguiente. **Decide el builder, midiendo.**
- **Versión liviana** (decisión propia: no depender de la cuota de imágenes de Vercel, que no se sabe qué plan tiene):
  - Se genera al subir. El navegador ya prepara cada panorámica (`lib/panorama.ts`); ahí también se arma una JPEG de 1024 × 512 a calidad ~0,6 y se sube junto a la completa.
  - La URL queda en un campo nuevo, `TourNode.previewUrl?: string`. Viaja en el jsonb de `tour_data` / `common_areas_tour` / `amenities_tour`, así que no hace falta SQL.
  - Hay que tocar todos los lugares que crean nodos desde una subida: `TourEditor` (simple y en lote), `lib/unit-room-views` (`attachViewToRoom` con `url`, `addLooseNode`) y la subida por nombre de Ambientes.
  - "Cambiar imagen" también regenera la liviana.
  - **Panorámicas ya subidas:** un script que genera las livianas y completa `previewUrl` en los recorridos. Solo completa lo que falta, nunca pisa. **El usuario lo corre:** son escrituras a prod.
  - **Sin liviana:** el nodo funciona igual, con un solo nivel como hoy, pero sin fijarlo al entrar (respeta el orden de prioridad).
- **Guardado en el navegador:**
  - En uploads nuevos, completa y liviana, el PUT firmado manda `cache-control: public, max-age=31536000, immutable`. Los nombres llevan timestamp y no se reusan.
  - Para las ya subidas, el mismo script puede re-subirlas con ese header. Corre solo con el OK del usuario.
- El cambio de dos niveles y prioridad vale para **todos** los usos públicos del visor (ficha de unidad, comparador, recorrido), no solo el nuevo.
- El editor del admin usa el visor para vista previa; puede quedar con un nivel si complica.

### Listado filtrado por tipología

- Nuevo filtro `modelo=<modelName>` en `lib/unit-filters-url.ts` y `UnitsListView`. Con más de una torre, "Ver unidades" lo combina con el filtro `edificio` que ya existe.
- El listado muestra un chip removible "Studio Balcón A ✕".
- Es aditivo: no cambia los filtros existentes.

### Admin

En Inmersivo → Recorrido (`app/admin/(authenticated)/(project)/proyecto/recorrido/page.tsx`), debajo del editor de espacios comunes, una sección **"Recorrido del proyecto"**:

- La lista de capítulos tal como los arma `buildProjectTour`, en orden, con miniatura, título y cantidad de vistas.
- Por capítulo, un interruptor **Mostrar / Oculto**.
- Por tipología, un selector **"Unidad que se muestra"** con las unidades de esa tipología que tienen recorrido. La primera opción es "Automática (<código>)".
- Un link "Ver recorrido" al público.
- Se guarda solo, como el resto del admin.
- Es la única pieza con datos nuevos: una columna jsonb `projects.project_tour_settings`:

  ```ts
  { hidden?: string[]; representatives?: Record<string, string> }
  ```

  - `hidden` lleva ids de capítulo.
  - `representatives` va de la clave de la tipología (`<buildingId>:<modelName normalizado>`) al `unitId`.
  - Es `null` por defecto (todo automático).
  - **El SQL (`ALTER TABLE … ADD COLUMN … jsonb`) se le pasa al usuario para que lo corra en prod.** No se corre desde acá.

## Restricciones

- Next.js 16, React 19, TS, Tailwind v4, Marzipano, vitest + RTL, pnpm.
- i18n: todo texto público nuevo va por `lib/i18n/messages` (es y los idiomas que ya existan). El copy en español es rioplatense con voseo.
- La caché pública de páginas del proyecto (tag `project:<slug>`) tiene que invalidarse cuando cambian los ajustes del recorrido, como el resto del admin.
- Escrituras a prod (SQL, re-subida de imágenes): se pasan al usuario.
- No romper `?embed=true`, `?focus=`, `/edificio/[id]/recorrido`.

## Enfoques considerados

**Qué unidades entran**
- **A. Una por tipología (elegido):** corto, sin repetidos, se mantiene solo.
- B. Todas, agrupadas por piso: largo y repetitivo.
- C. Elegidas a mano: un paso más de carga y fácil de olvidar.

Quedó A, con un ajuste opcional de la representante.

**Cómo se navega entre partes**
- **A. Capítulos en una sola pantalla (elegido):** de corrido, armado solo.
- B. Portada con tarjetas: no es de corrido y recarga en cada entrada.
- C. Flechas a mano entre recorridos: lo más inmersivo, pero requiere un editor nuevo y mucho trabajo de carga; se puede sumar encima de A.

## Lo que queda al builder

- Cómo partir el visor: un `ProjectTour` nuevo que envuelve a un `VirtualTour` extendido, o un visor nuevo que reutilice sus partes.
- Crear las escenas todas al inicio o de a capítulo (midiendo).
- Diseño visual fino de la barra de capítulos, siguiendo el estilo del visor actual (`glass`, acento `#C0562F`).
