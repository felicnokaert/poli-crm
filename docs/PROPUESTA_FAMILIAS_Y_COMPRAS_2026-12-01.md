# Propuesta: familias únicas + Compras completo (01/12) — SOLO PROPUESTA, no se tocó ningún dato

## A. Una sola lista de familias → subfamilias (catálogo, Stock, Conteo y Productos)

### De dónde sale
- **Catálogo maestro de Felipe** (`Catalogo_Maestro_Vigente_24ago_v5`, hoja «Listas»): 12 familias y unas 40 subfamilias. Es la base: ya clasifica 1.792 productos y el catálogo del CRM (`catalog_products.family/subfamily`) la copió casi igual.
- **Prospección** (`PROSPECT_FAMILIES` en `src/prospect-model.mjs`): Penosil, Carrozados, Carrozados Imperpur, Planchas, Resinplast, PURMAC, Poliurea, Poliuretano, Baldes, Adheplast, Química, EPP, Pisos y Almohadas. Son **familias para vender** (a qué rubro le ofrecemos qué), no de producto. Se mapean a la lista de abajo con su `crmFamily`.
- **Conteo** (`catalogo:base`): 40 categorías, muchas repetidas. Pasan a ser solo «dónde está en el depósito»: la familia sale del catálogo por SKU.
- **Diego** (6 grupos) + **correcciones de Felipe** (01/12 16:15): guantes van a EPP; roving va a «Telas y tejidos»; poliurea y recubrimientos van a «Impermeabilizantes»; Resinas y Poliuretano van separadas y no se llaman Resinplast.

### Lista propuesta (12 familias)
| Familia | Subfamilias | Hoy en el catálogo |
|---|---|---|
| **PURMAC** (máquinas) | Máquinas PU · Airless · Fusion · PM 3500 · Bandas y mantas · Repuestos y accesorios | PURMAC 485 (más 3 «sin línea» que van a Repuestos) |
| **EPP** | Guantes · Máscaras y semimáscaras · Mamelucos · Antifaces y anteojos | EPP 113 |
| **Poliuretano** | Rígidos (proyectado e inyección) · Flexibles · Acústicos · Isocianatos y polioles | POLIURETANOS 53 («Membrana» pasa a Impermeabilizantes) |
| **Impermeabilizantes** *(nueva)* | Poliurea fría · Poliurea caliente · Membranas · Recubrimientos industriales (ENECON) | POLIUREA 28 + Membrana (PU 2 y Penosil 7: ver choque 3) |
| **Resinas** *(antes RESINPLAST)* | Resinas epoxi · Resinas náuticas y poliéster · Gel coats · Catalizadores · Cargas y aditivos · Desmoldantes y ceras · Diluyentes y solventes · Pigmentos · Moldes y siliconas para moldes · Pinceles y rodillos · Accesorios (mezcladores, vasos, surf) | RESINPLAST 416 menos «Fibras y Tejidos» |
| **Telas y tejidos** *(nueva, Felipe)* | Roving y fibra de vidrio · Telas de vidrio · Telas plásticas y lonas | «Fibras y Tejidos» 15 + Telas/lonas/PVC de Conteo |
| **Penosil** | Espumas · Siliconas · Adhesivos · Limpieza | PENOSIL 112 |
| **Carrozados** | Herrajes · Cortina PVC · Burletes · Revestimiento térmico · Placas PRFV · Planchas de PU · Adheplast | CARROZADOS 98 |
| **Baldes** | Con tapa · Sin tapa · Económicos · Tapas | Baldes 238 (sin subfamilia) |
| **Almohadas** | (una) | 33 |
| **Pisos** | Goma · Felpudos | 11 |
| **Hogar / Importados** | (COMARG) | Otros 24 (la mayoría) |

Lo que no es producto (mano de obra, servicios, ajustes) queda en **«Servicios (no es stock)»**, fuera de Stock. Ya existe la hoja «Excluidos» del maestro.

### Diego habla de «FOAM FACTORY / BENOSILIO» y «COMARG»
Son **empresas** (razones sociales de Contabilium), no familias. En Stock eso ya es el filtro **Empresa**. Propuesta: no mezclarlo con familia. Así, un balde es «Baldes» aunque lo venda Foam Factory.

