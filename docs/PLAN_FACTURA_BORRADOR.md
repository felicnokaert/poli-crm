# Facturación → Nueva factura: borrador en Contabilium (plan, 2/12)

Decisión de Felipe (1/12): **camino seguro**. La app arma un BORRADOR en Contabilium y una persona lo revisa y lo emite allá (pide el CAE). La app nunca pide el CAE ni emite. Por ahora es solo diseño: nada se crea en Contabilium hasta probarlo en local y con OK de Felipe.

## 1. Qué dijo la prueba (Datos → Contabilium, «Probar rutas de creación», 1/12 22:03)

| Ruta | Qué respondió | Lectura correcta |
|---|---|---|
| `/api/comprobantes/crear` | GET 405, `Allow: POST` | **Existe y espera POST.** Es la ruta para crear. |
| `/api/ordenesVenta/crear` | GET 400, `Allow: PUT,POST,GET` | Existe (órdenes de venta). No es una factura: no la usamos por ahora. |
| `/notificador/ecommerce` | GET 405, `Allow: POST` | Existe: alta de ventas de tienda online. No la usamos. |
| `crearBorrador`, `borrador`, `emitir`, `autorizar`, `obtenerCAE`, `notaCredito` (bajo `/api/comprobantes/`) | GET 400 «The request is invalid», `Allow: GET,PUT,DELETE` | **No existen como rutas propias.** El servidor las tomó como `/api/comprobantes/{id}` con un id que no es número (por eso 400 y GET/PUT/DELETE). La primera versión de la prueba las marcó mal como «existe»; ya está corregido. |
| `emitirFE`, `ordenesVenta/emitirFE`, `presupuestos/crear`, `remitos/crear` | 404 | No existen. |
| Entorno de prueba `rest-qa.contabilium.com` | no responde | **No hay entorno de prueba** a nuestro alcance. |

**Hay una sola puerta: `POST /api/comprobantes/crear`.** No hay ruta aparte de «borrador» ni de «emitir» en la API. Que lo creado quede como borrador sale del propio comprobante, no de la ruta.

**Prueba de que los borradores existen en Contabilium:** en los últimos 120 días hay 3 comprobantes de POLIPLAST, `Modo` «Electrónica», **sin CAE y con número `0011-00000000`** (31/10, 10/11 y 26/11; FCA, FCA y FCB). Son borradores guardados sin emitir. O sea, Contabilium guarda borradores y los muestra con número 0 hasta que alguien los emite.

> Ojo, dato a corregir aparte: esos 3 borradores hoy se copian a contabilium_comprobantes y cuentan como ventas (base de clientes, ranking, ventas por vendedor). Hay que excluir `numero` terminado en `-00000000` o sin CAE con Modo Electrónica.

## 2. El molde: campos de un comprobante real (42)

Leídos de `GET /api/comprobantes/{id}`, solo nombres y tipos. Los que importan para crear:

| Campo | Tipo | De dónde sale | Obligatorio (a confirmar con el primer intento) |
|---|---|---|---|
| `IdCliente` | número | `contabilium_clientes.id` (se busca por CUIT del presupuesto o de la entrega) | Sí |
| `TipoFc` | texto: FCA, FCB, FCC… | Se calcula: condición de IVA del cliente (`contabilium_clientes.raw`) × condición de la empresa emisora | Sí |
| `Modo` | texto: «Electrónica» / «Otro» | «Electrónica» para facturas | Sí |
| `PuntoVenta` | número interno (ej. 112391, **no** el «0011») | Tabla de puntos de venta por empresa, a armar con los ids que ya vemos en los comprobantes | Sí |
| `FechaEmision`, `FechaVencimiento` | fecha | Hoy (argentino) y hoy + plazo de pago (`sales_quotes.payment_term_days`) | Sí |
| `CondicionVenta` / `IDCondicionVenta` | texto / id | «Cuenta corriente», «Efectivo», «MercadoPago»… según `sales_quotes.payment_method` | Sí |
| `TipoConcepto` | número | 3 en todos los nuestros (productos y servicios); usar 3 | Sí |
| `IDMoneda`, `TipoDeCambio` | número | Pesos salvo factura en dólares; tipo de cambio = dólar BNA del día (`/api/dolar`). Ids de POLIPLAST: 12661 = pesos, 12756 = dólares (cada empresa tiene los suyos). En dólares sin dólar del día no se manda (3/12, Felipe) | Sí |
| `Items[].IDPlanDeCuenta` | texto | Cuenta contable del renglón: la del producto (concepto); si no tiene, la cuenta «Ventas» (se busca en el plan de cuentas o `CONTABILIUM_CUENTA_VENTAS` en Vercel). Campo visto en el molde de un comprobante real; la ruta del plan de cuentas está SIN PROBAR (3/12, Felipe) | A confirmar |
| `Items[]` | lista | Renglones (abajo) | Sí |
| `Items[].IdConcepto` / `Codigo` | número / texto | SKU del presupuesto o la entrega → concepto de Contabilium (el sync de costos ya trae los conceptos por código) | Sí |
| `Items[].Cantidad`, `PrecioUnitario`, `Bonificacion` | número | `sales_quote_items.quantity`, `unit_amount` (neto sin IVA), descuento del presupuesto | Sí |
| `Items[].Iva` | número (21, 10.5, 0) | `sales_quote_items.vat_rate` | Sí |
| `Inventario` | número (depósito) | Depósito de salida (Villa Domínico / Mar del Plata, `entregas_pedidos.deposito_salida`) | A confirmar |
| `IDVendedor` | número | Vendedor de Contabilium del comercial (Datos → Contabilium → Vendedores; 19719 = Felipe) | No, pero conviene |
| `Observaciones` | texto | Número de presupuesto y de pedido de Entregas | No |
| `RefExterna` | texto | **Id del presupuesto/pedido de la app**: sirve para no crear dos veces el mismo borrador | No, pero lo usamos siempre |
| `fceMiPYME` | booleano | Factura de crédito MiPyME: solo si el cliente y el monto lo exigen (lo decide el contador) | A confirmar |
| `PercepcionIIBB`, `Tributos`, `IDJurisdiccion` | número / lista | **No los calcula la app:** que los complete Contabilium al revisar | No |

