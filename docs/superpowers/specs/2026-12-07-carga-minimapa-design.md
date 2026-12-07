# Carga del minimapa en un solo lugar — diseño

Fecha: 2026-12-07 · Estado: borrador para aprobar (revisado por un lector-constructor)

## Para qué

El minimapa del visor 360° de la unidad (ver `components/tour/TourMiniMap.tsx`, diseño D) necesita cuatro cosas cargadas en el admin:

1. el plano de ambientes de cada planta;
2. los ambientes delimitados sobre ese plano;
3. cada ambiente vinculado a su panorámica 360° (`Room.tourNodeId`, o nodos extra con `roomId`/`roomLevel`);
4. opcional: dónde se sacó cada vista y hacia dónde mira (`TourNode.planPoint {x, y, heading}`).

Hoy eso se reparte en dos lugares que no se conocen: "Ambientes, fotos y 360°" y "Recorrido 360°". Lo que se sube en Recorrido queda sin ambiente y el minimapa no aparece, sin ningún aviso (pasó con el Duplex Modelo A, que hubo que arreglar por SQL).

Lo que pidió el usuario: **un solo lugar**. Estás delimitando un ambiente y desde ese mismo ambiente le cargás sus 360°. También pidió resolver lo relacionado: el vínculo escondido, la falta de estado visible y el bloque separado para ubicar las vistas.

## Objetivos

- La página **Ambientes** (componente `UnitRoomsEditor`) es el único lugar donde se suben las panorámicas de una unidad.
- Al elegir un ambiente, se abre a la derecha del plano su panel con todo lo suyo: nombre, forma, fotos y vistas 360°. Cada vista se ubica y orienta **sobre el mismo plano**, sin un bloque aparte.
- Se ve el estado: qué le falta a cada ambiente y si la unidad ya tiene minimapa.
- Lo ya cargado en otro lado se puede rescatar: una bandeja de "panorámicas sin ambiente" para asignarlas a su ambiente.
- El estado del menú lateral de la unidad dice la verdad.

## No-objetivos

- El flujo guiado de casas (`components/admin/guided/CasaFlow.tsx`). Tiene diseño propio y queda para una segunda etapa.
- Los recorridos de áreas comunes del proyecto y del edificio (`proyecto/recorrido`, `edificios/[id]/recorrido`). Siguen como están, con su `TourEditor` completo.
- Cambios al visor público o al minimapa.
- Cambios de datos: sin SQL. Todo vive en `rooms`, `levels` y `tour_data` (jsonb), como hoy.
- Unir las plantas de un dúplex en una sola vista. Siguen en pestañas.

## Anti-objetivos (fallaría aunque ande)

- Perder o pisar algo cargado a mano. Asignar, rescatar o copiar completa lo que falta y nunca reemplaza: una panorámica asignada a un ambiente que ya tiene principal entra como vista extra.
- Que alguien no encuentre dónde subir las 360° de una unidad porque se sacaron de "Recorrido 360°" sin dejar un camino.
- Que la pantalla quede más cargada que hoy: el panel muestra solo el ambiente elegido.

## Enfoques considerados

- **A. Rehacer Ambientes como el lugar único (elegido).** Plano a la izquierda y panel del ambiente a la derecha; ubicar vistas en el mismo plano; estado y bandeja de panorámicas sueltas. "Recorrido 360°" queda solo para lo avanzado (flechas, puntos de información, vista inicial).
- **B. Un editor que haga todo, incluidas las flechas y los puntos dentro del 360.** Es un único lugar de verdad, pero mezcla armar la unidad con decorar el recorrido en una pantalla muy cargada. Es mucho más trabajo y más riesgo. Descartado.
- **C. Arreglos mínimos sin cambiar la pantalla** (bandeja, estado, subir el bloque de ubicar). Siguen siendo dos lugares, que es lo que el usuario no quiere. Descartado.

## Diseño

### 1. Página Ambientes (`UnitRoomsEditor`)

Arriba, de izquierda a derecha:

- el título;
- un **resumen de estado**: "Minimapa listo" o "Falta para el minimapa: …" con lo que falte (plano, ambientes sin forma, ambientes sin 360°);
- el link a "Recorrido 360° (avanzado)".

Debajo quedan el selector de planta (si hay más de una), "Copiar diseño de otra unidad" y el uploader del plano, como hoy.

Cuerpo en dos columnas (`lg:grid-cols-[1fr_360px]`):

