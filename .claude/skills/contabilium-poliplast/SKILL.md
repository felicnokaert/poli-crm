---
name: contabilium-poliplast
description: Cómo leer e interpretar Contabilium (sistema de facturación) en Poliplast App y PoliRecibos. Usala SIEMPRE que toques facturas, notas de crédito, COT, clientes de Contabilium, ventas por vendedor, ranking, stock o costos traídos de Contabilium, saldos y deudores, o la sincronización con su API, aunque no digas «Contabilium».
---

# Contabilium en Poliplast

## Empresas
Cuatro empresas emisoras, cada una con sus claves en Vercel (`CONTABILIUM_<EMPRESA>_CLIENT_ID/SECRET`):
- POLIPLAST = Poliuretano y Plástico Proyectado
- COMARG = Foam Factory Latam
- FOAMFACTORY = David Alejandro Benosilio
- POLIOCHO = aplicadores

Las ventas de Mercado Libre y Mercado Pago tienen su propio lugar (`contabilium_comprobantes_ml`). En el resto de las cuentas se tratan aparte.

## Tipos de comprobante
- **FC (FCA, FCB, FCC, FCE)**: venta, suma.
- **COT**: venta SIN factura (efectivo, «cuenta promo»). Suma como venta. NO es una cotización, aunque el nombre confunda; ya se corrigió en varios lugares por este error.
- **NC y NCT**: notas de crédito, restan. NCT es la nota de crédito de una COT.
- **ND**: no son productos. No van al ranking.
- El renglón «IMPUESTO INTERNO» no es un producto.

## Monedas
- `IDMoneda` en '12756', '14654' o '57213' = USD. El resto, pesos.
- Precio del producto: si figura en USD, queda en USD; si figura en ARS, se divide por el dólar BNA billete vendedor (`/api/dolar`). `PrecioFinal` de Contabilium SIEMPRE viene en pesos: no lo multipliques por el dólar.
- Prioridad del costo: compra > Contabilium > manual.

## Sincronización (traer solo lo nuevo)
- Lo ya facturado no cambia y no se vuelve a pedir. Los comprobantes van por tramos y, con el historial completo, solo se relee la última semana.
- Cada 5 minutos, en horario de trabajo, se traen los últimos 2 días (`lib/contabilium-recent.mjs`).
- Los renglones de cada comprobante se piden una sola vez (`contabilium_items_seen`).
- Si Contabilium responde 429, esperar y seguir en la próxima vuelta; no reintentar en loop.
- Lo que hoy se relee entero (lista de clientes, conceptos y costos) conviene pasarlo a «solo lo cambiado» cuando la API lo permita.
- Contabilium no tiene avisos automáticos (webhooks): todo es por consulta.

## Vendedores
`IDVendedor` del comprobante → nombre en `crm_system_status` key `contabilium-vendedores`: 19719 Felipe, 20594 Juan, 20224 David, 25011 Brenda, 34829 Ezequiel, 27102 Nahuel, 18003 Francisco y 23320 Adrián. Para vincularlo a un usuario de la app hace falta su mail.

## Emparejar clientes
Primero por CUIT y después por nombre: sin acentos, sin S.A. ni SRL, en cualquier orden. Si no hay CUIT ni nombre que coincida, no se cruza: nunca inventes la coincidencia.

## Lo que la API no da
No expone presupuestos, órdenes de compra ni remitos (devuelven 404). Los recibos tampoco se pueden consultar. Crear comprobantes está sin confirmar: probarlo solo en lectura y con OK de Felipe.
