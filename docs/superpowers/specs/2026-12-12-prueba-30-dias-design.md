# Prueba de 30 días con verificación por WhatsApp

Fecha: 2026-12-12 · Estado: revisado, para aprobar

## Intención

Hoy una empresa nueva entra a Atrium de una sola forma: pide acceso y espera a que la aprobemos a mano. Eso sirve cuando la empresa llega por ventas, pero frena a la que llega sola desde la web o Instagram: se registra, ve "esperando aprobación" y no tiene nada para hacer.

Queremos dos caminos:

1. **Por ventas** (como hoy): nos contactan, les creamos la empresa aprobada desde Plataforma y los invitamos.
2. **Por su cuenta**: entran, verifican su WhatsApp y arrancan una **prueba de 30 días con un proyecto**, que pueden publicar de verdad. Al vencer, hablan con ventas para seguir.

La verificación por WhatsApp existe para que **cada número tenga una sola prueba**. La defensa principal contra quien abre varias cuentas es que la prueba vence: abrir cinco cuentas da cinco pruebas que también terminan.

## Objetivos

- Una empresa que llega sola puede tener su proyecto cargado y publicado el mismo día, sin esperar a nadie.
- Ventas se entera de cada prueba nueva y puede seguir la charla desde el mismo número por el que verificaron.
- Una prueba no puede crecer a más de un proyecto ni durar más de 30 días sin que nosotros lo decidamos.
- Al vencer no se pierde nada: si pasa a cliente, sigue con todo lo que cargó.

## No objetivos (por ahora)

- Cobro en línea: pasar a cliente es una decisión nuestra (aprobar + cupo), como hoy.
- Entrar sin Google (mail con enlace o código). Es un problema real para empresas con Outlook/Microsoft 365, pero va aparte.
- Detección automática de abuso con bloqueo: solo marcamos casos sospechosos para que los mire una persona.

## Anti-objetivos (fracaso aunque "ande")

- Que el número de Atrium quede bloqueado por WhatsApp. Por eso **nunca mandamos el primer mensaje**: la persona nos escribe a nosotros.
- Que una empresa en prueba pierda lo cargado al vencer.
- Que la verificación sea el punto donde la gente abandona: si el puente está caído, tiene que haber una salida ("Escribinos").
- Que una empresa aprobada (cliente) vea algo de la prueba: carteles, sellos o topes.

## Enfoques considerados

**Cómo termina la prueba**

| | Enfoque | Pros | Contras |
|---|---|---|---|
| **A (elegido)** | Por tiempo (30 días), publicada | Muestra el valor real (consultas, bot); abrir varias cuentas no rinde | Hay que despublicar al vencer |
| B | Gratis para siempre con límites | Atrae más | Abrir cuentas extra sí rinde; hay que perseguirlo |
| C | Sin publicar, solo vista previa | Barata, imposible de abusar | Quien llega solo ve poco valor |

**Cómo se verifica el WhatsApp**

| | Enfoque | Pros | Contras |
|---|---|---|---|
| **1 (elegido)** | La persona nos escribe ("Mi código es 4821") a un número de Atrium conectado al puente | Sin riesgo de bloqueo; la charla queda abierta para ventas; reusa el puente | Depende de que el puente esté arriba; necesita número propio |
| 2 | Le mandamos el código desde el puente | Es el flujo más conocido | Mandar a desconocidos desde WhatsApp Web es lo que hace bloquear números |
| 3 | API oficial de Meta (plantilla de autenticación) | Lo más sólido | Verificación de Meta Business; costo por mensaje |

El usuario eligió **A + 1, 30 días**, y consigue un número nuevo para Atrium.

## Cómo funciona hoy (lo que toca)

- Landing: CTA "Pedir acceso" (7 usos) → `/admin/signup` ("Creá tu cuenta / Para empezar a cargar tu proyecto") → Google → `/admin/auth/callback` → `/admin/proyectos`.
- `proxy.ts` llama a `my_access_state()` (`none | pending | approved | blocked`) y con `accessGateDecision` manda a `/admin/acceso` a quien no está aprobado.
- `/admin/acceso`: invitaciones, formulario "Pedí acceso" (crea `companies.status='pending'` + miembro administrador, mail a los admins de plataforma), estado pendiente o bloqueado.
- Aprobar (Plataforma) fija `status='approved'` y `max_projects`, y manda un mail. El trigger `enforce_company_project_quota` exige `approved` y el cupo.
- Unas 27 comparaciones con `'approved'` en `app/`, `lib/`, `components/` y `proxy.ts`: todas hay que revisarlas cuando aparezca el estado de prueba.
- Bot: `wa_bots` es **por proyecto** (`project_id` único), lo atiende el puente (`scripts/whatsapp-bot.ts`, whatsapp-web.js) y `procesarMensaje` (lib/whatsapp-bot/puente/recepcion.ts) guarda cada mensaje y corre la IA. Ya hay tope diario (`mensajes_hoy`).
- Pedidos de cupo: `company_quota_requests`, aprobados desde Plataforma.
- Cron: Vercel ya corre uno diario (`/api/cron/dominios`).
- Mails: `lib/email.ts` no manda nada si falta `RESEND_API_KEY`, y el remitente por defecto `onboarding@resend.dev` solo le entrega al dueño de la cuenta de Resend.