```
┌──────────── Plano (Planta baja | Planta alta) ────────────┐ ┌─ Cocina ───────────────────┐
│ [Rectángulo | Forma libre]          (modo: dibujar forma) │ │ Nombre [Cocina      ]       │
│                                                           │ │ Forma  ✓ delimitada [Rehacer]│
│   [Living]      [Cocina ●▲]                               │ │ Fotos  2 [+]                │
│                                                           │ │ Vistas 360°                 │
│   [Baño]        [Dormitorio]                              │ │  ● Vista 1 · Mesa  ✓ ubicada│
│                                                           │ │  ● Vista 2  ⚠ tocá el plano │
└───────────────────────────────────────────────────────────┘ │  [vista previa + girar cono]│
 Living ✓  Cocina ✓  Baño ⚠ sin 360°  Dormitorio ⚠ sin forma   │  [+ subir otra 360°]        │
 [Soltar fotos por nombre] [Soltar 360° por nombre]            └─────────────────────────────┘
 Panorámicas sin ambiente (2): [mini] living2.jpg → [Asignar a…]
```

- **Lista de ambientes**: chips o filas compactas debajo del plano, con el color de su forma y su estado. Los estados son ✓, "sin forma", "sin 360°" y "vista sin ubicar". Tocar un chip, o tocar su forma en el plano, lo elige. Debajo de la lista van "+ Agregar ambiente", "Sugerir ambientes desde ficha" y las dos zonas de carga masiva por nombre, que siguen como hoy.
- **Panel del ambiente elegido** (columna derecha). Sin ambiente elegido, muestra una ayuda corta y el estado general.
  - **Nombre** (autoguardado al salir del campo, como hoy).
  - **Forma**: el estado y los botones Vaciar y Guardar forma. Mientras el panel está en "Forma", el plano dibuja la forma de ese ambiente, igual que hoy.
  - **Fotos**: la principal y las extra, con los uploaders actuales.
  - **Vistas 360°**: la lista de vistas del ambiente (principal más extras, `roomViewNodes`). Cada una tiene su nombre corto editable, su estado (ubicada, sin dirección, sin ubicar) y Quitar. Abajo va "+ Subir 360°": la primera vista que se sube queda como principal (`tourNodeId`) y las siguientes como extras.
- **Ubicar y orientar en el mismo plano**. Al elegir una vista en el panel, el plano pasa a modo "ubicar vista": muestra los puntos y conos de las vistas de la planta, y un toque en el plano pone el punto de la vista elegida. En el panel aparecen la vista previa 360° y el control del cono: el slider, ±15° y la rotación del cono con la cámara de la vista previa. Es lo que hoy hace `TourNodePlacer`, con su lógica de guardado (debounce de giro y flush al desmontar). Volver a "Forma" o elegir otro ambiente sale del modo. Al subir una vista nueva queda elegida y en modo ubicar, con el aviso "Tocá el plano donde se sacó".
- **Subir 360° a un ambiente que ya tiene principal**: toda carga que *asigna* (bulk por nombre, lista "sin coincidencia", bandeja) entra como vista extra y nunca reemplaza la principal. Hoy `applyRoomAssignments('tours')` le pisa el `imageUrl` a la principal: eso cambia. Reemplazar la imagen de una vista es una acción explícita del uploader de esa vista en el panel (cambiar o quitar su imagen), no un efecto de una carga masiva.
- **Quitar una vista**: no borra el nodo, lo desvincula y lo manda a la bandeja. Así nunca se pierde una panorámica ni quedan flechas rotas sin querer.
  - Si se quita la principal y hay extras, la primera extra pasa a principal: `tourNodeId` toma su id, se le sacan `roomId` y `roomLevel`, y su nombre pasa a ser el del ambiente.
  - Si se quita la principal y no hay extras, el ambiente queda sin 360°.
  - Borrar de verdad se hace desde la bandeja, con "Borrar" y confirmación, que avisa si otras escenas tienen flechas hacia esa.
- **Bandeja "Panorámicas sin ambiente"**: los nodos de `tour_data` que no son principal de ningún ambiente ni tienen `roomId` de un ambiente existente en ninguna planta. Cada uno se muestra con miniatura, nombre y "Asignar a…" (select con los ambientes de la planta activa).
  - Si el ambiente no tiene principal, el nodo pasa a ser su principal (`room.tourNodeId = node.id`).
  - Si ya tiene, entra como vista extra (`node.roomId = room.id`, `node.roomLevel = planta`, `viewLabel` "Vista N").
  - El nodo nunca se borra ni se reemplaza. También se puede arrastrar la miniatura a un chip de ambiente. La bandeja tiene además "+ Subir 360° sin ambiente", para un local, una oficina o un espacio único sin ambientes delimitados. Si la unidad no tiene ambientes, la bandeja se muestra igual, así siempre hay dónde subir una 360°.
