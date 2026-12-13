# Multi-idioma, etapa 3 (salidas): plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que lo que sale del sitio hacia el comprador (chat, ficha PDF, emails de avance, baja) vaya en su idioma, que cada lead guarde ese idioma y el equipo lo vea, y que un visitante con el navegador en inglés reciba la sugerencia de ver el sitio en inglés.

**Architecture:** El idioma de la página (`useLocale()` en el cliente, `getLocale()` en el servidor) viaja explícito en cada pedido que hoy no lo tiene: el chat (`idioma` en el body), los formularios (`locale` en el body), la ficha (`?lang=en`). Se guarda en `leads.locale` y de ahí lo leen los avisos al equipo, la bandeja de Consultas y los emails de avance. El texto fijo nuevo pasa por el diccionario (`lib/i18n/messages`); el contenido de la desarrolladora, por las traducciones de la etapa 2 (`content_translations`).

**Tech Stack:** Next.js 16 (App Router), TypeScript, Supabase (Postgres), zod, @react-pdf/renderer, vitest + Testing Library, pnpm.

**Spec:** `docs/superpowers/specs/2026-11-25-multi-idioma-design.md`, secciones "Otras salidas" y "Sitio → Sugerencia". Etapas previas: `docs/superpowers/plans/2026-11-25-multi-idioma-etapa-1.md`, `docs/superpowers/plans/2026-11-30-multi-idioma-etapa-2.md`.

**Ya hecho en la etapa 1 (no se toca):** la burbuja del chat (saludo, sugerencias, avisos de límite) con `useT`; los mensajes precargados de los formularios y de WhatsApp (`mensajeConsulta` en `lib/contacto.ts`, brief en `HomeContactForm`); los errores propios de los formularios.

**Fuera de este plan:** el aviso por WhatsApp de una visita agendada y el bot de WhatsApp (no es el sitio); la analítica por idioma (no-objetivo del spec).

## Global Constraints

- Idiomas: `LOCALES = ['es','en']`, `DEFAULT_LOCALE = 'es'` (`lib/i18n/locales.ts`). Todo valor de idioma que llega de afuera se valida con `isLocale`; inválido o ausente = `'es'`.
- Texto visible nuevo del sitio público: solo por el diccionario. Claves nuevas en `lib/i18n/messages/es/*.ts` y en `en/*.ts` (TypeScript exige las mismas). El guardián `lib/i18n/sin-texto-fijo.test.ts` tiene que seguir pasando.
- "El texto para el equipo (avisos, emails al vendedor) sigue en castellano, con la marca del idioma del comprador." La marca es exactamente `Habla inglés`.
- "Las claves de filtro de la URL quedan en castellano." No se tocan.
- El chat: "la ficha del bot sigue armada en castellano y la IA traduce al responder"; "responda en el idioma en que escribe el comprador (por defecto, el de la página)".
- Ficha: "la ficha sale con etiquetas y contenido traducidos, fecha en formato del idioma y QR a la página en ese idioma".
- No traducir nombres propios (proyecto, edificios, códigos y modelos de unidad, POIs, nombre del bot).
- Base de datos: dev y prod comparten el mismo proyecto de Supabase. El SQL se agrega a `supabase/schema.sql` con su fecha y **lo corre el usuario**; cada sentencia se le pasa suelta. Hasta que lo corra, no se prueba nada que lea `leads.locale`.
- Commits: **solo cuando el usuario lo pida** (preferencia guardada). Ninguna tarea commitea sola; cada una termina con su verificación.
- Proyecto con pnpm. Tests: `pnpm vitest run <ruta>`. Tipos: `pnpm tsc --noEmit`. Lint: `pnpm eslint <archivos>`.

## Review Focus

1. **Cliente viejo o pedido sin idioma** (formulario cacheado que no manda `locale`, chat sin `idioma`): el lead se guarda en `'es'` y nada falla → test en Tarea 3 y Tarea 4.
2. **`?lang=en` en la ficha de un proyecto sin inglés activado** (link viejo, link armado a mano): sale la ficha en castellano, no un 404 ni una mezcla → test en Tarea 6.
3. **Email de avance a un lead en inglés cuando la novedad todavía no está traducida y la traducción falla**: el email va entero en castellano, nunca mitad y mitad → test en Tarea 7.
4. **Comprador en la página en inglés que escribe en castellano**: el bot le contesta en castellano; los links que manda siguen siendo los de `/en` → test del system y de los links en Tarea 4.
5. **Navegador en inglés pero el visitante ya eligió "ES" en el selector, o cerró la franja**: la franja no vuelve a aparecer, ni en otra página ni al recargar → test en Tarea 8.