## Diseño

### 0. Requisito previo (lo hace el usuario)

- Confirmar en Vercel `RESEND_API_KEY` y un `EMAIL_FROM` con dominio verificado en Resend. Sin eso no salen los avisos de esta feature, ni los de aprobación e invitación que ya existen.
- Conectar el número nuevo de Atrium al puente (ver §2).

### 1. Entrada

- Landing: el CTA principal pasa a **"Probar 30 días gratis"** (→ `/admin/signup`) y al lado va **"Hablar con ventas"** (`whatsappVentasHref()`, ya existe).
- `/admin/signup`: título "Probá Atrium 30 días" y bajada "Un proyecto, publicado de verdad. Sin tarjeta." Sigue siendo solo Google.
- El callback sigue mandando a `/admin/proyectos`; el proxy redirige a `/admin/acceso` a quien todavía no tiene empresa (como hoy).

### 2. El número de Atrium

Propuesta: el número de Atrium es **el bot de un proyecto interno** ("Atrium") de la empresa de la plataforma (Aspa Software), sin publicar. Así se reusa todo el puente y la parte de ventas sale sola:

- Los mensajes que **no** son un código siguen el flujo normal del bot. El `conocimiento` del bot se carga con información de Atrium, y las consultas caen en **Consultas** de la empresa de la plataforma, donde ventas ya trabaja.
- Para que el puente sepa que es el bot de verificación hay una marca explícita: columna `wa_bots.verifica_pruebas boolean default false`, que solo puede cambiar el service role y que solo un bot puede tener en `true` (índice único parcial).
- Riesgo a revisar: la IA del bot está pensada para un proyecto con unidades. Hay que verificar que con un proyecto sin unidades el prompt no ofrezca cosas que no existen. Si no alcanza con el `conocimiento`, el prompt de ese bot lleva una variante.

### 3. Empezar la prueba (`/admin/acceso` rehecho)

Para quien no tiene empresa, `/admin/acceso` pasa a ser **"Empezá tu prueba"**, con dos pasos en la misma pantalla:

1. **Tu empresa**: nombre de la empresa (como hoy) y el nombre de la persona (para el saludo y para ventas). Botón "Seguir".
2. **Verificá tu WhatsApp**: el servidor genera un código de **6 dígitos** atado a la cuenta, válido 30 minutos, de un solo uso y único entre los vigentes. Se ve:
   - Botón grande **"Abrir WhatsApp"** → `https://wa.me/<numero_atrium>?text=Mi%20código%20de%20Atrium%20es%204821`.
   - En escritorio, también un QR de ese mismo link para escanear con el celular.
   - "Esperando tu mensaje…": la página consulta el estado cada 3 s mientras está visible, y al verificarse pasa sola al panel.
   - "¿No te funciona? Escribinos" → WhatsApp de ventas.
   - "Cambiar el nombre" vuelve al paso 1 sin perder el código.

Lo que pasa al llegar el mensaje (en el puente, **antes** de la IA, solo en el bot con `verifica_pruebas`):

- Solo cuenta si el mensaje trae la frase fija: "código de Atrium" seguida de 6 dígitos (sin distinguir mayúsculas ni acentos y tolerando espacios). Un número suelto en una charla de ventas ("2027", precios, m²) nunca se toma como código. Hay un tope de intentos con código equivocado: 5 por número por hora, y después se ignoran. *(Decisión de quien diseña, tras la revisión.)*
- Si hay un código vigente que coincide:
  - **Número ya usado** por otra prueba o empresa: el bot contesta "Este número ya usó la prueba de Atrium. Te paso con ventas" y en la página aparece lo mismo, con el botón de ventas. No se crea nada.
  - **Número nuevo**: crea la empresa con `status='trial'`, `trial_ends_at = now() + 30 días`, `max_projects = 1`, `verified_phone`, y a la persona como administradora. Marca el código como usado. El bot contesta "¡Listo, {nombre}! Ya podés volver a Atrium y cargar tu proyecto. Si tenés dudas, escribime por acá".
  - En los dos casos, la charla queda en Consultas de Atrium con `source 'prueba'` y una nota ("Empezó la prueba: {empresa}" / "Intentó con un número ya usado").
