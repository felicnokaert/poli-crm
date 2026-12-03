# Ventas → Mostrador (plan, 3/12)

Pedido de Felipe: Ezequiel (Resinplast, Mar del Plata) vende mucho por mostrador. Quiere un módulo en Ventas para manejar
todo lo de un mostrador: catálogo con Resinplast primero (y las otras familias a mano), presupuesto con un botón,
«generar remito» para Braian (depósito MdP), respuesta del depósito tipo Rappi («Todo ok» / «Faltantes») y, cuando
Ezequiel acepta, la venta lista para facturar (FC, COT…) con unidad de negocio y punto de venta.

## 1. Qué encontramos antes de programar

- **resinplast-cotizador.netlify.app**: no se pudo abrir desde la sesión en la nube (el dominio no está en la red
  permitida). Falta que Felipe diga qué le gusta de ese cotizador (familias, cómo muestra los productos, el PDF) o que se
  habilite el dominio para mirarlo. Mientras tanto Mostrador usa el catálogo de siempre (`catalog_products/catalog_variants`
  y las listas `price_lists/variant_prices`, en USD, igual que Presupuestos).
- **Catálogo**: familia `RESINPLAST` con 80 productos vigentes y 416 variantes activas (411 productos «excluido» sin
  variantes activas). Otras familias: PURMAC, Baldes, PENOSIL, EPP, CARROZADOS, POLIURETANOS, Almohadas, POLIUREA, Pisos…
- **Presupuestos** (cotizador nativo, `src/QuoteBuilder.jsx`): ya tiene buscador de clientes (cartera + fichas de
  Contabilium), precios por lista/tramo, texto para WhatsApp y PDF. Mostrador reusa el buscador de clientes y las mismas
  reglas de precio (`quote-model.mjs`): importes de lista FINALES con IVA, neto = importe / (1 + IVA), pesos al dólar BNA.
- **Entregas** (`entregas_pedidos`): exige `n_remito` (número de remito de Contabilium) y lo carga el vendedor con el PDF
  del remito. Un pedido de mostrador todavía no tiene remito, así que **no se mete en Entregas**: tiene su propia tabla.
  Cuando el remito/la factura existe en Contabilium, si hay despacho, se carga en Entregas como siempre.
- **Contabilium** (prueba de solo lectura del 1/12, `docs/PLAN_FACTURA_BORRADOR.md`): la única puerta para crear es
  `POST /api/comprobantes/crear` (facturas y, en teoría, COT). **Remitos y presupuestos NO existen en la API** (404).
  Nunca se probó crear nada: el plan es un borrador de prueba con OK de Felipe.

## 2. Conclusión

**Se puede hacer YA (sin escribir en Contabilium)** — y está en la versión 1:
catálogo por familia, carrito, presupuesto por WhatsApp, pedido al depósito, respuesta del depósito (Todo ok /
Faltantes con cantidad por renglón), aceptar o rechazar, y «Listo para facturar» con empresa, punto de venta y tipo,
más el texto para cargarlo a mano en Contabilium y el número de comprobante al final.

**Depende de Contabilium:**
- «Generar remito en Contabilium»: **no se puede** (la API no tiene remitos). El «remito» del mostrador es el pedido
  interno de la app; el remito oficial (si hace falta) se hace a mano en Contabilium.
- «Generar la venta/factura»: posible más adelante con `POST /api/comprobantes/crear` como BORRADOR (Felipe lo emite
  allá), después de la prueba única con su OK (ver PLAN_FACTURA_BORRADOR). Mismo camino serviría para la COT.

## 3. Flujo por pantallas (Ventas → Mostrador)

1. **Vender** (Ezequiel): cliente (cartera o Contabilium; CUIT y teléfono se completan), lista minorista/mayorista,
   depósito (Mar del Plata por defecto) → catálogo con chips de familia (Resinplast primero), búsqueda por nombre/SKU,
   precio USD y en pesos, stock VD/MDQ de Contabilium → carrito con cantidades y total (neto + IVA, final, pesos).
   Botones: **Presupuesto: copiar** / **Presupuesto por WhatsApp** (no guarda nada) y **Mandar al depósito**.
2. **Depósito** (Braian): pedidos «Esperando al depósito» con la nota y el stock por renglón. **Todo ok** de un toque o
   **Faltantes** → «Hay» por renglón (+ nota) → Mandar faltantes.
3. **Mis pedidos** (Ezequiel): con el contador en la pestaña. «Respondió el depósito» muestra hay/faltan por renglón y el
   total con lo que hay → **Aceptar con lo que hay** (el remito se ajusta; lo que queda en 0 sale) o **Rechazar**.
4. **Listo para facturar**: empresa (unidad de negocio), punto de venta (lista por empresa) y tipo (FC / COT; FC pide
   CUIT) → **Copiar para Contabilium** (texto con renglones netos + IVA, totales USD y pesos) → se carga a mano allá →
   número de comprobante → **Marcar facturado**.

Estados: `pendiente` → `respondido` → `confirmado` (o `rechazado`) → `facturado`; `cancelado` antes de facturar.
Nadie borra pedidos: se cancelan. Cada paso queda en `historial` (quién y cuándo).

## 4. Base

Tabla nueva `mostrador_pedidos` (migración `supabase/migrations/20261203_mostrador_pedidos.sql`, **SIN APLICAR**):
renglones con precio congelado (`lineas`), respuesta del depósito (`respuesta`), renglones finales (`lineas_finales`),
unidad, punto de venta, tipo, número de comprobante, nota e historial. RLS: lee y escribe el equipo del CRM; alta solo
a nombre propio. Sin la tabla, la pantalla funciona para presupuestos y avisa «Falta activar».

## 5. Permisos

«Mostrador» es una pestaña de Ventas (`sales.mostrador` en «Qué ve»), **oculta de fábrica** (los administradores la ven
siempre). Se tilda a Ezequiel y a Braian en Equipo y cuentas → Qué ve.

## 6. Avisos

V1: contadores en las pestañas «Mis pedidos» (respondidos + para facturar) y «Depósito» (pendientes) y recarga cada
60 s. Próximo: aviso en la campanita (grupo Ventas) y, si Braian trabaja desde la app de conteo, una pantalla allá
(Entregas en modo conteo o API con clave como `/api/entregas/*`).

## 7. Siguientes pasos (con OK de Felipe)

1. Aplicar la migración y probar con Ezequiel y Braian un pedido de prueba.
2. Mirar resinplast-cotizador.netlify.app y sumar lo que le sirva (PDF propio, familias o subfamilias).
3. Presupuesto en PDF reusando el de Presupuestos (guardarlo como cotización en `sales_quotes`).
4. Factura/COT como borrador en Contabilium cuando la prueba de `comprobantes/crear` salga bien.
5. Descontar stock / reserva en MdP (hoy solo se muestra el stock de Contabilium).
