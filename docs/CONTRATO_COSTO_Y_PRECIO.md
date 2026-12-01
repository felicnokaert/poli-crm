# Contrato: un solo costo y un solo precio minorista

01/12/2026 · Pedido de Felipe: «Un solo costo minorista; luego en Stock se establecen también las condiciones mayoristas».

Ganancia de Mercado Libre, Productos, Presupuestos y Stock tienen que leer **las mismas fuentes**. Nadie guarda copias de costos ni de precios.

## 1. Costo por SKU

- **Fuente única: `product_costs`.** Hay una fila por SKU: `sku`, `cost`, `currency` (USD o ARS), `source`, `company`, `updated_by`, `updated_at`.
- **Prioridad: compra > contabilium > manual.**
  - **compra**: se guarda al recibir una orden de compra con costo (`purchase-store.js`). Nada lo pisa.
  - **contabilium**: lo copia el cron `contabilium-costos` cada madrugada (CostoInterno). Pisa al manual, nunca a compra (`lib/contabilium.mjs`, ajustado en este PR).
  - **manual**: se carga en Stock → Precios y condiciones → Motor → «Costos a mano». Solo se guarda si el SKU no tiene costo de compra ni de Contabilium; si lo tiene, avisa cuáles saltó.
- **Lectura**:
  - con la vista `v_costo_sku` (sku, costo, moneda, fuente, prioridad, empresa, cargo, actualizado);
  - o con `costIndex()` de `src/product-costs.mjs`.
- **Pasar a USD**: si está en ARS, se divide por el dólar BNA del día (`/api/dolar`), con `costUsd(row, legado, rate)` de `src/pricing-engine.mjs`.
- **Kits de Dosificado**: su costo se calcula con `kitCost()` (suma de componentes por kilo) de `src/product-costs.mjs`. No se guarda.
- Los costos viejos del motor (`crm_system_status` → `pricing-engine.detail.costs`) quedan solo como respaldo de lectura. Hoy no hay ninguno cargado.

## 2. Precio minorista

- **Fuente única: la lista vigente.**
  - `variant_prices` confirmado en una `price_lists` vigente que no es mayorista ni distribuidor (hoy «Catalogo Maestro»), tramo desde 1 unidad.
  - Si hay varias filas para el mismo SKU, vale **la última cargada**.
  - Importe **final con IVA en USD**; neto = final / (1 + IVA).
- **Lectura**: con la vista `v_precio_minorista` (sku, variant_id, nombre, precio_final_usd, iva, precio_neto_usd, lista, lista_id, cargado, cargo), o con `pickRow(rows, 'minorista', 1)` de `src/quote-model.mjs`, que es lo que usa Presupuestos.
- **El motor de precios propone** desde el costo (margen por familia o marca, tipo de cliente, cantidad, forma de pago y redondeo).
- **Pendiente:** «Aplicar a la lista», que va a agregar una fila nueva en `variant_prices` de la lista minorista con quién y cuándo. No borra la anterior: la vista toma la última.

## 3. Condiciones mayoristas (todas en Stock → Precios y condiciones)

- **Listas mayoristas por marca**: `price_lists` con «Mayorista» en el nombre (Penosil, Resinplast) y sus `variant_prices`.
- **Por cantidad**: los tramos de `variant_prices` (`min_quantity`/`max_quantity`) y `commercial_rules` (familia, pack, cantidad).
- **Por forma de pago**: `payment_policies` (descuento o recargo sobre el total).
- **Mínimo mayorista por marca**: `wholesale_order_policies` (USD neto).
- **Por tipo de cliente**: los parámetros del motor (consumidor final, aplicador, revendedor, distribuidor).

## 4. Ganancia por canal (Felipe, 01/12)

Todo por unidad, sin IVA, en USD (o en pesos con el dólar BNA del día), con el **mismo costo** del punto 1.

| Canal | Ganancia |
|---|---|
| Directo (presupuesto o factura) | precio − costo |
| Mercado Libre | precio de ML − comisión − envío − costo |
| Shopify | precio − costo (− comisión de cobro, si se carga) |

- La comisión y el envío de Mercado Libre **no se duplican ni se recalculan**: se leen de `ml_item_economics`. `fee_per_unit` es el `sale_fee` real de los últimos 30 días y `shipping` es el envío que paga el vendedor.
- Si falta la comisión o el envío, la ganancia queda «sin medir». Nunca se cuenta como 0.

## 5. Qué tiene que adaptar cada uno

| Pantalla | Dueño | Qué lee hoy | Qué tiene que leer |
|---|---|---|---|
| Stock → Costos y kits | Logística | `product_costs` + `kitCost` | Igual. Ya cumple. |
| Stock → Motor de precios | Logística | Antes, sus propios costos | `product_costs`. **Hecho en este PR.** |
| Presupuestos | Logística | Listas vigentes con `pickRow` | Igual. Ya cumple. |
| Ganancia de Mercado Libre (Stock y ganancia) | CRM | Costo de `product_costs` o costo a mano por publicación | `v_costo_sku`. El costo a mano por publicación tendría que pasar a «manual» del SKU (o quedar solo si el SKU no tiene costo). Las publicaciones con variantes, por el SKU de cada variante. |
| Productos (precios lado a lado) | CRM | Lista del cotizador + `product_costs` | `v_precio_minorista` y `v_costo_sku`, para que margen y precio den igual que en Presupuestos. |
| Regla Shopify = ML − 10 % | CRM | Precio de ML | Sigue siendo una **regla de canal**. La comparación «lista vs canal» usa `v_precio_minorista`. |

## 6. Para aplicar (con OK de Felipe)

- `supabase/migrations/20261201_costo_precio_unico.sql`: solo crea las dos vistas y les da lectura. No cambia datos.
- El cambio de prioridad (Contabilium pisa al manual) corre desde la próxima madrugada, una vez publicado el código.
- **Pregunta abierta para Felipe:** con una fila por SKU, el costo a mano solo vale si Contabilium no tiene ese SKU. Si prefiere que lo cargado a mano mande sobre Contabilium, se cambia una línea: el cron vuelve a respetar «manual», y la prioridad queda compra > a mano > Contabilium.