- Un código vencido o que no existe no hace nada especial: el mensaje sigue al flujo normal del bot.
- **Número oculto** (`@lid` que WhatsApp no resuelve, ver `telefonoDeContacto`): se usa el `wid` como identidad para "una prueba por número". Se guarda en `verified_wid`, también único.

La creación de la empresa la hace una función SQL `security definer`, llamada solo con service role, que valida el código, la unicidad del número y que la persona no tenga empresa, todo en una transacción. Si dos mensajes llegan a la vez, se crea una sola empresa.

Invitaciones pendientes: siguen arriba como hoy. Si hay alguna, no se ofrece la prueba, por la misma razón por la que hoy no se ofrece "Pedir acceso".

Empresas `pending` que ya existían: siguen viendo su tarjeta de "esperando aprobación". El formulario "Pedí acceso" deja de ofrecerse.

### 4. Estado de prueba

- `companies.status` suma `'trial'`. Columnas nuevas: `trial_ends_at timestamptz`, `verified_phone text`, `verified_wid text` (únicas cuando no son nulas), `contact_name text`.
- `my_access_state()` devuelve además `trial_ends_at` y el estado calculado **`trial_expired`** cuando `status='trial' and trial_ends_at < now()`. No hace falta un job que cambie el estado: vencer es leer la fecha.
- Acceso al panel: `trial` igual que `approved`. **`trial_expired` sigue entrando al panel y puede editar todo** (decisión del usuario), para que siga trabajando mientras habla con ventas. Lo que se apaga:
  - publicar y crear proyectos;
  - el sitio público, que responde como no publicado: el cron diario de §7 pone `published = false` en sus proyectos al vencer e invalida su caché. Hasta que corre el cron puede quedar en línea hasta 24 h de más (decisión del plan: el sitio público está cacheado y lee solo `published`);
  - el chat del sitio, que no contesta.
- Hoy `company_is_active()` (`status = 'approved'`) controla a la vez la edición (`project_role_rank`, la política "members read projects") y lo público (`public_project_chat`, `/api/chat/[slug]`). Se separa en dos funciones:
  - **`company_can_edit(id)`**: `approved` o `trial`, vencida o no. Reemplaza a `company_is_active` en rangos y RLS del panel.
  - **`company_is_live(id)`**: `approved` o `trial` vigente. La usan el sitio público, el chat, publicar y crear proyectos.
  - `company_is_active` queda como alias de `company_is_live` para no romper llamadas que se escapen. Quien implemente revisa cada uso y elige la que corresponde.
- `enforce_company_project_quota` acepta `trial` no vencida.
- Revisar las ~27 comparaciones con `'approved'` en TypeScript. Pasan a dos helpers en `lib/company/`, `companyCanEdit` y `companyIsLive`, que hacen lo mismo que las funciones SQL.

### 5. Topes de la prueba

Valores en un solo lugar (`lib/trial.ts`):

- 1 proyecto (cupo).
- **"Hecho con Atrium"**: una línea chica al pie del sitio público, con link a la landing, solo si la empresa está en prueba.
- Sin dominio propio: la pantalla de dominio muestra "Disponible al pasar a cliente".
- **Sin WhatsApp propio** (decisión del usuario): una empresa en prueba no puede conectar el bot a su número. Cada bot conectado es un Chromium en el servidor del puente, y las pruebas no pasan por aprobación. La pestaña de WhatsApp del bot muestra "Disponible al pasar a cliente". La API de conexión lo rechaza, y `botsDeEmpresasActivas` (lib/whatsapp-bot/repo.ts) solo toma bots de empresas `approved`, como hoy. **El chat del sitio sí está disponible**: configurar el bot (nombre, conocimiento, simulador) y prender "Chat en el sitio" funcionan igual.
- Chat del sitio: tope diario más bajo de respuestas de IA (propuesta: 50 por día por proyecto) sobre el `mensajes_hoy` que ya existe.
- Almacenamiento: propuesta de **40 panorámicas 360 y 150 imágenes** por proyecto en prueba. Al llegar al tope, la subida dice "Llegaste al límite de la prueba. Escribinos para seguir". **Queda para una segunda etapa** (decisión del plan): hoy no se cuentan subidas por proyecto, y con 1 proyecto y 30 días el gasto ya está acotado.

### 6. Durante la prueba