### Choques para que decidan Felipe y Diego
1. **Planchas/placas de PU**: Diego las pone con Foam Factory, Prospección como «Planchas» (Poliuretano) y el catálogo en Carrozados. Propuesta: subfamilia de **Carrozados**, porque se venden para cámaras y furgones.
2. **PRFV (placas)**: Carrozados (catálogo) o Telas y tejidos. Propuesta: Carrozados, porque son placas terminadas, no tela.
3. **Membranas Penosil** (Aqua Barrier 708, 7 SKU): ¿Penosil, porque es la marca, o Impermeabilizantes, por la función? Propuesta: **Impermeabilizantes**, con la marca visible en el nombre.
4. **Surf** (19 en Conteo: quillas, cajoneras): propuesta Resinas → Accesorios. Si se venden aparte, que sean su propia subfamilia «Surf».
5. **Prefijos que se repiten**: GC (Gel coat contra un importado), PM1800M (es EPP con prefijo PM) y un PM en Solventes. Se resuelven por SKU, no por prefijo.
6. **Conteo tiene 3 «Recubrimientos»** (uno mal escrito) y 2 «Repuestos de máquinas»: se unen solos al pasar a la lista nueva.

### Cómo se aplicaría (cuando haya OK)
- Fuente única: `catalog_products.family` / `subfamily` (CRM). Conteo, Stock y Productos la leen **por SKU**. Conteo deja de tener familias propias: sus categorías quedan como orden del recorrido del depósito.
- Primero un **respaldo** (`docs/backups/`). Después un cambio que **solo actualiza** (sin borrar), familia por familia, con la lista de qué SKU cambia antes de aplicarlo.

### Boceto: Stock → Productos y kits → «Familias»
```
[Productos de Conteo] [Kits] [Familias]                       ← pestaña nueva
┌ Familias ─────────────────────┐ ┌ Resinas › Gel coats (16) ───────────────┐
│ PURMAC                 488 ▸  │ │ ☐ GC1002  Gel coat blanco 1 kg          │
│ EPP                    113 ▸  │ │ ☐ GC1005  Gel coat negro 1 kg           │
│ Resinas                401 ▾  │ │ …                                       │
│   Gel coats             16  ← │ │ [Mover seleccionados a ▾ familia ▾ sub] │
│   Pigmentos            249    │ │                                         │
│   + nueva subfamilia          │ │ Subfamilia: [Renombrar] [Unir con ▾]    │
│ + nueva familia               │ └─────────────────────────────────────────┘
└───────────────────────────────┘
En la ficha de cada producto (Hoja → panel): Familia [▾]  Subfamilia [▾]
```
- **Renombrar**: cambia el nombre en todos sus productos de una vez.
- **Mover**: tildás productos y elegís otra familia o subfamilia.
- **Unir**: la subfamilia A pasa entera a la B (A desaparece).
- Antes de guardar se ve «va a cambiar N productos», y cada cambio queda registrado (quién, cuándo, de qué a qué) para poder deshacerlo.
- Solo administradores.

## B. Compras completo (propuesta corta)

Hoy Compras solo tiene órdenes (`purchase_orders` con `paid` y `paid_at` sueltos, `purchase_order_items` y `purchase_order_events`).

1. **Comprobantes de compra** (factura, remito y nota de crédito del proveedor). Tabla `purchase_documents`: `id`, `order_id`, tipo (FC/RM/NC), número, fecha, proveedor + CUIT, neto, IVA, total, moneda y archivo (bucket privado).
   - Cargar: «Subir comprobante» (foto o PDF). La IA lee proveedor, número, fecha, total y renglones, y propone a qué orden va; **una persona confirma**.
   - Un remito marca lo recibido (lo mismo que hoy «Recibir»). Una NC resta del total a pagar.
2. **Pagos a proveedores**. Se cargan **una sola vez, en Recibos** (ahí ya están las «órdenes de pago», PR #16 de poli-recibos). Compras **solo los muestra** vinculados.
   - Mientras Recibos no esté en esta base: tabla `supplier_payments` con un id que sea el mismo que después usa Recibos: `id uuid` generado acá, `source` = 'compras' | 'recibos', `recibos_id` nulo. Campos: proveedor + CUIT, fecha, importe, moneda, medio, comprobante del pago, y en `supplier_payment_allocations` a qué orden o factura se imputa y cuánto.
   - Cuando Recibos llegue: Recibos **adopta** esas filas (completa `recibos_id`) en vez de crearlas de nuevo. El cruce es por `id`, o por CUIT + fecha + importe para lo que se haya cargado en los dos lados, y se marca para revisar. Desde ahí, Compras **deja de cargar pagos** y solo lee. Nada se duplica.
   - `purchase_orders.paid` pasa a calcularse: pagado = suma de lo imputado ≥ total − NC.
3. **Pantalla**: la orden tiene tres bloques, Pedido · Comprobantes · Pagos, y en la lista los avisos «Recibida sin factura», «Facturada sin pagar» y «Vence el pago».
