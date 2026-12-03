# Ventas → Mostrador (plan, 3/12)

Pedido de Felipe: Ezequiel (Resinplast, Mar del Plata) vende mucho por mostrador. Quiere un módulo en Ventas para manejar
todo lo de un mostrador: catálogo con Resinplast primero (y las otras familias a mano), presupuesto con un botón,
«generar remito» para Braian (depósito MdP), respuesta del depósito tipo Rappi («Todo ok» / «Faltantes») y, cuando
Ezequiel acepta, la venta lista para facturar (FC, COT…) con unidad de negocio y punto de venta.

## 1. Qué encontramos antes de programar

- **resinplast-cotizador.netlify.app**: (actualizado: ya se leyó, ver sección 9). Falta que Felipe diga qué le gusta de ese cotizador (familias, cómo muestra los productos, el PDF) o que se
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
siempre). Se tilda SOLO a Ezequiel (ver sección 8); Braian responde desde Entregas (expedición).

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

---

## 8. Decisiones de Felipe (3/12, tarde) y qué cambió

1. **Solo Ezequiel y administradores.** «Mostrador» sigue oculto de fábrica y ahora la BASE también lo cuida: la RLS de
   `mostrador_pedidos` usa `puede_usar_mostrador()` = administrador o tilde `sales.mostrador` en «Qué ve». Para Ezequiel:
   `insert into public.module_access (email, module, allowed) values ('ezequiel@grupopoliplast.com.ar', 'sales.mostrador', true) on conflict (email, module) do update set allowed = true;`
2. **Solo Mar del Plata.** El depósito ya no se elige: todo pedido va a Mar del Plata.
3. **Braian es expedición.** La pestaña «Depósito» salió del Mostrador del CRM. Los pedidos le aparecen en **Entregas**
   (arriba de Expedición hoy y de Pedidos) como «Pedidos de mostrador», con «Todo ok» / «Faltantes» y cuánto hay por
   renglón (`entregas/src/components/MostradorDeposito.tsx`). En la app de conteo pasa por la API con clave:
   `GET /api/entregas/mostrador` y `POST /api/entregas/mostrador-respuesta` (`lib/mostrador-deposito.mjs`, mismo
   operador, depósito y registro en `entregas_api_log` que el resto). El depósito no ve precios. Dentro del CRM
   (Entregas embebida) la ven los administradores, leyendo la tabla con su sesión. La función `entregas-crm` de la app
   de conteo tiene una lista de rutas permitidas: hay que sumarle las dos nuevas (parche listo en
   `docs/MOSTRADOR_entregas-crm_conteo.patch`, repositorio poliplast-app).
4. **Línea → empresa y punto de venta.** Resinplast → POLIPLAST 0011 (FE Resinplast). Imperpur → FOAMFACTORY
   (Benosilio) 0008 **a confirmar** (editable, con aviso). Otra → se elige. Tipo FC o COT a elegir.
5. **Caja.** En cada pedido aceptado o facturado: «Cobro en caja» (efectivo, transferencia, tarjeta, Mercado Pago;
   monto en pesos, sugerido = total al dólar BNA; caja). Si existe la caja en Cobros → Cajas (y la persona tiene
   Cobros), se anota el movimiento ahí (`recibos.movimientos_caja`, concepto «cobro»); si no, queda en el pedido como
   «Caja Resinplast (Mar del Plata)». Pestaña nueva **Caja**: total por medio y por día (hoy / 7 días / mes).
   Para crear la caja: Cobros → Cajas → «Nueva caja», nombre «Caja Resinplast (Mar del Plata)», tipo Caja (efectivo),
   moneda pesos, responsable Ezequiel, saldo inicial el real de hoy.
6. **Factura en borrador.** Nada se genera. Ver la sección 10.
7. **Reglas del cotizador de Resinplast** → `src/resinplast-rules.mjs` (sección 9).

## 9. Cotizador de Resinplast (resinplast-cotizador.netlify.app, leído el 3/12)

Una sola página (React embebido) con 65 productos en 11 subfamilias; precios en USD con IVA 21 % incluido; dólar oficial
de dolarapi.com (venta) editable a mano; presupuesto en texto (copiar / WhatsApp) y lista de precios para imprimir (PDF
del navegador) en dos versiones: Consumidor Final (tramos) y Mayorista (precio único). Los precios editados por el
administrador viven en una función de Netlify (`/.netlify/functions/admin-data`).

Reglas traídas al Mostrador (sin tocar precios):
- **Lista automática**: hasta USD 1.815 de compra (a precio minorista, con IVA) es Consumidor Final; desde ahí, TODA la
  compra va a Mayorista (el producto sin mayorista sigue con su precio). Muestra «faltan USD X para mayorista» o el
  ahorro. En el Mostrador es la lista por defecto de la línea Resinplast; se puede forzar minorista o mayorista.
- **Tramos** 0,1 · 1 · 5 · 10 · 25 · tambor/rollo. Si la cantidad no llega al primer tramo con precio, se cobra ese
  primer tramo. (El cotizador de presupuestos del CRM, `pickRow`, en ese caso tomaba el tramo MÁS BARATO: 0,5 kg de
  R-11 salía a precio de tambor. El Mostrador usa `pickTier`; Presupuestos no se tocó.)
