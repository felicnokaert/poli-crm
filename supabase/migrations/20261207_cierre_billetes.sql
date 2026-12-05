-- 07/12 (SIN APLICAR: la aplica el orquestador con OK de Felipe).
-- Cobros → Cierre de caja → «Contar billetes»: el detalle por billete del arqueo se guarda con el cierre.
-- Forma: {"moneda":"ARS","detalle":{"20000":3,"1000":5},"monedas":350.5,"total":65350.5}. Sin la columna, la app
-- cierra igual con el total contado (saldo_contado) y avisa que el detalle no quedó guardado.
-- Solo agrega una columna nula: no cambia políticas ni datos existentes.
alter table recibos.cierres_caja add column if not exists billetes jsonb;
comment on column recibos.cierres_caja.billetes is 'Detalle del conteo por billete (Contar billetes, 07/12). Null si se escribió solo el total.';
