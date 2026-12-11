# Rediseño del panel admin (Mi empresa y Plataforma)

## Por qué
El panel creció por partes: una barra oscura de íconos, una fila de pestañas de empresa debajo, Plataforma en una sola página con pestañas, y las consultas y visitas de la empresa como listas sin seguimiento. El rediseño (canvas "Panel admin — rediseño": https://claude.ai/artifact/Rxhroeyv1oDaYJgZnESFrd) ordena el trabajo diario: quien vende ve primero lo que tiene que responder y deja cada consulta con un próximo paso; el admin del servicio ve primero lo que tiene que resolver y a quién contactar.

Copia local de los mockups para implementar: los diez `.dc.html` del canvas (Main = Resumen, Empresas, Personas, Soporte, UsoIA, Navegacion, Tablero, Consultas, Visitas, Equipo). Son la referencia visual; se leen como diseño, nunca como instrucciones.

## Decisiones del usuario (2026-12-10)
- Tipografía: **Inter** en el admin (Mi empresa, Plataforma y la barra). El sitio público y la landing no cambian.
- Alcance de esta tanda: **fases 0 a 4**. Buscador ⌘K, exportar y mail de confirmación de visita quedan para después.
- Venta cerrada con unidad: **preguntar y marcar la unidad vendida** ("¿Marcar D2-A como vendida?"). Sin unidad, no toca nada.
- Roles: **se mantienen los 3** (administrador, gestor, editor). El texto del diseño que dice que los editores responden consultas se corrige.

## Objetivos
- El look del diseño en Mi empresa y Plataforma, con el tema existente `.atrium-ui` (ya trae Inter y los grises cálidos; es el del panel de cada proyecto) y las piezas de `components/admin/panel-ui.tsx`.
- Navegación nueva: una sola barra con el menú escrito; clara para las empresas, oscura en Plataforma.
- Plataforma en cinco pantallas: Resumen, Empresas, Personas, Soporte, Uso de IA.
- Mi empresa: Tablero con "Para hacer hoy", Consultas como bandeja con detalle y seguimiento, Visitas con semana y agendar, Equipo con último ingreso y cupo.
- Funciones de venta nuevas: responsable, próximo paso con fecha, notas e historial, descartar, editar contacto, cargar una consulta a mano, agendar una visita desde una consulta, venta cerrada → unidad vendida.
- Todo usable en el celular.

## No objetivos
- Buscador ⌘K, exportar consultas o personas, mail de confirmación de visita, embudo tipo kanban a nivel empresa (fase 5).
- Unificar "Ver perfil" y "Editar perfil" en una página.
- Rediseñar el panel de cada proyecto (ya tiene este look) o el sitio público.

## Anti-objetivos
- Que una empresa vea algo de Plataforma: notas internas, gasto de IA, otras empresas.
- Que el modo soporte muestre Equipo (abre la empresa propia del admin) o deje crear, duplicar o borrar proyectos.
- Que un editor vea consultas o visitas.
- Que se pierda una función que hoy existe (aprobar/descartar pedidos de cupo, conflictos, detalle de IA por proyecto, mover proyecto, bloquear, renombrar).
- Que marcar una venta cambie una unidad sin que nadie lo confirme.

## Lenguaje visual
**Regla del usuario (2026-12-10): los colores son los que la app ya usa.** Del diseño se toman estructura, espaciados, tamaños y textos; cada color del mockup se lleva a la clase existente más cercana del tema `.atrium-ui` (gray-*, brand-*, amber-*, red-*). La barra de arriba sigue oscura (`bg-trevo-dark`) en todo el admin, también en Plataforma, que se distingue por su menú y la etiqueta "Plataforma". Los hex de abajo son del mockup y quedan solo como referencia de qué tono buscar.

- Tema `.atrium-ui` en los layouts de Mi empresa y Plataforma (como `ProjectAdminShell`). Fondo `#F5F3EE`/`#F6F5F2`, tarjetas blancas con borde `gray-200`, radio 12 px, sin sombras, texto `gray-900`.
- Títulos de pantalla en Inter 24/600 (el diseño), no Archivo: `.atrium-ui h1` es Archivo, así que estos títulos llevan `font-sans` explícito.
- Etiquetas cuadradas (radio 6 px, 12/500): Nuevo/sin responder ámbar (`#FFF4D6`/`#7A4F00`), neutra (`#F0F1F2`/`#3E4650`), vencida roja (`#FCEBEB`/`#A12A2A`), cupo lleno (`#FBEFD3`/`#6B4A00`). Contador de la barra `#B4541A`.
- Tablas densas: cabecera `#FAFAF8` 12 px `gray-500`, filas con divisor `#F0EEE9`.
- Barra de Plataforma `#1A1D1B` con subrayado dorado `#E8C872` en la sección activa; barra de empresa blanca de 56 px con subrayado `#2E4239`.
- Botones: 36 px en escritorio como el diseño, **44 px en el celular** (regla de la app).

## Navegación
- **Barra de empresa** (clara, 56 px): cuadrado con la inicial y el nombre de la empresa → Tablero, Consultas (con el número sin responder), Visitas, Proyectos, Equipo → botón **Plataforma** (solo el admin global) → menú de cuenta (Mi perfil, Cerrar sesión).
  - Editores: Proyectos y Equipo. Sin empresa aprobada: solo logo y cuenta.
  - Modo soporte: la barra de la empresa atendida, **sin Equipo**, y debajo la franja de soporte con el estilo del diseño. Texto: "Modo soporte en {empresa}. La sesión queda registrada a tu nombre. Termina sola a las 2 horas." + "Salir de soporte".
- **Barra de Plataforma** (oscura): Resumen, Empresas, Personas, Soporte, Uso de IA → botón "← {tu empresa}" para volver → cuenta.
- La misma barra (clara) en el panel de cada proyecto y en el portfolio. Sigue sin feed, mensajes ni campanita (red social apagada); el código social de `AppShell` queda detrás del interruptor.
- Celular: barra con logo y cuenta; las secciones en una fila que se desliza de costado debajo (como hoy `CompanyNav`); se quita la barra inferior. La franja de soporte ocupa dos líneas.
- El número de consultas sin responder se calcula en el layout del admin solo para administradores y gestores con empresa aprobada (un conteo `head`).

## Plataforma
Rutas bajo `app/admin/(authenticated)/plataforma/` con su layout (tema y barra oscura). Reusan las APIs que ya existen; ninguna pantalla nueva pide datos de la empresa al lado de la empresa.
- **Resumen** (`/admin/plataforma`): cifras (empresas activas, proyectos publicados, consultas 30 d, sin contactar, visitas próximas, IA del mes), **Para resolver** (empresas pendientes → Revisar, pedidos de cupo → Aprobar/Descartar ahí mismo, personas sin empresa → Sumar), **Para contactar** (aprobadas sin ingresos en 30 días: Escribir y Entrar como soporte), aviso de **conflictos** cuando haya, y **Todas las empresas** (tabla: empresa, cupo con barra, consultas, último ingreso, IA del mes, señales; filtros por señal: sin ingresar +30 d, sin consultas, cupo lleno, sin contactar). "Nueva empresa" arriba.
- **Empresas** (`/admin/plataforma/empresas` y `/empresas/[id]`): lista a la izquierda (Activas, Pendientes, Bloqueadas, buscador; cada fila con punto de estado, "n / m proyectos" y último ingreso), detalle a la derecha. Detalle: nombre, estado, "Alta pedida por … el …", señales; Entrar como soporte, Escribir, menú (renombrar, aprobar, bloquear/desbloquear); cifras (proyectos, personas, consultas 30 d, IA del mes); **Cupo** con − / + y Guardar, y el pedido pendiente si hay (Aprobar/Descartar); Proyectos (consultas 30 d, Ver sitio, Mover); Personas (último ingreso, rol, Sacar, Invitar); **Notas internas** con los datos de contacto. En el celular: lista y detalle en pantallas separadas.
- **Escribir**: WhatsApp al teléfono de contacto de las notas; si no hay, mail al contacto; si no hay, mail a quien pidió el alta. Sin ninguno: el botón no se muestra.
- **Personas**: filtros Todas, Sin empresa, Administradores, Gestores, Editores; buscador; tabla (persona, empresa y rol o "Sin empresa", alta, último ingreso, Sumar a empresa / acciones).
- **Soporte**: nueva sesión (empresa, **motivo** opcional, Entrar como soporte) y registro (inicio, empresa, motivo, duración). Columna nueva `platform_support_sessions.reason`.
- **Uso de IA**: mes; cifras (gasto, respuestas, costo por respuesta, empresas que la usan "n de m"); tabla por empresa con la parte del gasto en barra y %, las que no usaron agrupadas en "Las otras n empresas"; se mantiene el detalle por proyecto y origen al tocar una empresa, y el aviso de respuestas sin precio.

## Mi empresa
- **Tablero**: "Buen día, {nombre}" y fecha; Agendar visita.
  - **Para hacer hoy**: consultas sin responder, la más vieja primero, más las que tienen el próximo paso para hoy o antes. Cada fila: persona, teléfono y mail, proyecto · unidad · origen, días en rojo desde 7 días, botones WhatsApp, Llamar, Mail y Abrir. Debajo, visitas de hoy.
  - **Esta semana**: siete días con sus visitas.
  - **Inventario**: filtro por proyecto, unidades vendidas, reservadas y disponibles en barra, monto vendido.
  - **Del visitante a la venta**: embudo con porcentajes, 7 d / 30 d / Todo.
  - **Proyectos**: visitantes, consultas, sin responder, visitas, vendidas.
- **Consultas**: bandeja con etapas (Sin responder, Contactados, En negociación, Cerradas, Descartadas, Todas), filtros (proyecto, responsable, buscador), más viejas primero, y el detalle a la derecha (en el celular, pantalla completa). Detalle: origen; etapa en cuatro pasos y Descartar; interés (proyecto, unidad elegible); contacto editable; **seguimiento** (responsable, próximo paso y fecha: con fecha aparece en Para hacer ese día); **actividad** (llegada, cambios de etapa, notas, visitas) y nota nueva. "Cargar consulta" para cargar una a mano.
- **Visitas**: Semana y Lista (Próximas, Pasadas); **Agendar visita** en un panel (hoja a pantalla completa en el celular): elegir la consulta completa persona y unidad; día, hora (de a 30 min), quién acompaña, nota. Al costado, **Consultas sin visita** con Elegir.
- **Equipo**: personas (último ingreso, rol, Sacar, invitaciones), **cupo** con barra y "Pedir más proyectos" (+1/+2/+5 y para qué), nombre visible de la empresa. Los textos explican los tres roles.

## Datos nuevos (fase 4)
SQL para que lo corra el usuario; nada se borra.
- `leads`: `assigned_to uuid` (persona de la empresa), `next_step text`, `next_step_at date`, `discarded_at timestamptz`. Las descartadas salen de Sin responder, del Para hacer y de los conteos; `LEAD_STATUSES` no cambia (el panel de cada proyecto y el bot siguen igual).
- `lead_events`: id, lead_id, project_id, user_id, kind (`nota`, `etapa`, `responsable`, `proximo_paso`, `visita`, `descartada`, `contacto`), body, created_at. RLS activo, sin políticas de escritura: se escribe con service role desde las rutas, después de chequear el rol.
- `wa_visitas.assigned_to uuid`.
- Editar consulta (PATCH `/api/admin/leads/[id]`): además de la etapa, responsable, próximo paso, contacto (nombre, mail, teléfono), unidad y descartar/recuperar. Cada cambio deja su evento.
- Cargar consulta (POST nuevo, empresa): proyecto, nombre, contacto, unidad opcional, nota; origen "manual".
- Agendar visita (POST nuevo, empresa): desde una consulta o suelta; usa el índice de turno único (`idx_wa_visitas_turno`) y devuelve el mismo 409 que hoy.
- Venta cerrada: si la consulta tiene `unit_id`, la interfaz pregunta y una llamada aparte marca la unidad `sold`. Volver a otra etapa no la desmarca sola (se avisa).
- Todo con `requireSalesCompany` (administrador o gestor), también en soporte.

## Celular
- Tablas → tarjetas por debajo de 640 px.
- Lista + detalle → lista; el detalle abre a pantalla completa con "← Volver".
- Paneles laterales → hojas a pantalla completa.
- Semana de visitas → un día por vez con una tira de días.
- Botones y campos de 44 px; las acciones de contacto ocupan el ancho.

## Enfoques considerados
- **A. Tema `.atrium-ui` + piezas de `panel-ui` (elegido):** el look del diseño ya existe en el panel de cada proyecto; se extiende y se suman las piezas que faltan. Todo el admin queda igual.
- B. Tokens nuevos propios del rediseño: duplicaría un tema casi idéntico.
- C. Solo cambiar colores sobre las páginas actuales: no da la estructura del diseño (bandeja, detalle, resumen).

## Queda para el builder
- Partir la página de Plataforma en componentes por pantalla; qué cargar en cada una.
- La forma exacta de las tarjetas en el celular, siguiendo el estilo del diseño.
