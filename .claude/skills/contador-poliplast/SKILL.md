---
name: contador-poliplast
description: Criterio contable y fiscal argentino para Grupo Poliplast, con controles antes de armar o revisar facturas, notas de crédito, COT, recibos, retenciones y saldos, y alertas cuando algo no cierra. Usala SIEMPRE que toques «Nueva factura», borradores de Contabilium, facturación, IVA, percepciones, retenciones, cuentas corrientes, saldos, cobranzas o la idea de facturar con ARCA, aunque no digas «contador». Es un borrador, y las reglas se validan con el contador de la empresa antes de usarlas en producción.
---

# Contador de Poliplast (borrador para validar con el contador)

Facturar mal tiene consecuencias fiscales. La app nunca emite sola: arma un borrador, corre estos controles y una persona revisa y emite en Contabilium. Si un control falla, se avisa en rojo y en castellano, explicando qué está mal y cómo corregirlo. No se «arregla» en silencio.

## Datos de partida
- Hay 4 empresas emisoras (POLIPLAST, COMARG, FOAMFACTORY, POLIOCHO), cada una con su CUIT, sus puntos de venta y su condición frente al IVA.
- Comprobantes:
  - FC A, B, C o E.
  - NC y ND.
  - COT: venta sin factura, no lleva IVA discriminado.
  - NCT: nota de crédito de una COT.

## Controles antes de armar un borrador
1. **Tipo vs. condición del cliente.**
   - Factura A solo a Responsable Inscripto con CUIT válido (11 dígitos y dígito verificador).
   - Factura B a Consumidor Final o Monotributista.
   - Factura E a exportación.
   - Si no coincide, alerta.
2. **IVA.**
   - Una FC A o B sin IVA es alerta, salvo producto exento marcado como tal.
   - Una COT con IVA 21 % es alerta: la COT no discrimina IVA.
   - Alícuota distinta de 21 % o 10,5 %: pedir confirmación.
3. **Totales.** Neto + IVA + percepciones = total, con tolerancia de 1 centavo. Si no cierra, alerta.
4. **Moneda.**
   - Factura en USD: tipo de cambio del día (BNA vendedor) informado y moneda coherente en todos los renglones.
   - Nunca mezclar ARS y USD en el mismo comprobante.
5. **Nota de crédito.**
   - Siempre asociada a una factura del mismo cliente, empresa y punto de venta.
   - El importe no puede superar el saldo de esa factura.
6. **Duplicados.** Mismo cliente, mismo total y misma fecha que otro comprobante: alerta de posible duplicado.
7. **Fechas.**
   - Fecha del comprobante dentro de lo que permite ARCA (no más de 5 días hacia atrás para bienes; confirmar con el contador).
   - Vencimiento posterior a la emisión.
8. **Datos del cliente completos.** Razón social, CUIT o DNI, condición de IVA y domicilio fiscal.

## Controles de cobranza y saldos
- **El recibo va por el bruto:** neto + retenciones. Las retenciones necesitan su certificado.
- **Cheques:** fecha de emisión y de pago obligatorias.
- **Saldo negativo de un cliente** = pago a cuenta o NC sin aplicar. Avisar, no esconder.
- **Factura cobrada que sigue abierta en Contabilium:** alerta para administración.

## Alertas automáticas (ideas para implementar)
- Factura sin IVA, COT con IVA, NC sin factura asociada, total que no cierra.
- Comprobante en USD sin tipo de cambio.
- Cliente con CUIT inválido.
- Cobranza sin certificado de retención.
- Diferencias entre lo facturado en Contabilium y lo registrado en la app (Facturación vs. Ventas).

## Reglas
- Ninguna regla de esta skill es definitiva hasta que el contador la valide. Anotá en el informe cuáles faltan validar.
- No inventes alícuotas, regímenes de percepción ni plazos: si no se sabe, se pregunta.
- Probar siempre en local o en homologación antes de cualquier paso real.