---

### Task 1: `leads.locale` y el helper del idioma del lead

**Files:**
- Modify: `supabase/schema.sql` (bloque nuevo al final, fechado 2026-12-13)
- Modify: `types/index.ts` (interface `Lead`, junto a `ref`)
- Create: `lib/lead-locale.ts`
- Test: `lib/lead-locale.test.ts`

**Interfaces:**
- Produces:
  - `leadLocale(v: unknown): Locale`: `'en'` si `v === 'en'`, si no `'es'`.
  - `marcaIdioma(locale: Locale): string | null`: `'Habla inglés'` para `'en'`, `null` para `'es'`.
  - `Lead.locale?: Locale` (opcional en el tipo: filas viejas o selects que no la piden).

- [ ] **Step 1: Test**

```ts
describe('leadLocale', () => {
  it('solo "en" es inglés', () => {
    expect(leadLocale('en')).toBe('en');
    for (const v of ['es', 'EN', 'pt', '', null, undefined, 3]) expect(leadLocale(v)).toBe('es');
  });
});
describe('marcaIdioma', () => {
  it('marca solo el inglés', () => {
    expect(marcaIdioma('en')).toBe('Habla inglés');
    expect(marcaIdioma('es')).toBeNull();
  });
});
```

- [ ] **Step 2:** `pnpm vitest run lib/lead-locale.test.ts` → FAIL (no existe el módulo).
- [ ] **Step 3:** Implementar `lib/lead-locale.ts` (sin imports de next/react) y sumar `locale?: Locale` a `Lead`.
- [ ] **Step 4:** SQL en `schema.sql`, una sentencia:

```sql
alter table leads add column if not exists locale text not null default 'es' check (locale in ('es', 'en'));
```

- [ ] **Step 5:** `pnpm vitest run lib/lead-locale.test.ts` → PASS. Pasarle al usuario la sentencia para que la corra y **esperar su confirmación** antes de la Tarea 5.

---

### Task 2: avisos al equipo con la marca del idioma

**Files:**
- Modify: `lib/whatsapp-bot/aviso.ts` (`textoAviso`)
- Modify: `lib/whatsapp-bot/repo.ts` (`emailNuevoLead`)
- Test: `lib/whatsapp-bot/aviso.test.ts`, y el test existente de `emailNuevoLead` si lo hay (`lib/whatsapp-bot/repo.test.ts`)

**Interfaces:**
- Consumes: `marcaIdioma` (Tarea 1).
- Produces:
  - `textoAviso(i: { …lo de hoy…; idioma?: Locale })`: con `'en'`, una línea `🌐 Habla inglés` justo después de la línea de nombre y contacto.
  - `emailNuevoLead(sb, projectId, proyecto, d: { nombre?; email?; resumen; locale?: Locale }, telefono, canal)`: con `'en'`, un `<p><strong>Habla inglés</strong></p>` después del párrafo de email y teléfono.

- [ ] **Step 1: Tests** en `aviso.test.ts`:
  - `it('marca al comprador que habla inglés')`: `textoAviso({ …, canal: 'web', idioma: 'en' }).split('\n')[2] === '🌐 Habla inglés'`.
  - `it('sin idioma o en castellano no agrega nada')`: el texto con `idioma: 'es'` es igual al texto sin `idioma`.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar en los dos archivos (el texto del aviso sigue en castellano).
- [ ] **Step 4:** `pnpm vitest run lib/whatsapp-bot` → PASS.

---

### Task 3: formularios del sitio guardan el idioma

**Files:**
- Modify: `components/ui/LeadCaptureModal.tsx` (body del `fetch` a `/api/leads`, ~l.106)
- Modify: `components/HomeContactForm.tsx` (mismo `fetch`)
- Modify: `app/api/leads/route.ts`
- Test: `app/api/leads/route.test.ts`

**Interfaces:**
- Consumes: `leadLocale`, `marcaIdioma` (Tarea 1); `useLocale()` de `lib/i18n/client`.
- Produces: `POST /api/leads` acepta `locale?: 'es' | 'en'` (`z.enum(LOCALES).optional()`).

