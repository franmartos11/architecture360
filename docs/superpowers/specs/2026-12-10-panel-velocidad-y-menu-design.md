# Panel admin: velocidad de carga y menú a la izquierda

Fecha: 2026-12-10. Aprobado por el usuario en el chat ("si").

## Por qué
Las pantallas del panel de empresa y de Plataforma tardan en aparecer: "esta cargando muy lento las cosas". El usuario también quiere que las secciones de la barra de arriba pasen a un menú a la izquierda, "como el resto de la app" (el menú del panel de un proyecto, `ProjectAdminShell`).

## Lo que se midió (2026-12-10)
- Una consulta a Supabase tarda ~200 ms desde la máquina del usuario.
- Antes de mostrar el HTML, el layout `app/admin/(authenticated)/layout.tsx` encadena unas 6 consultas: `getUser`, el perfil, `company_members`, la sesión de soporte, los proyectos de la empresa y el conteo de sin contactar. Además, si es admin global, vuelve a llamar a `getMyCompany`. En total ~1,2 s.
- Las pantallas (Tablero, Consultas, Visitas, Mi empresa, Proyectos, Plataforma) son client components que piden su API en `useEffect`. La API hace otra cadena: `proxy` getUser, getUser, empresa, soporte, proyectos y los datos. En el Tablero, pisos y unidades se piden uno detrás del otro. Total: ~1,5 s más, que recién arrancan después de hidratar.
- Total estimado: ~3 s por pantalla. En `pnpm dev` se suma la compilación de cada ruta la primera vez.

## Objetivos
1. Bajar el tiempo hasta ver los datos a ~1 s por pantalla. Medirlo antes y después con el build de producción.
2. Pasar las secciones de la barra de arriba a un menú a la izquierda con el mismo lenguaje visual que `ProjectAdminShell`.

## No-objetivos
- No cambia lo que muestra cada pantalla ni sus APIs públicas: las APIs siguen existiendo para filtros, recargas y mutaciones.
- No se toca el panel de un proyecto (grupo `(project)`): conserva su menú y el link "Todos los proyectos".
- No se toca la configuración de Supabase (claves JWT, región, plan) ni se corre SQL.
- No hay caché entre requests de datos de negocio, para no mostrar datos viejos.

## Anti-objetivos
- Mostrar datos de otra empresa (sobre todo en modo soporte) o datos de antes de una mutación.
- Pantallas que no muestran nada en lugar de un esqueleto.
- Dos menús laterales a la vez.

## Enfoque elegido
1. **Una sola lectura por request.** `React.cache` sobre `getMyCompany`, `getSupportSession`, `getWorkingCompany` y `companyProjects`, para que el layout y la página compartan resultados. Lo independiente va con `Promise.all`: el perfil y la empresa en el layout, pisos y unidades en el Tablero, el equipo en Consultas.
2. **Los datos vienen con la página.** Cada pantalla se divide en `page.tsx` (server) y una vista cliente. La lógica de cada ruta GET se pasa a una función de servidor que comparten la ruta y la página. La página la llama con los parámetros de la URL y le pasa `initialData` a la vista. La vista solo vuelve a pedir la API cuando cambian filtros o después de una mutación. Pantallas: Tablero, Consultas, Visitas, Mi empresa, Proyectos y Plataforma (Resumen y Empresas).
3. **El número de sin contactar no frena la pantalla.** El layout no lo espera: pasa una promesa al menú, que la muestra con `use()` dentro de `<Suspense>`. `router.refresh()` lo sigue actualizando.
4. **Esqueletos.** `loading.tsx` por pantalla, con los bloques de la pantalla en gris, para que tocar el menú responda al instante.
5. **Menú a la izquierda.** Un componente de menú lateral para empresa y Plataforma, con el estilo de `ProjectAdminShell`: fondo `bg-gray-50`, íconos de trazo, indicador que se desliza (`SlidingIndicator`), número de Consultas y, en el celular, un botón ☰ que lo despliega.
   - Lo montan `(empresa)/layout.tsx` y `plataforma/layout.tsx`.
   - La barra oscura de arriba (`AppShell`) queda con el logo, el botón Plataforma o "← empresa" y la cuenta. Las filas de secciones (escritorio y celular) se van.
   - Los ítems siguen viniendo de `lib/admin-nav.ts`, con los mismos roles y la misma regla de soporte.

### Enfoques descartados
- **Solo paralelizar dentro de las APIs.** Ahorra poco: el viaje extra después de hidratar sigue estando.
- **Caché de datos entre requests (`unstable_cache` / revalidate).** Rápido, pero muestra números viejos después de una mutación y complica el modo soporte.
- **Cambiar `getUser` por `getClaims` en el proxy.** Depende de las claves JWT del proyecto de Supabase, que no se tocan acá. Queda anotado como mejora posible.

## Decisiones del builder (mis decisiones)
- Los nombres de los archivos y las funciones de datos.
- Cómo se ve cada esqueleto: las mismas cajas que la pantalla, en `bg-gray-100 animate-pulse`.
- La sección "Mi cuenta" o el pie del menú: solo si hace falta. La cuenta sigue en la barra de arriba.

## Verificación
- Tests: las rutas siguen pasando sus tests, más tests de las funciones de datos compartidas y del menú (ítems por rol, soporte, activo y número).
- Medición: `pnpm build && pnpm start` con sesión iniciada. Para Tablero, Consultas, Visitas y Plataforma se toma el tiempo hasta ver los datos, antes y después, y se reporta en una tabla.
- Revisión en el navegador a 360 px y en escritorio.
