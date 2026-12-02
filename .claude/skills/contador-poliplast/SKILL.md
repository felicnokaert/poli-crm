---
name: contador-poliplast
description: Criterio contable y fiscal argentino para Grupo Poliplast, con controles de facturas, notas de crédito y débito, COT, recibos, retenciones y saldos, el control de cierre de mes (para no frenar la facturación los primeros días hábiles) y el reporte de lunes y viernes para administración. Usala SIEMPRE que toques «Nueva factura», borradores de Contabilium, facturación, IVA (21 % o 10,5 %), impuesto interno, COT, notas de crédito de Mercado Libre, percepciones, retenciones, cuentas corrientes, saldos, cobranzas, el cierre del mes o la idea de facturar con ARCA, aunque no digas «contador». Es un borrador: las reglas se validan con el contador de la empresa antes de usarlas en producción.
---

# Contador de Poliplast (borrador para validar con el contador)

Facturar mal tiene consecuencias fiscales. La app nunca emite ni corrige sola: lee lo que está en Contabilium, corre estos controles y avisa. Una persona revisa y corrige en Contabilium. Si un control falla, se avisa en rojo y en castellano: qué está mal, en qué comprobante (tipo, punto de venta y número) y cómo corregirlo. No se «arregla» en silencio.

## Datos de partida
- 4 empresas emisoras: POLIPLAST, COMARG, FOAMFACTORY y POLIOCHO. Cada una tiene su CUIT, sus puntos de venta y su condición frente al IVA.
- Comprobantes:
  - FC A, B, C o E, y ND (nota de débito).
  - NC: nota de crédito de una factura.
  - **COT: venta sin factura.** Ningún producto lleva IVA.
    - A veces trae un renglón «IMPUESTO INTERNO» (código IMP.INT o IMPINTERNO): es la forma de cobrar el 10,5 % sin facturar IVA.
    - Ese renglón **es un impuesto**: no suma a la venta, ni al vendedor, ni al ranking, ni al stock (`isInternalTaxLine` en `src/tax-lines.mjs`).
    - Que una COT no tenga ese renglón NO es un error (Felipe, 2/12).
  - NCT: nota de crédito de una COT.
- Dónde está cada dato en la app:
  - `contabilium_comprobantes`: el encabezado.
    - En `raw`, **`ImporteTotalNeto` es el TOTAL con IVA e `ImporteTotalBruto` es el NETO sin IVA**: los nombres de Contabilium están cruzados.
    - Los importes vienen como texto con punto de miles y coma decimal: «1.066.400,00».
  - `contabilium_items`: los renglones, con código, nombre, cantidad y neto. **No trae la alícuota de cada renglón**: el IVA se deduce del encabezado (total ÷ neto).
- Las ventas de Mercado Libre se facturan en Contabilium, de forma casi automática. La app NO copia los comprobantes con origen Mercado Libre o Mercado Pago (ver «Mercado Libre»).

## Control de cierre de mes (pedido de Felipe, 2/12)
Hoy, el primer o los dos primeros días hábiles del mes, los comerciales esperan para facturar porque administración revisa el mes anterior a mano. La idea es que la app haga ese chequeo **solo, todos los días**: el día 1 queda poco o nada por revisar y se factura enseguida.

Controles por comprobante del mes:
1. **IVA según el tipo.** Calcular total ÷ neto:
   - ≈ 1,21 → 21 %.
   - ≈ 1,105 → 10,5 %.
   - ≈ 1 → sin IVA.
   - Otro valor → mezcla de alícuotas o percepciones: mirar a mano.
2. **COT con IVA** (21 % o 10,5 % en cualquier producto): error. Ningún producto de una COT lleva IVA. Noviembre 2026: 1 COT al 21 %.
3. **Factura (FC A/B/E) sin IVA**: error. No debería pasar, salvo factura E de exportación o un producto exento marcado como tal.
4. **Factura al 10,5 %**: solo si TODOS sus productos son de 10,5 % (lo dice el producto en Contabilium).
   - Avisar con la lista de productos, para que administración confirme.
   - Cuando se conozca la lista de productos de 10,5 %, guardarla y comparar solo.
   - Noviembre 2026: 4 facturas al 10,5 %.