- **Subfamilias** (Resinas y catalizadores, Diluyentes, Desmoldantes, Fibras, Cargas, Gel coats, Pinceles, Surf, Otros,
  Resina epoxi, Kits epoxi): chips debajo de la familia Resinplast.
- **Presentación** (tambor 220 kg, rollo 45/50 kg…) y **datos técnicos** por SKU (botón «i»).
- **Dosificación**: con R-11 sugiere catalizador MEK 2 % + acelerador 2 %; con R-29 solo MEK 2 % (aprox., 1 lt ≈ 1 kg;
  se suma con un botón, nada se agrega solo).
- **Presupuesto** con el formato del cotizador («RESINPLAST · Cotización», lista, neto + IVA 21 %, pesos al BNA).
  No se armó un PDF propio: el texto va por WhatsApp; el PDF con logo sigue siendo el de Presupuestos.

Diferencias de precio cotizador público vs lista vigente del CRM (NO se cambió nada):
- **Rodillos** (Antigota 10/22, Epoxi 10/22, Simil Lana 10/17): el cotizador cobra ~11 % más que el CRM
  (ej. Antigota 10 cm USD 3,10 vs 2,795; Epoxi 22 cm 4,39 vs 3,962). Mayorista igual.
- **No existen en el catálogo del CRM** (el cotizador sí los vende): Gelcoat Negro/Blanco/Gris GC1010, Tela 4 oz TN4,
  Tela 6 oz TN6, Roving 330 RV-330, Roving 600 RV-600 y Velo IQ-VL12. Tampoco los productos sin SKU del cotizador
  (gelcoats matricero/UV/colores/sanitario, plugs de surf, baldes, UV, pigmento en pasta, DMA).
- **Adheplast ADHEP**: el CRM tiene solo el tramo desde 1 (14,92) y el mayorista; faltan los tramos 5/10/25
  (13,74 / 12,96 / 10,99).
- **Resina epoxi RE-608-1**: en los dos lados el mayorista (USD 17,70) es MÁS CARO que el minorista (7,87–12,64). Parece
  un error de carga (el cotizador también lo marca como dudoso): conviene revisarlo antes de vender por mayor.
- El resto (resinas, catalizadores, aceleradores, solventes, desmoldantes, fibras FV, telas T22/TI6, cargas, GC1030,
  pinceles, PXB, epoxi, kits epoxi) coincide al centavo.
- Ojo seguridad del cotizador público: la clave del administrador está escrita en el código de la página (cualquiera
  que la mire puede cambiar precios y SKU del cotizador). Conviene moverla a una variable de Netlify.

## 10. Factura o COT como BORRADOR en Contabilium

Lo que sabemos (sin llamar a ninguna ruta de escritura): la API tiene una sola puerta para crear,
`POST /api/comprobantes/crear` (`docs/PLAN_FACTURA_BORRADOR.md`). No hay ruta de «borrador» ni de «emitir»; remitos y
presupuestos no existen en la API (404), así que el remito NO se puede descargar por API. Contabilium sí guarda
borradores (hay 3 de POLIPLAST punto de venta 0011 sin CAE y número `0011-00000000`), pero no sabemos si la API crea
borradores o emite directo (con CAE). Para saberlo hace falta UNA prueba con OK de Felipe en ese momento: un renglón,
un cliente de confianza, `RefExterna` del pedido de mostrador; Felipe lo mira en Contabilium y lo borra o lo emite. Si
sale emitido, se frena todo (una factura emitida solo se anula con nota de crédito). Antes de esa prueba hace falta:
el id interno del punto de venta 0011 (no es «0011»), el `IdConcepto` de cada SKU y el `IdCliente` por CUIT.

## 11. Caja solo en efectivo, pesos y dólares (3/12, noche)

Felipe: el cobro de mostrador es SOLO EN EFECTIVO, con dos cajas en Mar del Plata (Resinplast). En el pedido se elige
moneda (Pesos / Dólares) y monto; va a «Caja Resinplast MdP (pesos)» o «Caja Resinplast MdP (dólares)». Si esa caja
existe en Cobros → Cajas (mismo nombre y moneda), el movimiento se anota también en `recibos.movimientos_caja`
(concepto «cobro»; en dólares con el `tipo_cambio` BNA del momento). Al 3/12 `recibos.cajas` está vacía. Para crearlas
(NO ejecutado; con OK de Felipe, saldo inicial real):

```sql
insert into recibos.cajas (nombre, tipo, moneda, unidad_id, responsable, saldo_inicial, saldo_inicial_fecha, orden, activa, notas)
select t.nombre, 'caja', t.moneda, (select id from recibos.unidades_negocio where codigo = 'POLIPLAST'), 'Ezequiel', 0, current_date, t.orden, true,
       'Mostrador Resinplast Mar del Plata (efectivo)'
from (values ('Caja Resinplast MdP (pesos)', 'ARS', 1), ('Caja Resinplast MdP (dólares)', 'USD', 2)) as t(nombre, moneda, orden)
where not exists (select 1 from recibos.cajas c where c.nombre = t.nombre);
```