- **Banda arriba del panel** (todas las pantallas, solo administradores): "Prueba gratis · te quedan 12 días · **Quiero seguir**". Desde 7 días antes del vencimiento cambia a tono de aviso.
- **Primeros pasos**: tarjeta en Proyectos y en Tablero para las empresas **creadas después de este lanzamiento** (en prueba o aprobadas por ventas). Se oculta cuando están todos los pasos hechos o al tocar "Ocultar" (columna `companies.onboarding_hidden_at`). Las empresas que ya existían no la ven. *(Decisión de quien diseña, tras la revisión.)* Cada paso se tilda solo según los datos:
  1. Crear el proyecto.
  2. Completar lo obligatorio (mismo `publish-readiness`).
  3. Publicar.
  4. Prender el chat del sitio (en prueba) / prender el chat o conectar el WhatsApp del bot (aprobadas).
  5. Invitar al equipo (opcional).
- **"Quiero seguir"** crea un `company_quota_requests` con `tipo = 'pasar_a_cliente'` (columna nueva; los pedidos actuales son `'cupo'`). Avisa por mail a los admins de plataforma y muestra "Te escribimos en breve". La ruta de pedido acepta empresas en prueba (vigente o vencida) solo con ese tipo. En Plataforma, aprobar un pedido de este tipo **pasa la empresa a cliente**: `status = 'approved'`, cupo elegido en ese momento (por defecto 1), `trial_ends_at` se conserva como historial y se manda el mail de aprobación que ya existe. Es la misma acción que "Pasar a cliente" en Empresas. *(Decisión de quien diseña, tras la revisión.)*

### 7. Avisos

Desde el cron diario (`/api/cron/pruebas`, sumado a `vercel.json`):

- **Quedan 7 días** y **queda 1 día**: mail al administrador y WhatsApp desde el número de Atrium. Es la misma charla en la que verificó: no es un primer contacto.
- **Venció**: mail y WhatsApp con "Tu sitio dejó de estar en línea; todo lo que cargaste sigue guardado. Respondé este mensaje para seguir".
- Cada aviso se manda una sola vez (columna o tabla de avisos enviados).
- Ventas: un mail a los admins de plataforma cuando empieza una prueba (además de la consulta en Consultas).

### 8. Plataforma

- Empresas: filtro **"En prueba"** con días restantes, vencidas y teléfono verificado.
- Acciones sobre una empresa en prueba: **Extender** (+7 / +15 / +30 días), **Pasar a cliente** (= aprobar con cupo; manda el mail de aprobación que ya existe) y **Bloquear** (ya existe).
- **Posible repetida**: marca, no bloqueo, cuando una prueba comparte con otra empresa:
  - el dominio del mail (salvo los genéricos: gmail, hotmail, outlook, yahoo, icloud…);
  - la ubicación del proyecto (misma dirección o `place_id`);
  - el nombre de la empresa sin acentos ni mayúsculas.
- Resumen: suma "pruebas activas" y "vencen esta semana".

## SQL

Va en un bloque nuevo al final de `supabase/schema.sql` y lo corre el usuario en prod antes del deploy:

- `companies`: check de `status` con `'trial'`; columnas `trial_ends_at`, `verified_phone`, `verified_wid`, `contact_name`; índices únicos parciales.
- Tabla `trial_codes` (id, user_id, code, company_name, contact_name, created_at, expires_at, used_at), con RLS sin políticas y revoke a anon/authenticated.
- `wa_bots.verifica_pruebas` + índice único parcial + guard en el trigger de campos protegidos.
- `my_access_state()` con `trial_ends_at` y `trial_expired`.
- `company_can_edit()` y `company_is_live()`; `company_is_active()` como alias de `company_is_live()`; `project_role_rank`, RLS del panel, `public_project_chat` y demás usos revisados.
- `company_quota_requests.tipo` (`'cupo' | 'pasar_a_cliente'`) y `companies.onboarding_hidden_at`.
- `enforce_company_project_quota` aceptando la prueba vigente.
- Función `start_trial_from_whatsapp(code, phone, wid)`, `security definer`, solo para service_role.
- Lo que haga falta para avisos enviados.

## Riesgos

- **Puente caído = nadie puede empezar una prueba.** Hay salida a ventas en la pantalla, y Plataforma puede crear una prueba a mano (crear empresa con estado prueba).
- **Bloqueo del número.** Solo contestamos a quien nos escribió. Los avisos de §7 van a charlas que ya existen.
- **Abuso con números descartables** (chips nuevos). Lo aceptamos: la prueba vence, y las marcas de §8 ayudan a verlo.
- **Prompt del bot sin unidades** (ver §2).

## Lo que queda a criterio de quien implemente

- Textos finales, siempre dentro del tono del panel (rioplatense, frases cortas).
- Si el chequeo de vencimiento del sitio público va en la consulta de proyecto público o en el layout.
- Cómo contar las imágenes para el tope (o dejarlo para otra etapa si es caro).
- Orden de implementación. Propuesta: SQL y estado de prueba → verificación por WhatsApp → banda, primeros pasos y "Quiero seguir" → avisos y cron → Plataforma → landing.