5. **NC y ND:** la misma alícuota que la factura que corrigen. Una NC asociada a una COT es NCT y va sin IVA. Medido en noviembre 2026: 5 ND sin IVA (pueden ser intereses: confirmar).
6. **Mezcla de alícuotas o percepciones** que no cierran: mirar a mano.

Siempre decir cuántos comprobantes se revisaron y cuántos quedaron por mirar a mano. Que no haya alertas no prueba que esté todo bien: puede faltar sincronizar.

## Mercado Libre (pendientes para el cierre)
- **Ventas de Mercado Libre sin facturar**: órdenes pagas del mes sin su factura en Contabilium.
- **Devoluciones sin nota de crédito**: un reclamo o devolución con plata devuelta y sin su NC.
- Mercado Libre se factura en Contabilium casi solo. Para cruzar hace falta que la app también lea esos comprobantes (por número de orden, `RefExterna` o `IDVentaIntegracion`), al menos para este control. Es parte del trabajo a construir: no inventar números hasta tenerlo.

## Reporte de lunes y viernes
- Para: Brenda, Nahuel y Juan Manuel, o a quien se elija en la app (lista editable).
- Estado al 2/12: **idea pendiente**. Felipe quiere terminar primero Expedición y Logística; no construirlo hasta que lo pida.
- Contenido, corto y por empresa:
  - comprobantes del mes revisados;
  - errores (COT con IVA, factura sin IVA…) con su número;
  - para confirmar (10,5 %, COT sin impuesto interno, ND sin IVA);
  - Mercado Libre: ventas sin facturar y devoluciones sin NC.
- Terminar con una línea: **«¿Se puede facturar el día 1?»**: sí, o qué falta resolver antes.
- Se manda por mail desde la app (cron de Vercel, como los demás crons). Nunca manda nada a clientes.

## Controles antes de armar un borrador
1. **Tipo vs. condición del cliente.**
   - Factura A solo a Responsable Inscripto con CUIT válido: 11 dígitos y dígito verificador correcto.
   - Factura B a Consumidor Final o Monotributista.
   - Factura E a exportación.
   - Si no coincide, alerta.
2. **IVA:** las mismas reglas del control de cierre. Una alícuota distinta de 21 % o 10,5 % pide confirmación.
3. **Totales:** neto + IVA + percepciones = total, con tolerancia de 1 centavo.
4. **Moneda.**
   - Factura en USD: con el tipo de cambio del día (BNA vendedor) informado.
   - Nunca mezclar ARS y USD en el mismo comprobante.
5. **Nota de crédito:** asociada a una factura del mismo cliente, empresa y punto de venta. No puede superar el saldo de esa factura.
6. **Duplicados:** mismo cliente, mismo total y misma fecha que otro comprobante. Alerta de posible duplicado.
7. **Fechas.**
   - Dentro de lo que permite ARCA: no más de 5 días hacia atrás para bienes (confirmar con el contador).
   - Vencimiento posterior a la emisión.
8. **Datos del cliente completos:** razón social, CUIT o DNI, condición de IVA y domicilio fiscal.

## Cobranza y saldos
- **El recibo va por el bruto:** neto + retenciones. Las retenciones necesitan su certificado.
- **Cheques:** fecha de emisión y de pago obligatorias.
- **Saldo negativo** de un cliente = pago a cuenta o NC sin aplicar. Avisar, no esconder.
- **Factura cobrada que sigue abierta en Contabilium:** alerta para administración.

## Reglas
- Ninguna regla de esta skill es definitiva hasta que el contador la valide. En cada informe, anotá cuáles faltan validar.
- No inventes alícuotas, regímenes de percepción ni plazos: si no se sabe, se pregunta.
- La app solo LEE Contabilium para estos controles. Corregir un comprobante lo hace una persona en Contabilium.
- Probar siempre con datos de un mes cerrado antes de activar el reporte.