- [ ] **Step 1: Tests** en `route.test.ts`, siguiendo los mocks que ya usa:
  - `it('guarda el idioma de la página')`: body con `locale: 'en'` → el insert lleva `locale: 'en'`.
  - `it('un formulario viejo sin idioma guarda castellano')`: sin `locale` → el insert lleva `locale: 'es'`.
  - `it('el email al equipo dice que habla inglés')`: con `locale: 'en'`, el html enviado contiene `Habla inglés`; con `'es'` no.
  - `it('un idioma desconocido no tira el lead')`: `locale: 'pt'` → 400 de validación (es lo que hace zod con el resto del body; el formulario nunca lo manda).
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** En la ruta, `locale` va en el insert junto a `ref` y `visitor_id` (el primer intento). El reintento por `42703` sigue sacando esas columnas extra, ahora también `locale`. Agregar `marcaIdioma` al email al equipo. En los dos formularios, `locale` sale de `useLocale().locale`.
- [ ] **Step 4:** `pnpm vitest run app/api/leads lib/i18n` → PASS (el guardián incluido).

---

### Task 4: el chat en el idioma del comprador

**Files:**
- Modify: `components/chat/ChatWidget.tsx` (body del POST, ~l.191; avisos de 429/503, ~l.205)
- Modify: `app/api/chat/[slug]/route.ts`
- Modify: `lib/whatsapp-bot/web/chat.ts` (`turnoChatWeb`)
- Modify: `lib/whatsapp-bot/ia/prompt.ts` (`armarSystem`)
- Modify: `lib/whatsapp-bot/web/lead.ts` (`DatosAvisoWeb`, `planearLeadWeb`)
- Modify: `lib/whatsapp-bot/web/repo-web.ts` (`registrarAvisoWeb`: le pasa el idioma a `textoAviso` y a `emailNuevoLead`)
- Modify: `lib/i18n/messages/{es,en}/resto.ts` (dos claves nuevas)
- Test: `lib/whatsapp-bot/ia/prompt.test.ts`, `lib/whatsapp-bot/web/lead.test.ts`, `lib/whatsapp-bot/web/chat.test.ts`, `components/chat/ChatWidget.test.tsx`, `app/api/chat/[slug]/route.test.ts`

**Interfaces:**
- Consumes: `textoAviso({ idioma })`, `emailNuevoLead(…, d.locale)` (Tarea 2); `conIdioma` de `lib/i18n/path`.
- Produces:
  - Body del POST `/api/chat/[slug]`: `idioma?: Locale`.
  - `turnoChatWeb(i: { …; locale: Locale })`; `i.sitio` llega ya con el idioma (`conIdioma(await projectCanonical(slug), locale)`).
  - `armarSystem(ficha, bot, nombreProyecto, canal, idiomaPagina: Locale = 'es')`: en el canal web agrega una línea: respondé en el idioma en que escribe el cliente; si no se puede saber (por ejemplo un saludo de una palabra), en el idioma de la página (`castellano` o `inglés`). En WhatsApp no cambia nada.
  - `DatosAvisoWeb.locale: Locale`; `planearLeadWeb` pone `locale` en el insert. En un update **no** lo toca (el lead ya tiene su idioma).
  - Link a la ficha que manda el bot: con `lang=en` cuando el idioma es inglés.
  - Claves `resto.chat.errorMuchos` ("Mandaste muchos mensajes seguidos. Esperá unos minutos y seguimos.") y `resto.chat.errorNoDisponible` ("El chat no está disponible en este momento."), con su inglés.

- [ ] **Step 1: Tests**
  - `prompt.test.ts`: `it('en la web responde en el idioma del cliente, por defecto el de la página')`: el texto del system web con `'en'` contiene `inglés` y la indicación de responder en el idioma del cliente; con `'whatsapp'` el system es idéntico al de hoy.
  - `lead.test.ts`: `it('el lead nuevo guarda el idioma')` (insert con `locale: 'en'`); `it('completar un lead existente no le cambia el idioma')` (`cambios` sin `locale`).
  - `chat.test.ts`: `it('en inglés los links a unidades y a la ficha van en inglés')`: con `sitio: 'https://x.test/en'` y `locale: 'en'`, `linkUnidad` da `https://x.test/en/edificio/…` y `fichaUnidadPdf` contiene `lang=en`.
  - `route.test.ts`: `it('pasa el idioma al turno y lo agrega al sitio')`; `it('sin idioma, castellano')`.
  - `ChatWidget.test.tsx`: `it('manda el idioma de la página')` (con `LocaleProvider locale="en"` el body lleva `idioma: 'en'`); `it('el aviso de demasiados mensajes sale del diccionario')` (con 429, en inglés se ve el texto en inglés y no el del servidor).
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. El widget deja de mostrar `data.error` del servidor en 429/503 y usa las dos claves nuevas.
- [ ] **Step 4:** `pnpm vitest run lib/whatsapp-bot components/chat app/api/chat lib/i18n` → PASS.