- El vínculo "— o vincular a un nodo ya cargado —" desaparece: lo reemplaza la bandeja.
- **Bloque de ubicar aparte**: desaparece. `TourNodePlacer` se desarma en dos piezas reutilizables: la capa de puntos y conos sobre el plano, y el panel de vista previa más el control del cono.

### 2. "Recorrido 360°" de la unidad pasa a ser solo lo avanzado

- En la página `unidades/[unitId]/tour` y en la pestaña "Hotspots 360°" de la página Ambientes (`ambientes/page.tsx`, que hoy monta un `TourEditor` completo), el editor se usa en un modo nuevo, `unitExtrasOnly`, sin subir panorámicas, sin agregar escenas y sin borrarlas. Las escenas son las mismas que se cargan en Ambientes. Sigue permitiendo flechas entre escenas, puntos de información, escena inicial y vista inicial.
- Arriba va un aviso con link: "Las panorámicas se suben en Ambientes, cada una en su ambiente."
- En `FloorUnitsEditor`, la sección "Creá tu recorrido" deja de montar el `TourEditor` y pasa a un resumen ("N vistas 360° · minimapa listo / falta…") con un link a Ambientes de esa unidad y otro a Recorrido (avanzado).
- Los `TourEditor` del proyecto y del edificio no cambian: el modo es opcional y por defecto hace lo de hoy.

### 3. Estado en el menú de la unidad

`components/admin/unit-groups/registry.ts`, grupo `ambientes`:

- `empty` sin ambientes;
- `complete` si cada planta con ambientes tiene plano, y cada ambiente tiene forma y al menos una vista 360° vinculada;
- `partial` en otro caso.

La lógica de "qué le falta" vive en una función pura nueva, por ejemplo `minimapReadiness(unit, tour)` en `lib/tour-minimap.ts`. Devuelve por planta y por ambiente qué falta, y si el minimapa se va a ver; esto último es `buildMiniMap(...) != null` con al menos un ambiente con marcador. La usan el resumen de la página, los estados de los chips, el menú y el resumen de `FloorUnitsEditor`.

### 4. Lo que se mantiene

- El autoguardado de cada cambio, con los mismos endpoints y `persistLevel` y `persistTour` del componente.
- La carga masiva por nombre (`matchRoomByFilename`) y la lista de archivos sin coincidencia.
- "Copiar diseño de otra unidad", tal como está hoy: reemplaza plano, ambientes, plantas y recorrido después de confirmar "Reemplazar". Es una acción explícita con confirmación y no forma parte de este cambio. Hacerla no destructiva queda fuera de alcance.
- El selector de planta: cada planta tiene su plano, sus ambientes y sus vistas.
- Los usos embebidos: `UnitRoomsEditor` aparece en la página Ambientes, en `pisos/[floorId]/plano` y en el wizard, y en los tres lugares se ve el diseño nuevo.

## Restricciones

- Las pruebas de navegador no tocan el admin sobre la base compartida: los campos autoguardan. Probar con tests (vitest + RTL) y, si hace falta mirar, sin editar.
- Sin SQL, sin cambios de tipos persistidos.
- Pantallas de escritorio (`lg`). En pantallas angostas el panel va debajo del plano.

## Lo que queda para quien lo construya

- La forma exacta de los chips o filas de la lista y cómo se ve el modo "ubicar" frente a "forma" en el plano. Debe quedar claro en qué modo está el plano.
- Cómo partir `TourNodePlacer` en piezas y si `PolygonCanvas` recibe una capa superpuesta o se monta una encima.
- El orden de los cambios y los tests de cada pieza.

## Llamadas mías (corregibles)

- La bandeja reemplaza al select "vincular a un nodo ya cargado".
- Las cargas masivas y las asignaciones a un ambiente con principal entran como extra; reemplazar la imagen de una vista se hace solo desde el uploader de esa vista.
- Quitar una vista la manda a la bandeja; si era la principal, la primera extra pasa a principal. Borrar de verdad solo desde la bandeja, con confirmación.
- La bandeja permite subir una 360° sin ambiente (locales, oficinas, espacios únicos).
- La pestaña "Hotspots 360°" de la página Ambientes usa el modo `unitExtrasOnly`.
- "Copiar diseño de otra unidad" no cambia.
- La primera 360° de un ambiente es la principal, y las siguientes son extras.
- "Recorrido 360°" de la unidad no permite subir ni borrar escenas: se borran desde Ambientes (Quitar en la vista).
- La sección "Creá tu recorrido" de `FloorUnitsEditor` pasa a ser un resumen con links.
- El estado `complete` del menú exige forma y 360° en todos los ambientes. Ubicar las vistas no es obligatorio, porque el minimapa funciona sin eso: pone la principal al centro del ambiente.
