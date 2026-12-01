# Reporte de módulos · Logística, Stock, Compras y Presupuestos

01/12/2026 · Chat de conteo/Logística · Pedido de Felipe por el orquestador: qué hace cada módulo, qué usa, qué corre solo, qué queda a medias y qué se pisa.

Bases:
- **CRM**: Supabase `nghwmtccpovrdtzvllwe`, con las funciones `api/admin-users.js` (action/op) en Vercel.
- **Conteo**: Supabase `coldwrbfxpdfutbekysr`, con Edge Functions y pg_cron.

Este reporte describe el estado **después** del PR #375 (stock-control), que todavía espera el OK.

---

## 1. Stock (Logística → Stock)

Desde el #375 es el **centro de control** de Logística. La pantalla es `src/StockHub.jsx`, que envuelve a `src/StockView.jsx`.

| Vista | Qué hace | Usa |
|---|---|---|
| Hoja de stock | Una fila por producto. Muestra conteo VD/MDQ (último conteo por bulto, con la «i»: quién y cuándo), Contabilium VD/MDQ, ventas 1/3/6/12 meses, última venta y estado (hay / queda poco / sin stock / sin conteo). Los remitos despachados o entregados descuentan del conteo. | `catalog_variants`, `contabilium_ventas_por_codigo`, `crm_system_status` (contabilium-stock), `entregas_pedidos` (90 días); conteo: `kv_store log:*`, `dosif_planillas`, `dosif_lineas`, `dosif_catalogo`, `catalogo:base/extra` |
| Para ajustar | Lo contado contra Contabilium, pasado a la unidad de allá, con tolerancia de 1 u. o 2 %. Exporta un CSV para el ajuste. | igual |
| Revisar | Códigos con stock en Contabilium que no están en el catálogo ni en Conteo. | igual |
| Eliminados | Productos ocultos de las listas (con motivo) y «Volver a mostrar». | `productos_eliminados` (lee el equipo, escribe el admin) |
| Se termina | Lo que se vende y se acaba, descontando lo pedido. Solo con permiso de Compras. | `contabilium_ventas_por_codigo`, `purchase_orders` |
| Ranking de ventas | Productos, rubros o subrubros. FC y COT suman, NC y NCT restan. En USD sin IVA. | `contabilium_items`, `catalog_*`; op `contabilium-items/sync` |
| Costos y kits | Costo por SKU: el de la última orden de compra; si no hay, el de Contabilium. Kits de Dosificado calculados por sus componentes. | `product_costs`, `dosif_catalogo`; op `contabilium/costs` |
| Precios y condiciones | Motor de precios (parámetros, costos a mano y calculadora), precios por producto, cambio por lote, formas de pago y mínimos mayoristas. | `price_lists`, `variant_prices`, `payment_policies`, `wholesale_order_policies`, `ml_items`, `shopify_variants`; action `pricing-engine` |

**Corre solo:**
- `contabilium-stock-1..6`: 3 veces por día, 2 tandas.
- `contabilium-renglones-1..4`: de madrugada.
- `contabilium-costos-1..2`.
- `contabilium-reciente`: pg_cron cada 5 min, lun–sáb de 7 a 21.

**A medias:**
- «Eliminar» solo oculta en Stock y en el Ranking. No da de baja en el catálogo de Presupuestos.
- Felipe quiere que desde Stock también se **sumen productos y se armen kits**. Hoy eso se hace en Conteo → Administración y en Dosificado → Kits, que guardan en la base de conteo.

## 2. Conteo (`src/logistica/Conteo.jsx`)

- **Categorías**: el operario cuenta por bulto, tambor o tira. Guarda en `kv_store` (`log:<dep>:<persona>:<fecha>`).
- **Administración** (solo admin): catálogo de conteo (`catalogo:base` / `catalogo_extra`) y agenda lun–vie. Escribe con las RPC `guardar_admin` y `borrar_admin`.
- Identidad (quién sos y depósito) desde la app (`identidad.js`, `app-sesion`). Expedición no ve Administración.
- Corre solo: el historial a Drive vía Apps Script (por fila), desde la app de Netlify y el cron de conteo.

## 3. Dosificado (`src/logistica/Dosificado.jsx`)

- **Cargar**: planilla del día por depósito. Solo químicos y solo cantidad.
- **Kits**: composición de cada kit.
- **Registros** y **Resumen**.
- Usa `dosif_planillas`, `dosif_lineas`, `dosif_catalogo` y `dosif_movimientos`. RPC: `dosif_borrar`, `dosif_planilla_url`, `dosif_resync_planilla`.
- Corre solo: la planilla de Google se sincroniza por fila (Apps Script).

