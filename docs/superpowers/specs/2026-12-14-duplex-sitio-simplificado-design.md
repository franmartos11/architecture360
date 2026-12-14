# Sitio de dúplex simplificado — diseño

Fecha: 2026-12-14. Decisiones tomadas con el usuario en la conversación del mismo día.

## Problema

En los dúplex el sitio público muestra más de lo que hace falta para pocas casas iguales:
el recorrido 360° del proyecto repite la misma casa una vez por dúplex, el plano obliga a
cambiar de dúplex con un selector aunque todas las unidades entran en una imagen, y el
listado con filtros sobra con 4 unidades. Caso real: `duplex-rincones-de-manantiales-2`
(2 dúplex, 4 unidades "Modelo único", 23 vistas 360 cada una; códigos repetidos "Modelo A"/"Modelo B").

## Decisiones

Tres interruptores por proyecto, en una sola tarjeta del admin ("Cómo se muestra el sitio",
en Configuración), guardados en una columna nueva `projects.site_display jsonb` (un solo SQL).

### 1. Recorrido del proyecto (`projectTour`)
- Por defecto: apagado en `duplex` (incluye los existentes, sin valor guardado), prendido en el resto.
- Apagado: no hay botón "Tour 360°" en la portada, ni fila en Explorar 3D, ni tarjeta en el menú, ni `/recorrido` en el sitemap.
- `/recorrido` redirige al 360° de la unidad (links viejos). `?embed=true` (amenities dentro de la ficha) sigue andando.
- Espacios comunes: no se muestran en ningún lado; el dato no se borra.
- Portada: el botón secundario pasa a "Recorrer en 360°": con una sola tipología (por nombre de modelo, sin importar el dúplex) va a la ficha de la unidad representativa con `?tab=tour360`; con varias, al destino de "Unidades"; sin 360 en ninguna unidad, no hay botón.
- Ficha de la unidad: con el recorrido apagado, la pestaña 360° es la primera.

### 2. Plano de unidades (`unitsPlan`: `'per-building'` | `'combined'`)
- Solo se ofrece en proyectos sin pisos y con más de un edificio (en la práctica, dúplex).
- Por defecto: `'per-building'` (la forma actual), en existentes y nuevos.
- `'combined'`: una imagen compartida del conjunto (`combinedPlan.imageUrl`) con forma y pastilla de cada unidad, guardadas aparte de `units.polygon` (las formas por dúplex no se tocan).
- Se activa en el sitio solo si hay imagen y todas las unidades están ubicadas; si no, el sitio muestra la forma actual y el admin avisa qué falta.
- Sitio: la misma pantalla de plano, sin selector de dúplex, con todas las unidades; cada unidad dice su dúplex real. `/edificio/[id]` muestra la vista conjunta con ese dúplex elegido. Links sin cambios.
- Celular: la misma imagen con zoom/arrastre (sin imagen vertical aparte).
- Carga: se puede partir de una imagen ya cargada (plano de un dúplex o vista aérea); si es el plano de un dúplex, sus unidades se copian solas (solo las que faltan, nunca pisa).

### 3. Listado de unidades (`unitsList`)
- Por defecto: prendido. En `duplex-rincones-de-manantiales-2` se apaga después de implementar.
- Apagado: "Unidades" sigue en la barra y lleva al plano (vista conjunta o primer dúplex con plano). Todos los links a `/unidades` llevan ahí; `/unidades` redirige; sale del sitemap; desaparecen "Ver lista" del plano y "Ver N más en unidades" de la ficha; el "Volver" de la ficha no vuelve al listado.
- Sin ningún plano cargado, el interruptor se ignora (el listado se sigue mostrando) y el admin lo explica.
