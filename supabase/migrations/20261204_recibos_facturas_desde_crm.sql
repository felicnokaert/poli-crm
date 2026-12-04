-- 04/12: PoliRecibos ya no sincroniza (su usuario de servicio no existe en esta base): recibos.comprobantes_cache quedó
-- del 28/11. Las facturas de Cobros se llenan desde la copia de Contabilium del CRM (public.contabilium_comprobantes,
-- cada 2 minutos). Solo escribe el caché de Cobros; nunca Contabilium. pg_cron cada 10 minutos.
-- Mapeo de empresas: CRM POLIPLAST/POLIOCHO = Recibos POLIPLAST/POLIOCHO; CRM FOAMFACTORY (David A. Benosilio) =
-- Recibos BENOSILIO; CRM COMARG (Foam Factory Latam) = Recibos FOAMFACTORY (comprobado con los ids del 28/11).
-- SIN APLICAR: espera el OK de Felipe.
create or replace function recibos.refrescar_comprobantes_desde_crm(p_desde timestamptz default now() - interval '1 day')
returns integer
language plpgsql
security definer
set search_path = public, recibos
as $$
declare
  n integer;
begin
  with src as (
    select u.id as unidad_id,
           p.id::bigint as contabilium_id,
           nullif(p.cliente_id, '')::bigint as cliente_contabilium_id,
           p.tipo, p.numero, p.fecha,
           nullif(left(p.raw->>'FechaVencimiento', 10), '')::date as vencimiento,
           p.total, p.saldo,
           case when p.moneda in ('12756','14654','57213','86154') then 'USD' else 'ARS' end as moneda,
           nullif(p.tc, '')::numeric as tipo_cambio,
           nullif(p.pv, '')::bigint as punto_venta_cb,
           nullif(nullif(p.vendedor, ''), '0')::bigint as vendedor_cb_id
      from public.contabilium_comprobantes p
      join recibos.unidades_negocio u on u.codigo = case p.company
             when 'POLIPLAST' then 'POLIPLAST' when 'POLIOCHO' then 'POLIOCHO'
             when 'FOAMFACTORY' then 'BENOSILIO' when 'COMARG' then 'FOAMFACTORY' end
     where p.synced_at >= p_desde
       and p.id ~ '^[0-9]+$'
       and p.cliente_id ~ '^[0-9]+$'
  ), up as (
    insert into recibos.comprobantes_cache as c (unidad_id, contabilium_id, cliente_contabilium_id, tipo, numero, fecha, vencimiento, total, saldo, moneda, tipo_cambio, punto_venta_cb, vendedor_cb_id, actualizado_at)
    select unidad_id, contabilium_id, cliente_contabilium_id, tipo, numero, fecha, vencimiento, total, saldo, moneda, tipo_cambio, punto_venta_cb, vendedor_cb_id, now() from src
    on conflict (unidad_id, contabilium_id) do update set
      cliente_contabilium_id = excluded.cliente_contabilium_id, tipo = excluded.tipo, numero = excluded.numero,
      fecha = excluded.fecha, vencimiento = coalesce(excluded.vencimiento, c.vencimiento), total = excluded.total,
      saldo = excluded.saldo, moneda = excluded.moneda, tipo_cambio = coalesce(excluded.tipo_cambio, c.tipo_cambio),
      punto_venta_cb = coalesce(excluded.punto_venta_cb, c.punto_venta_cb),
      vendedor_cb_id = coalesce(excluded.vendedor_cb_id, c.vendedor_cb_id), actualizado_at = now()
    where (c.saldo, c.total, c.tipo, c.numero) is distinct from (excluded.saldo, excluded.total, excluded.tipo, excluded.numero)
       or c.vendedor_cb_id is distinct from coalesce(excluded.vendedor_cb_id, c.vendedor_cb_id)
    returning 1
  )
  select count(*) into n from up;
  update recibos.sincronizaciones set ultima_at = now() where tipo = 'facturas';
  return n;
end;
$$;
revoke all on function recibos.refrescar_comprobantes_desde_crm(timestamptz) from public, anon, authenticated;

-- Primera vuelta: todo lo copiado desde el 28/11 (lo que falta en Cobros).
select recibos.refrescar_comprobantes_desde_crm('2026-11-27');
select cron.schedule('recibos-facturas-desde-crm', '*/10 * * * *', $$ select recibos.refrescar_comprobantes_desde_crm(); $$);