## 4. Etiquetas (`src/logistica/Etiquetas.jsx`)

- **Escanear**: `etq_escanear`. Avisa si ya estaba escaneada o si el envío se canceló, consultando a ML vía `etiquetas-crm`.
- **Pendientes**: por corte 8/10/12. **Hecho**: con «deshacer».
- **Cortes**: una tarjeta por tramo y el «Total del día». **Histórico**: admin y jefe de logística.
- **Productividad del equipo**: OPT_IN.
- **Devoluciones**: `etq_devoluciones`, RPC `etq_devolucion_guardar` / `etq_devolucion_resolver`, avisos a Brenda y Yuliani.
- Tablas: `etq_escaneos` (con `llegada`), `etq_cortes`, `etq_config` (cortes, calendario, despacho colecta 13 / Flex 14).
- **Corre solo** (conteo, pg_cron):
  - `etiquetas-corte` v10, en el minuto 2 de cada hora: cortes, reporte de las 18, resumen semanal y mensual, llegadas y la hoja «Cortes por día».
  - `etiquetas-vivo`, cada 5 min: el archivo en vivo de Drive.
  - CRM: `devoluciones-1..3`.
- **A medias**: zonas o pasillos en el resumen (espera a Diego) y la hora real de despacho/colecta de ML.

## 5. Entregas (`src/EntregasNativa.jsx` → `entregas/src/nativo.tsx`)

| Submódulo | Qué hace |
|---|---|
| Pedidos | El comercial carga el remito (lectura del PDF) con depósito de salida obligatorio. Estados y archivos (guía, remito firmado). |
| Expedición hoy | Imprimir, despachar, subir la guía y firmar el remito en el celular. Expedición entra con «quién sos». |
| Calendario | Días, feriados y lead time. |
| Tablero del depósito | Pantalla grande con Entregas y Etiquetas en tiempo real. Usa `expedicionApi` contra la base de conteo. |
| Entregas parciales | OPT_IN. Remito contra factura por CUIT o razón social, PV, SKU y cantidad. Asociación en dos pasos con «Deshacer». POLIOCHO 0003 oculto y PANAMERICANA sin descontar stock. Escribe en `entregas_compensaciones`. |
| Pendientes del cliente | Recuadro dentro del pedido con las facturas pendientes de ese cliente. Expedición solo lee. |

- Tablas del CRM: `entregas_pedidos` (+ `_vista`), `entregas_eventos`, `entregas_archivos`, `entregas_roles`, `entregas_expresos`, `entregas_config`, `entregas_compensaciones`.
- APIs `/api/entregas/{config,hoy,calendario,estado,pedido,asignar,sin-asignar,subir-url,registrar-archivo}`.
- En la base de conteo: Edge `entregas-crm` v9, `entregas-seg` v2, `notificar` v5.
- **Dos despliegues**: dentro de Poliplast App (main, automático) y **poli-entregas.vercel.app** (manual, rootDirectory `entregas`).

## 6. Compras (`src/PurchaseOrders.jsx`, `src/Compras.jsx`)

- **Órdenes de compra**: vistas Abiertas, Atrasadas, Pagadas sin recibir y Todas.
  - Proveedor, empresa, depósito, estado (borrador → pedida → en camino → recibida en parte / recibida / cancelada), **pagada, fecha y referencia del pago**, factura, origen y seguimiento.
  - Lectura del documento del proveedor (`purchase-read`).
  - Al recibir, suma al conteo del depósito y actualiza `product_costs`.
- **Qué se termina**: se ve en Stock → «Se termina».
- Tablas: `purchase_orders`, `purchase_order_items`, `purchase_order_events`, `supplier_codes`, `product_costs`; conteo: `kv_store`.
- **A medias**: la lista de proveedores por producto (no existe) y la orden de práctica (hay que borrarla a mano).

## 7. Presupuestos (ex Cotizador, `src/QuoteBuilder.jsx`)