---

### Task 5: el equipo ve el idioma en Consultas

**Requisito:** el usuario ya corrió el SQL de la Tarea 1 (la bandeja pide la columna).

**Files:**
- Modify: `lib/company/consultas-data.ts` (`COLUMNS`, `CompanyLead`, el mapeo ~l.99)
- Modify: `app/admin/(authenticated)/(empresa)/consultas/ConsultasView.tsx` (fila de la lista, ~l.640, y cabecera del detalle)
- Modify: `lib/lead-display.ts` (`whatsappGreeting`)
- Test: `lib/company/consultas-data.test.ts` (o el test del mapeo que exista), `lib/lead-display.test.ts`, `app/admin/(authenticated)/(empresa)/consultas/ConsultasView.test.tsx`

**Interfaces:**
- Consumes: `leadLocale` (Tarea 1).
- Produces: `CompanyLead.locale: Locale`; `whatsappGreeting(l: { name; unitName; projectName; locale?: Locale })`.

- [ ] **Step 1: Tests**
  - Mapeo: `locale: 'en'` en la fila → `'en'`; columna ausente o `null` → `'es'`.
  - `ConsultasView.test.tsx`: `it('marca EN a quien escribió en inglés')`: un lead `locale: 'en'` muestra `EN` con `title="Habla inglés"`; uno en `'es'` no muestra marca.
  - `lead-display.test.ts`: `it('el saludo de WhatsApp va en inglés al que habla inglés')`: `whatsappGreeting({ name: 'John Doe', unitName: 'A-3', projectName: 'Torre Sol', locale: 'en' })` → `Hi John! I'm writing about your inquiry on unit A-3 at Torre Sol.`; sin `locale`, el saludo en castellano de hoy.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. La marca usa el `Badge` de `components/admin/panel-ui` (mismo estilo que los de la fila). El saludo es al comprador, por eso no cuenta como "texto al equipo".
- [ ] **Step 4:** `pnpm vitest run lib/company lib/lead-display.test.ts "app/admin/(authenticated)/(empresa)/consultas"` → PASS.

---

### Task 6: ficha PDF en el idioma de la página

**Files:**
- Create: `lib/i18n/messages/es/ficha.ts`, `lib/i18n/messages/en/ficha.ts`; registrarlos en `lib/i18n/messages/es.ts` y `en.ts`
- Modify: `data/project-repository.ts` (`getSiteProject`)
- Modify: `lib/ficha/content.ts` (`FichaInput`, `buildFichaContent`, `fichaDate`, `unitSpecLines`, `parkingSpotSummary`, `planRow`, filas de proyecto académico, `qrLead`)
- Modify: `lib/ficha/FichaDocument.tsx` (los títulos de sección y avisos salen de `content.labels`)
- Modify: `lib/ficha/href.ts` (`fichaHref`), `components/unit/DownloadFichaButton.tsx`
- Modify: `app/api/ficha/[slug]/[unitId]/route.tsx`
- Modify: `lib/i18n/sin-texto-fijo.test.ts` (sumar `lib/ficha/FichaDocument.tsx` a la zona `resto`)
- Test: `lib/ficha/content.test.ts`, `lib/ficha/href.test.ts`, `lib/ficha/FichaDocument.test.tsx`, test de la ruta si existe

