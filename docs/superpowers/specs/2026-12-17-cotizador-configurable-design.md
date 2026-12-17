# Simulador de cuotas configurable por proyecto (2026-12-17)

## Por qué
Un cliente necesita que el cotizador del sitio use TNA 12 %, precios en dólares y un anticipo mínimo de USD 100.000 que el comprador no pueda bajar. Lo mismo tiene que poder configurarse para cualquier proyecto, en dólares o en pesos.

## Qué se configura (admin → Configuración → «Calculadora financiera»)
| Campo | Valores | Columna |
|---|---|---|
| Moneda | la de cada unidad / USD / ARS | `currency` (null = la de cada unidad) |
| Tipo de tasa | TNA / TEA | `rate_type` |
| Tasa | % anual (0–1000) | `interest_rate` |
| Cuotas máximas | 1–600 | `max_installments` (reemplaza a `max_years`, que se sigue escribiendo) |
| Anticipo mínimo | % del precio o monto fijo | `down_payment_mode`, `min_down_payment` (%), `min_down_payment_amount` |

## Cómo calcula (lib/mortgage.ts, una sola cuenta)
- Sistema francés, cuota mensual fija.
- La tasa mensual con TNA es TNA/12; con TEA es (1+TEA)^(1/12) − 1.
- El anticipo mínimo es el % del precio, o el monto fijo (nunca más que el precio).
- Las opciones de cuotas son hasta 5 pasos redondos (3, 6, 12, 24…) que terminan en el máximo.

## Qué ve el comprador
Lo mismo en los tres lugares: la sección Cotizador del sitio, el modal de la ficha (escritorio) y el bloque de cuota (celular).
- **Anticipo:** un campo en la moneda del simulador, que arranca en el mínimo.
  - Si pone menos, no se muestra la cuota y aparece «El anticipo mínimo es …».
  - Al salir del campo vuelve al mínimo.
  - Si pone más que el precio, queda en el precio.
- **Cantidad de cuotas:** elige hasta el máximo.
- **Tasa:** se muestra («TNA 12 %») pero no se elige. Antes el Cotizador dejaba elegir 6,5/7/8 %, y eso se sacó.
- **Moneda fijada:** los modelos o unidades en otra moneda no entran en el simulador, porque un mínimo en dólares no se compara con un precio en pesos. Los planes de pago en pozo van en % y no cambian.

## Compatibilidad
- `/api/settings` y el bot leen con `select('*')`, así que funcionan antes y después del SQL.
- Sin las columnas nuevas, el plazo en años pasa a cuotas (×12) y la tasa se toma como TNA.
- Guardar desde el admin necesita el SQL (bloque «Simulador de cuotas configurable» de `supabase/schema.sql`).
