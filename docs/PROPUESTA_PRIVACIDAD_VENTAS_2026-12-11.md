# Ventas: que cada comercial vea solo lo suyo (propuesta, 11/12)

## Cómo está hoy (revisado en la base el 11/12)
- **Ya cerrado:** Mis ventas, Mi comisión y Por vendedor (funciones gerencia_ventas*, desde el 9/12) devuelven a un comercial solo lo suyo. Presupuestos (sales_quotes): cada uno los suyos.
- **Abierto:** las tablas de facturación copiada de Contabilium (contabilium_comprobantes y contabilium_items) las lee **cualquier cuenta de la oficina**, con la columna vendedor. La pantalla no muestra la venta de otro, pero alguien que sepa consultar la base podría sumarla.
- Ahí la usa la ficha del cliente (última compra, saldos), Facturación y la Cola del día.

## Propuesta (no se cambió nada)
1. Comerciales: leer comprobantes solo de **sus** vendedores y de **sus** clientes asignados (cliente_vendedores), igual que mis_vendedores() del 9/12.
2. Administradores, Gerencia, Jefe de ventas, Administración y Facturación: siguen viendo todo (la vista de Felipe no cambia).
3. Antes de aplicar: probar con la cuenta de un comercial que su ficha de cliente, Deudores y Cola del día sigan andando.

Necesita el OK de Felipe (toca permisos de la base).