**Interfaces:**
- Produces:
  - `getSiteProject(slug: string, locale?: Locale)`: sin `locale`, el del header como hoy; con `locale`, ese. La caché de React (`cache`) queda por `(slug, locale)`.
  - `FichaInput.locale: Locale` (default `'es'` en quien lo arma). `buildFichaContent` traduce con `crearT(locale)` y las etiquetas de `lib/` con su parámetro `locale` (`getProjectTypeConfig(…, locale)`, `INDEX_LABEL` → la etiqueta del índice en el idioma, etc.).
  - `FichaContent.labels: Record<'datos'|'comodidades'|'ambientes'|'otrasPlantas'|'galeria'|'planes'|'amenities'|'entorno'|'verMapa'|'fichaProyecto'|'consultaPrecio'|'borrador'|'legal', string>`.
  - `fichaDate(now: Date, locale: Locale = 'es')`: `es` → `DD/MM/AAAA`; `en` → `MM/DD/YYYY`, los dos en hora de Argentina.
  - `fichaHref(slug, unitDbId, ref, locale: Locale = 'es')`: agrega `lang=en` solo en inglés.
  - Ruta: lee `?lang=`; si es `'en'` **y** el proyecto lo tiene activo (`project.locales.includes('en')`), usa inglés: `getSiteProject(slug, 'en')`, `unitUrl` con `/en` (`conIdioma`), contenido y QR en inglés. Si no, castellano. La redirección a `?v=` conserva `lang` (ya conserva la query entera).
- Consumes: `crearT` de `lib/i18n/t`, `conIdioma` de `lib/i18n/path`.

- [ ] **Step 1: Tests**
  - `content.test.ts`: `it('en inglés etiquetas, fecha y aviso del QR van en inglés')` (`labels.datos === 'Details'` o la traducción elegida, `today` en `MM/DD/YYYY`, `qrLead` en inglés); `it('en castellano no cambia nada')` (snapshot o comparación con el contenido de hoy).
  - `href.test.ts`: `fichaHref('x','u',null,'en')` → `/api/ficha/x/u?lang=en`; con ref → `?ref=…&lang=en`; en castellano igual que hoy.
  - Ruta: `it('lang=en en un proyecto sin inglés da la ficha en castellano')`; `it('lang=en en un proyecto con inglés pide el proyecto en inglés y el QR va a /en')`.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. Las claves del diccionario van en `ficha.*`. El botón de descarga pasa `useLocale().locale`.
- [ ] **Step 4:** `pnpm vitest run lib/ficha lib/i18n app/api/ficha components/unit` → PASS. `pnpm tsc --noEmit` → sin errores.
- [ ] **Step 5:** Prueba real: en el server local, bajar la ficha de una unidad del proyecto que tenga inglés y abrir el PDF (títulos, fecha, QR a `/en`).

---

### Task 7: emails de avance de obra y baja en el idioma del lead

**Files:**
- Modify: `lib/progress-email.ts` (`buildProgressEmail`)
- Create: `lib/progress-email-locale.ts` (selección de la versión traducida de la novedad)
- Modify: `app/api/admin/project/progress-notify/route.ts`
- Modify: `lib/unsubscribe-token.ts` (`unsubscribeUrl`), `app/api/leads/unsubscribe/route.ts`
- Test: `lib/progress-email.test.ts`, `lib/progress-email-locale.test.ts`, `app/api/admin/project/progress-notify/route.test.ts`, test de la baja si existe

**Interfaces:**
- Consumes: `leerFilas(sb, projectId, 'en')` y `FilaTraduccion` (`lib/i18n/contenido/repo`); `huella` (`lib/i18n/contenido/campos`); `traducirProyecto(projectId, { modo: 'panel' })` (`lib/i18n/contenido/ejecutar`); `formatUpdateDate(iso, locale)`; `conIdioma`.
- Produces:
  - `buildProgressEmail({ …; locale?: Locale })`: en inglés, asunto `Construction update · {proyecto}`, "Construction progress", "Estimated delivery", "See the full update", y el pie "You're receiving this email because you asked for updates on this project. Unsubscribe." (texto fijo de email: va en el archivo, no en el diccionario del sitio).
  - `novedadEnIngles(progress: ConstructionProgress, update: ConstructionUpdate, filas: FilaTraduccion[]): { progress: ConstructionProgress; update: ConstructionUpdate } | null`: reemplaza `title` (`obra:novedad:<id>:title`), `body` (`…:body`) y `deliveryEstimate` (`obra:entrega`) solo con traducciones vigentes (`fuente_hash === huella(texto actual)`). Devuelve `null` si falta alguna de las que la novedad necesita (título siempre; cuerpo y entrega solo si tienen texto).
  - `unsubscribeUrl(origin, leadId, locale: Locale = 'es')`: agrega `&lang=en` en inglés. La página de baja responde en ese idioma (`lang` del `<html>` incluido).
