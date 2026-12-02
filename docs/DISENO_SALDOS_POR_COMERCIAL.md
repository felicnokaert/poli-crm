# Saldos por comercial, nativo en Poliplast App (diseño, 2/12)

Pedido de Felipe: limpiar los saldos de PoliRecibos y que cada comercial vea y reciba **sus** deudores, con filtros por comercial, punto de venta, razón social y empresa. Totales en ARS y USD; las notas de crédito restan.
**Se construye recién cuando Recibos esté mudado al esquema `recibos`.** Esto es solo el diseño.

## 1. Lo que hay hoy en la base (leído el 2/12, solo lectura)

- `recibos.comprobantes_cache`: 31.314 comprobantes, con `unidad_id`, `contabilium_id`, `cliente_contabilium_id`, `tipo`, `numero`, `fecha`, `vencimiento`, `total`, `saldo`, `moneda`, `tipo_cambio` y `punto_venta_cb`. **No trae el vendedor.**
- Con saldo mayor a $0,50: POLIPLAST 122, POLIOCHO 106, BENOSILIO 19 y FOAMFACTORY 0. Unos 250 en total: es una pantalla liviana.
- Hay 4 borradores de POLIPLAST (número `-00000000`) en la caché. Tienen que quedar afuera, igual que en el resto de la app (`src/contabilium-draft.mjs`).
- `recibos.unidades_negocio` usa otros códigos que el CRM: BENOSILIO = `FOAMFACTORY` del CRM (David Alejandro Benosilio) y FOAMFACTORY = `COMARG` del CRM (Foam Factory Latam). Hace falta una tabla de equivalencias explícita; no conviene deducirla.
- `recibos.puntos_venta` (9) tiene `numero`, `nombre` y `contabilium_id`, que sirven para el filtro de punto de venta.
- `recibos.clientes` + `clientes_contabilium` (8.262) dan razón social, CUIT, mails y teléfonos.
- **Vendedor:** está solo en `public.contabilium_comprobantes.raw->>'IDVendedor'` (el bloque Vendedores de Datos → Contabilium le pone nombre a cada número; 19719 = Felipe). Muchos comprobantes vienen con 0, sin vendedor.

## 2. A quién pertenece cada deuda (decidido por Felipe, 2/12)

**Dueño = el vendedor ASIGNADO al cliente hoy.** Ve la deuda en su lista, en los totales y en el resumen.

El vendedor asignado sale de, en orden:
1. **Asignación manual** en la ficha del cliente (la carga un administrador o la jefa de ventas).
2. Si no hay: el **vendedor habitual**, o sea el IDVendedor más frecuente en sus facturas de los últimos 12 meses.
3. Si tampoco: **«Sin comercial»**. Lo ve el administrador para asignarlo.

**Aviso a quien facturó.** Si la factura con saldo la hizo otra persona (el IDVendedor del comprobante no es el asignado), esa persona también la ve, pero aparte. Va en una sección «Facturas tuyas de clientes de otro», con el nombre del asignado. Así el asignado le puede preguntar «¿qué pasó? ¿por qué está pendiente?».
- En la fila de la deuda, el asignado ve «Facturó: <nombre>» y un botón **«Preguntarle»**. Arma una consulta interna (nota en la factura + aviso en la campanita de quien facturó, grupo «Clientes»), con el texto listo: «¿Qué pasó con la FCA 0006-… de <cliente>? Figura pendiente por $…».
- Quien facturó contesta ahí mismo. La respuesta queda en el historial de la factura y le llega al asignado.
- No se envía nada fuera de la app (ni WhatsApp ni mail) sin que una persona lo decida.
- La consulta no cambia el dueño ni el saldo.

Tabla nueva `recibos.comerciales_cb` (o `public`, a decidir con Recibos): `email` (cuenta de la app) ↔ `id_vendedor` (IDVendedor de Contabilium) ↔ `empresa`. Una persona puede tener un número distinto en cada empresa (ej. Felipe: 19719 en POLIPLAST, ¿18003 en POLIOCHO?). La carga un administrador, desde la misma pantalla de Vendedores.

## 3. Seguridad (RLS), no solo pantalla

- Vista o función `recibos.saldos_por_comercial` con **security invoker**.
- Un comercial ve las filas de los clientes que tiene asignados y, aparte, las facturas que hizo él (su IDVendedor en `comerciales_cb`) de clientes asignados a otro. Las políticas de recibos ya usan `recibos_puede()`: esta vista se suma a ese mismo esquema. La política usa `(select auth.email())` y `(select is_poliplast_role_admin())`, envueltas en `select`, como pide la regla de rendimiento.
- Administradores, gerencia y jefa de ventas ven todo.
- Expedición nunca ve esto.
- Probar con una cuenta de comercial de prueba (`poliplast-simulate-member` no alcanza, porque la RLS es de la base).

## 4. Qué muestra

- **Totales arriba**, separados por moneda: ARS y USD. Nunca se suman las dos. Si hace falta un total único, se muestra aparte y aclarado, con el dólar BNA del día.
- **Facturas y notas de débito suman; las notas de crédito restan** (su saldo va en negativo). NCT y COT siguen la regla del resto de la app: la COT es una venta sin factura, así que su saldo cuenta; la NCT resta.
- **Lista por cliente**: razón social, CUIT, empresa, saldo ARS, saldo USD, comprobante más viejo, días de atraso (contra `vencimiento`) y comercial.
- **Al abrir un cliente**: sus comprobantes con saldo (tipo, número, fecha, vencimiento, saldo).
- **Filtros**: comercial (solo para quien ve a todos), empresa, punto de venta, razón social o CUIT, y antigüedad (0-30, 31-60, 61-90, más de 90 días).
- **Acciones sin enviar nada solo**: «Copiar para WhatsApp» con el detalle de la deuda y «Descargar CSV».

## 5. Limpieza previa (lo que pidió Felipe: «habría que limpiarlo»)

Antes de mostrárselo a los comerciales:
- Sacar borradores (`-00000000`) y comprobantes anulados.
- Revisar saldos chicos de redondeo (menos de $1 o USD 0,05): mostrarlos como «saldo de redondeo» o esconderlos.
- Comparar el total de deuda por empresa contra el de Contabilium (o el que use la contadora) y anotar las diferencias.
- Listar los clientes con saldo a favor (NC sin aplicar) para que administración decida.
- Lo hace el chat de Recibos, y Felipe valida la lista antes de habilitarla.

## 6. Etapas

1. **Mudanza de Recibos al esquema `recibos`** (chat de Recibos, en curso).
2. **Tabla `comerciales_cb` + asignación** (sección 2), con OK de Felipe para la migración.
3. **Vista con RLS y pantalla «Saldos»** en Poliplast App, primero solo para administradores.
4. **Limpieza** (sección 5) y validación de Felipe.
5. **Habilitar a los comerciales**, cada uno con lo suyo.
6. **Después**: resumen semanal por comercial (en la app o por mail, con OK), y que el asistente responda «¿cuánto me debe X?».

## 7. Preguntas para Felipe

- ~~¿La deuda es de quien facturó o del asignado?~~ Resuelto el 2/12: del asignado, con aviso a quien facturó (sección 2).
- ¿Yuliani (jefa de ventas) ve todo? ¿Gerencia también?
- ¿Desde cuántos días de atraso se considera «vencido» para avisar?