## 3. De dónde sale la factura

1. **Desde un presupuesto aceptado del Cotizador** (`sales_quotes` + `sales_quote_items`): cliente, renglones, IVA, forma y plazo de pago. Es la fuente principal.
2. **Desde un pedido de Entregas** (`entregas_pedidos`): cliente, CUIT, depósito de salida e `items`. Sirve cuando no hubo presupuesto.
3. **A mano** en Facturación → Nueva factura, buscando el cliente y los productos del catálogo.

En los tres casos la pantalla muestra el borrador completo antes de mandarlo, con «Mandar a Contabilium como borrador».

## 4. Controles antes de mandar (la app frena o avisa)

Frena (no deja mandar):
- **Factura sin IVA**: algún renglón con IVA vacío o 0 en una FCA/FCB de productos gravados.
- **Cliente sin CUIT o sin ficha en Contabilium**: primero hay que darlo de alta allá.
- **SKU sin concepto en Contabilium**.
- **Total 0 o cantidades negativas**.
- **Ya existe un borrador o factura con la misma `RefExterna`**: se busca antes de crear.
- **Letra incorrecta**: FCA a consumidor final o FCB a responsable inscripto.

Avisa (deja mandar, con confirmación):
- **Existe una COT (venta sin factura) del mismo cliente con el mismo total en los últimos 30 días**: puede ser que se esté facturando algo que ya se registró como COT. Sobre todo si la COT tiene IVA 21 % cargado (COT con IVA = probablemente debía ser factura).
- **Precio distinto de la lista vigente** del cotizador en más de 5 %.
- **Moneda USD sin tipo de cambio del día**.
- **Monto que podría exigir factura de crédito MiPyME** (umbral a confirmar con el contador).
- **Sin vendedor asignado**.

## 5. Cómo se arma (etapas)

1. **Pantalla y armado en local, sin red**: Facturación → Nueva factura arma el JSON del borrador y lo muestra; pruebas con presupuestos reales copiados. No llama a Contabilium.
2. **Un solo borrador de prueba real**, con OK de Felipe en ese momento: un renglón, un cliente de confianza; Felipe lo mira en Contabilium y **lo borra o lo emite él**. Así confirmamos campos obligatorios, que queda como borrador (número `-00000000`, sin CAE) y que la API no lo emite sola.
   - Si la API lo emitiera directo (con CAE), se frena todo y se vuelve a pensar: una factura emitida no se borra, se anula con nota de crédito.
3. **Uso normal**: botón en el presupuesto aceptado y en el pedido de Entregas; el borrador queda vinculado (`RefExterna`) y la app muestra su estado (borrador / emitida, leído en el sync diario).
4. **Después**: notas de crédito (por la misma ruta con `TipoFc` NC y `IdComprobanteAsociado`) y factura de crédito MiPyME, siempre con el contador.

## 6. Qué no hace

- No pide CAE ni emite.
- No calcula percepciones ni retenciones.
- No toca comprobantes existentes (ni PUT ni DELETE sobre `/api/comprobantes/{id}`).
- No se publica nada de esto sin OK de Felipe.