- Decisión (el spec la deja al builder): si a un lead en inglés le falta la traducción, la ruta corre **una** vez `traducirProyecto(projectId, { modo: 'panel' })` y vuelve a leer las filas. Si sigue faltando (o la corrida da `ocupado`/`error`), a esos leads les va **el email entero en castellano**. Nunca mezclado. Anotarlo en un comentario de la ruta.

- [ ] **Step 1: Tests**
  - `progress-email-locale.test.ts`: con todas las vigentes → reemplaza los tres; con la del título vieja (huella de otro texto) → `null`; novedad sin cuerpo y sin entrega → alcanza con el título.
  - `progress-email.test.ts`: `it('en inglés, texto fijo y fecha en inglés')`; `it('en castellano igual que hoy')`.
  - `route.test.ts`: `it('a cada lead en su idioma')` (un lead `'es'` y uno `'en'` reciben asuntos distintos; el de inglés, link a `/en` y baja con `lang=en`); `it('si la traducción falla, el lead en inglés recibe el castellano')`.
  - Baja: `it('con lang=en responde en inglés')`.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. La ruta lee `id, email, locale` de los leads; solo lee traducciones (y solo intenta traducir) si hay algún destinatario en inglés. Si la ruta no declara `maxDuration`, poner `export const maxDuration = 60` (la traducción puede tardar).
- [ ] **Step 4:** `pnpm vitest run lib/progress-email app/api/admin/project/progress-notify app/api/leads` → PASS.

---

### Task 8: sugerencia "View this site in English"

**Files:**
- Create: `components/i18n/SugerenciaIdioma.tsx`
- Modify: `components/i18n/LanguageSwitcher.tsx` (al elegir un idioma, lo recuerda)
- Modify: `components/ui/ProjectChrome.tsx` (monta la franja arriba del contenido; no en modo embed)
- Modify: `lib/i18n/messages/{es,en}/sitio.ts` (claves `sitio.sugerencia.ver`, `sitio.sugerencia.cerrar`)
- Test: `components/i18n/SugerenciaIdioma.test.tsx`, `components/i18n/LanguageSwitcher.test.tsx`

**Interfaces:**
- Produces:
  - `IDIOMA_ELEGIDO_KEY = 'atrium:idioma-elegido'` (localStorage), exportada desde `SugerenciaIdioma.tsx`. El selector guarda ahí el idioma al hacer clic. Cerrar la franja guarda `'es'`.
  - La franja se ve solo si: la página está en `'es'`, el proyecto tiene `'en'` en `disponibles`, el primer idioma del navegador (`navigator.languages[0] ?? navigator.language`) empieza con `en`, y no hay nada guardado en la clave. Se lee después de montar (`useSyncExternalStore` con `getServerSnapshot` → oculta), así el HTML del servidor nunca la trae.
  - El link lleva a la misma página en inglés (`hrefOtroIdioma`, como el selector) y guarda `'en'`. No redirige sola.
  - El texto se arma con `crearT('en')`: la ven quienes leen inglés aunque la página esté en castellano.

- [ ] **Step 1: Tests**
  - `it('navegador en inglés, página en castellano con inglés activo: aparece')`.
  - `it('no aparece si el proyecto no tiene inglés, si la página ya está en inglés o si el navegador no está en inglés')`.
  - `it('cerrarla la oculta y no vuelve')`: después de cerrar, un render nuevo no la muestra.
  - `it('no aparece si ya eligió idioma en el selector')`: `LanguageSwitcher.test.tsx`, clic en "ES" → la clave guarda `'es'`; la franja no aparece.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. Estilo con el tema del proyecto (`var(--theme-*)`), una línea de alto, botón de cerrar con `aria-label` del diccionario.
- [ ] **Step 4:** `pnpm vitest run components/i18n lib/i18n` → PASS.

---

### Task 9: cierre

- [ ] **Step 1:** `pnpm tsc --noEmit` y `pnpm vitest run` completos → sin errores.
- [ ] **Step 2:** `pnpm eslint` sobre los archivos tocados → sin errores nuevos.
- [ ] **Step 3:** Prueba en el navegador (server local, proyecto con inglés activo): `/en` → chat en inglés con un link de unidad a `/en`; formulario en `/en` → la consulta aparece en Consultas con `EN`; ficha desde `/en` en inglés; navegador en inglés en la versión castellana → franja; cerrar → no vuelve.
- [ ] **Step 4:** Actualizar la memoria `multi-idioma` (etapa 3 hecha, qué SQL quedó corrido, decisión del email sin traducir) y avisar al usuario para el commit.