- **Nuevo presupuesto**:
  - Cliente de la cartera o de `contabilium_clientes` (desde el #375).
  - Minorista o mayorista, productos, tramos por cantidad (`commercial_rules`), forma de pago y mínimo mayorista.
  - Stock de Contabilium por depósito, plantillas (`quote_templates`), copiar para WhatsApp, imprimir y PDF.
  - «Coticé hoy». Al pasarlo a «enviada» congela los precios y crea un seguimiento a 2 días hábiles.
- **Historial**: `sales_quotes` / `sales_quote_items` con sus estados.
- Lo que ya compró el cliente: `contabilium_comprobantes` + `contabilium_items` (`quote-client.mjs`).
- Desde el #375 ya no tiene «Calcular precio» ni «Precios y condiciones»: están en Stock.

## 8. App de conteo de Netlify (repo poliplast-app, https://poliplast-conteo-stock.netlify.app)

- Pestañas Conteo, Dosificado, Etiquetas y Entregas (expedición propia vía `entregas-crm`).
- Misma base de conteo y mismas Edge Functions. Historiales en Drive (Apps Script v13) y mails a Diego.
- **Estado**: congelada. Solo se toca por un error grave y con OK de Felipe, con créditos de Netlify limitados. Queda viva mientras el equipo se acostumbra a Poliplast App (CLAUDE.md, 27–28/11).
- Hay un arreglo del parpadeo de Cortes guardado sin publicar.

---

## Tabla de solapamientos

| # | Qué se pisa | Dónde | Qué haría |
|---|---|---|---|
| 1 | **Pago de órdenes de compra** vs **Salidas de caja** | Compras (pagada, fecha, referencia) / Recibos | Que el pago se registre **una sola vez en Recibos** (salida de caja con nº de orden) y que Compras solo **lea** si la orden está pagada. Mientras tanto, link de la orden a la salida de caja. |
| 2 | **Motor de precios** vs **Precios por producto** vs **regla ML − 10 %** | Stock → Precios y condiciones / Productos (Shopify) | Una sola fuente: la **lista vigente** (`variant_prices`). El motor propone el precio desde el costo, y «Aplicar a la lista» lo pasa a la lista. ML − 10 % queda como **regla de canal** que lee esa lista, no como un tercer precio. |
| 3 | **Costos a mano** (motor) vs **Costos y kits** (`product_costs`) | Stock → Precios / Stock → Costos y kits | Un solo costo: `product_costs` con su fuente (orden de compra > Contabilium > a mano). El editor «Costos a mano» del motor escribe ahí como fuente «manual». Así ganancia de ML, Productos y motor usan el mismo número. |
| 4 | **Stock de Contabilium** vs **conteo físico** | Stock | Son dos miradas a propósito: Contabilium es lo contable y el conteo lo físico. Ya se cruzan en «Para ajustar». Falta que el ajuste se haga en Contabilium y que la diferencia se cierre sola en la próxima sincronización. |
| 5 | **App de Netlify** vs **Poliplast App** | Conteo, Dosificado, Etiquetas, Entregas | Dos copias del mismo código y la misma base. Fijar una **fecha de corte**, con un aviso «la app se mudó» cuando Felipe lo decida, y apagar Netlify. Hasta entonces no se le suma nada. |
| 6 | **Entregas dentro de la app** vs **poli-entregas.vercel.app** | Entregas | Dos despliegues del mismo código. El suelto se publica a mano y queda atrás. Si nadie usa el link suelto, redirigirlo a la app. |
| 7 | **Ranking de ventas** vs **Ventas por código** (`contabilium_ventas_por_codigo`) | Stock | Las dos salen de Contabilium. Que la columna Ventas de la hoja use el mismo cálculo que el ranking (FC+COT−NC−NCT) para que no den números distintos. |
| 8 | **Kits de Dosificado** vs **Combos de Productos/ML** | Dosificado / Productos | Un kit es un producto armado en el depósito y un combo es una publicación. Vincularlos por SKU: un combo que es kit toma el costo del kit. |
| 9 | **Catálogo de Conteo** vs **catálogo del CRM** (`catalog_variants`) | Conteo / Stock | Stock ya muestra «Faltan en Conteo / Dosificado». El paso siguiente (pedido de Felipe) es **sumar productos desde Stock** y que eso alimente los catálogos de Conteo y Dosificado. |
| 10 | **Seguimiento de presupuesto** vs **tareas** | Presupuestos / Tareas | Está bien así: el presupuesto crea la tarea y la cierra solo. Sin cambio. |
| 11 | **Pendientes del cliente** (Entregas) vs **Entregas parciales** | Entregas | Es la misma lógica con dos vistas (por pedido y general). Sin cambio, solo cuidar que usen siempre `entregas-parciales.mjs`. |

## Obsoleto o para limpiar

- `src/CotizadorFrame.jsx`: el iframe del cotizador viejo. Nadie lo importa desde el 28/11: se puede borrar.
- `COTIZADOR_URL`: el link al cotizador viejo. Se sacó de Presupuestos en el #375.
- `src/EntregasFrame.jsx`: el iframe viejo de Entregas. Nadie lo importa: se puede borrar.
- La clave del permiso `quoter.precios-y-condiciones` queda con ese nombre aunque ahora viva en Stock. No conviene cambiarla: rompe los permisos guardados.
