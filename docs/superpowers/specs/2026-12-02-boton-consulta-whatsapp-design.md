# Botón de consulta: formulario o WhatsApp directo

## Por qué

Hoy todos los botones "Consultar" del sitio público abren el formulario de
captura (`LeadCaptureModal`). Algunos proyectos prefieren que el comprador
caiga directo en un chat de WhatsApp con el mensaje ya escrito, a un número
que puede ser el del bot conectado o uno cualquiera (vendedor, inmobiliaria).

## Objetivos

- Ajuste por proyecto, en Configuración: los botones de consulta abren el
  **Formulario** (como hoy) o **WhatsApp directo**.
- Número de WhatsApp: **el del bot** o **otro número** cargado a mano.
- Con WhatsApp directo, el mensaje precargado es el mismo que hoy arma el
  formulario (unidad + piso, o la cuota de la calculadora, o el genérico del
  proyecto).

## No objetivos

- No se configura botón por botón: un solo ajuste cambia todos.
- El número manual no reemplaza al del bot donde el que envía es el bot:
  brief por WhatsApp (`HomeContactForm`) y ficha PDF siguen con el del bot.
- Nada de mensajes distintos por botón ni editor del texto del mensaje.

## Anti-objetivos

- Un botón que no hace nada: si está en WhatsApp pero no hay número válido
  (bot desconectado, campo vacío), cae al formulario.
- WhatsApp bloqueado como popup: el `window.open` tiene que pasar dentro del
  mismo clic, nunca en un efecto.

## Enfoques considerados

1. **Decidir en el clic (elegido).** El proyecto guarda el modo y el número;
   cada botón, al clic, abre el formulario o abre `wa.me` en ese mismo
   gesto. El texto del mensaje se saca del modal a una función pura
   compartida. Toca los ~9 lugares que abren el modal, con cambios chicos.
2. **El modal redirige solo al abrirse.** No toca los botones, pero el
   `window.open` queda fuera del gesto del usuario (Safari lo bloquea) y el
   modal aparece un instante. Descartado.

## Diseño

**Datos** (tabla `projects`, ALTER manual en prod — pasar como sentencias sueltas):
- `contacto_modo text not null default 'formulario'` — `'formulario' | 'whatsapp'`
- `contacto_whatsapp_origen text not null default 'bot'` — `'bot' | 'manual'`
- `contacto_whatsapp_manual text null` — solo dígitos, con código de país

**Resolución (servidor, `data/project-repository.ts`):** además de
`whatsappNumber` (bot, sin cambios), el proyecto expone
`contacto: { modo, whatsapp }` donde `whatsapp` es el número efectivo
(bot o manual según origen) o `null`. Si `modo === 'whatsapp'` y no hay
número, se entrega `modo: 'formulario'`.

**Sitio público:** un contexto (junto a `ProjectWhatsappProvider` en
`app/proyecto/[slug]/layout.tsx`) da `contacto`. `useContactModal().open`
recibe opcionalmente `{ unit, message }`; si el modo es WhatsApp, arma el
texto con la función compartida, registra `track('whatsapp')` y abre
`wa.me` en el mismo clic; si no, abre el modal como hoy. El botón de
WhatsApp de adentro del modal usa el número efectivo de `contacto`.

**Panel (Configuración):** tarjeta "Botón de consulta" con segmentado
Formulario / WhatsApp directo y, debajo, el origen del número: "Usar el del
bot" (deshabilitado con aviso si no hay bot conectado) u "Otro número" con
campo. Autosave como el resto del panel; validación mínima de dígitos
(8–15). Permiso: administrador o más.

**API:** `PATCH /api/admin/project` acepta los tres campos nuevos.

## Lo que queda al que lo construye

- Nombre exacto del contexto y de la función de mensaje.
- Cómo se ve el aviso cuando no hay bot.
- Tests: la función de mensaje, la resolución del número efectivo (incluida
  la caída a formulario) y el `open` del hook en ambos modos.
