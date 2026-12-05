-- Pagos a proveedores (5/12, lunes-compras): comprobante adjunto, cheque propio diferido y vínculo con las órdenes de compra.
-- Se puede correr varias veces (if not exists). No borra ni cambia datos existentes.
--
-- recibos.pagos_proveedor (ya existía, vacía al 05/12):
--   forma               transferencia / cheque_propio / echeq_propio / efectivo / otro
--   caja_id             de qué caja o banco sale la plata
--   cheque_nro / cheque_banco / cheque_fecha_cobro   cheque o e-cheq propio: la caja se descuenta en la fecha de cobro
--   comprobante_path    archivo en el bucket privado recibos-comprobantes (carpeta pagos-proveedor/AAAA-MM/)
--   ordenes             ids de purchase_orders que cancela este pago (antes era texto libre)
-- public.purchase_orders.pago_proveedor_id: qué pago la canceló (paid / paid_at / payment_ref se completan solos).

alter table recibos.pagos_proveedor add column if not exists forma text not null default 'transferencia';
alter table recibos.pagos_proveedor add column if not exists caja_id uuid references recibos.cajas(id);
alter table recibos.pagos_proveedor add column if not exists cheque_nro text;
alter table recibos.pagos_proveedor add column if not exists cheque_banco text;
alter table recibos.pagos_proveedor add column if not exists cheque_fecha_cobro date;
alter table recibos.pagos_proveedor add column if not exists comprobante_path text;
alter table recibos.pagos_proveedor add column if not exists comprobante_nombre text;
alter table recibos.pagos_proveedor add column if not exists ordenes uuid[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'pagos_proveedor_forma_check' and conrelid = 'recibos.pagos_proveedor'::regclass) then
    alter table recibos.pagos_proveedor add constraint pagos_proveedor_forma_check
      check (forma in ('transferencia', 'cheque_propio', 'echeq_propio', 'efectivo', 'otro'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'pagos_proveedor_cheque_fecha_check' and conrelid = 'recibos.pagos_proveedor'::regclass) then
    alter table recibos.pagos_proveedor add constraint pagos_proveedor_cheque_fecha_check
      check (forma not in ('cheque_propio', 'echeq_propio') or (cheque_fecha_cobro is not null and cheque_fecha_cobro >= fecha));
  end if;
end $$;

-- Número correlativo del pago (la app lo calcula; esto evita repetidos si dos personas cargan a la vez).
create unique index if not exists pagos_proveedor_numero_unico on recibos.pagos_proveedor (numero);
create index if not exists pagos_proveedor_fecha on recibos.pagos_proveedor (fecha desc);
create index if not exists pagos_proveedor_cheque_cobro on recibos.pagos_proveedor (cheque_fecha_cobro) where cheque_fecha_cobro is not null and not anulada;
create index if not exists movimientos_caja_pago_proveedor on recibos.movimientos_caja (pago_proveedor_id) where pago_proveedor_id is not null;

alter table public.purchase_orders add column if not exists pago_proveedor_id uuid;
create index if not exists purchase_orders_pago_proveedor on public.purchase_orders (pago_proveedor_id) where pago_proveedor_id is not null;

-- Saldo de cada caja = hasta HOY (hora argentina). Lo fechado más adelante (cheque propio diferido) no descuenta todavía:
-- queda en «comprometido» (columna nueva al final; las anteriores no cambian). saldos_cajas_al(fecha) ya mira por fecha.
create or replace view recibos.saldos_cajas with (security_invoker = true) as
select c.id as caja_id,
       c.saldo_inicial + coalesce(sum(m.importe) filter (where m.fecha <= (now() at time zone 'America/Argentina/Buenos_Aires')::date), 0::numeric) as saldo,
       count(m.id) as movimientos,
       max(m.fecha) as ultimo_movimiento,
       coalesce(sum(m.importe) filter (where m.fecha > (now() at time zone 'America/Argentina/Buenos_Aires')::date), 0::numeric) as comprometido
  from recibos.cajas c
  left join recibos.movimientos_caja m on m.caja_id = c.id
 group by c.id;
