-- 03/12 (Felipe: «Tablero de gerencia: MUCHA DEMORA»). ESCRITA SIN APLICAR: se aplica con el OK de Felipe.
-- Solo agrega cosas (columnas calculadas, índices, funciones de lectura, un reloj y un interruptor). No borra nada.
-- La app ya funciona sin esta migración (lee como antes); con ella, Gerencia abre mucho más rápido.
--
-- Medido el 03/12 en la base: leer el saldo de los clientes sacando raw->>'IdComprobanteAsociado' del JSON entero de
-- cada comprobante tardaba 1.024 ms; las mismas columnas sin el JSON, 64 ms. Lo mismo con raw->>'Origen' en las ventas
-- (2,8 s para 3 días desde el navegador).

-- 1) Columnas calculadas una sola vez (Postgres las mantiene solas al guardar; la sincronización no cambia).
alter table public.contabilium_comprobantes
  add column if not exists origen text generated always as (raw ->> 'Origen') stored;
alter table public.contabilium_comprobantes
  add column if not exists asociado text generated always as (raw ->> 'IdComprobanteAsociado') stored;

-- Índices: comprobantes con saldo (Saldos y Resumen) y por empresa + fecha (cobertura y períodos).
create index if not exists contabilium_comprobantes_con_saldo on public.contabilium_comprobantes (id)
  where saldo > 0.5 or saldo < -0.5;
create index if not exists contabilium_comprobantes_empresa_fecha on public.contabilium_comprobantes (company, fecha);
create index if not exists contabilium_items_empresa_fecha on public.contabilium_items (company, fecha);
create index if not exists contabilium_items_comprobante on public.contabilium_items (company, comprobante_id);
create index if not exists contabilium_comprobantes_ml_empresa_fecha on public.contabilium_comprobantes_ml (company, fecha);

-- 2) Ventas agrupadas en la base (en vez de bajar miles de renglones al navegador). SECURITY INVOKER: corre con los
--    permisos de quien pregunta, así que las políticas (RLS) de cada tabla siguen mandando. Mismo criterio que
--    src/gerencia-model.mjs salesBreakdown (una prueba lo compara):
--    - sin borradores («XXXX-00000000»); la COT es venta; las notas de crédito restan (signo del renglón);
--    - el impuesto interno y los ajustes («AJUSTE», «ADM») no son venta (src/non-product.mjs);
--    - canal: facturas de Mercado Libre (tabla aparte u origen MercadoLibre/MercadoPago) = 'ml' aunque las haya hecho
--      un vendedor; origen Shopify = 'shopify'; el resto, 'directo';
--    - comprobante sin renglones: su total en pesos, «sin detalle».
create or replace function public.gerencia_no_es_venta(codigo text, nombre text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select upper(regexp_replace(coalesce(codigo, ''), '\s+', '', 'g')) in ('AJUSTE', 'ADM', 'IMPINTERNO', 'IMP.INT', 'IMP-IN-08')
      or upper(regexp_replace(coalesce(codigo, ''), '\s+', '', 'g')) ~ '^(IMP\.?INT|AJUSTE)'
      or coalesce(nombre, '') ~* 'impuesto\s+interno'
      or btrim(coalesce(nombre, '')) ~* '^ajuste\M';
$$;

create or replace function public.gerencia_ventas(desde date, hasta date)
returns table (company text, pv text, vendedor text, canal text, comprobantes bigint, usd numeric, ars numeric, sin_detalle bigint)
language sql
stable
security invoker
set search_path = public
as $$
  with comps as (
    select c.company, c.id, c.tipo, c.numero, c.total,
           case when coalesce(c.origen, '') ~* 'mercado\s*(libre|pago)' then 'ml'
                when coalesce(c.origen, '') ~* 'shopify' then 'shopify' else 'directo' end as canal,
           case when coalesce(c.origen, '') ~* 'mercado\s*(libre|pago)' then 'ml'
                when coalesce(nullif(btrim(c.vendedor), ''), '0') = '0' then 'sin-vendedor' else btrim(c.vendedor) end as vendedor
      from public.contabilium_comprobantes c
     where c.fecha between desde and hasta and c.numero not like '%-00000000'
    union all
    select m.company, m.id, m.tipo, m.numero, m.total, 'ml', 'ml'
      from public.contabilium_comprobantes_ml m
     where m.fecha between desde and hasta
  ),
  lineas as (
    select i.company, i.comprobante_id, i.canal,
           gerencia_no_es_venta(i.codigo, i.nombre) as excluida,
           (case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.neto_usd, 0) as usd,
           (case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.neto, 0)
             * (case when upper(coalesce(i.moneda, '')) = 'USD' then coalesce(nullif(i.tc, 0), 1) else 1 end) as ars
      from public.contabilium_items i
     where i.fecha between desde and hasta
  ),
  con_detalle as (
    select c.company,
           case when c.numero ~ '^\d{1,5}-' then lpad(split_part(c.numero, '-', 1), 4, '0') else '—' end as pv,
           c.vendedor,
           case when c.canal = 'ml' or l.canal = 'ml' then 'ml' else c.canal end as canal,
           c.id, l.usd, l.ars
      from comps c
      join lineas l on l.company = c.company and l.comprobante_id = c.id
     where not l.excluida
  ),
  sin_detalle as (
    select c.company,
           case when c.numero ~ '^\d{1,5}-' then lpad(split_part(c.numero, '-', 1), 4, '0') else '—' end as pv,
           c.vendedor, c.canal, c.id,
           (case when upper(c.tipo) like 'NC%' then -1 else 1 end) * abs(coalesce(c.total, 0)) as ars
      from comps c
     where (upper(c.tipo) like 'FC%' or upper(c.tipo) like 'NC%' or upper(c.tipo) like 'ND%' or upper(c.tipo) like 'COT%')
       and not exists (select 1 from lineas l where l.company = c.company and l.comprobante_id = c.id)
  )
  select company, pv, vendedor, canal, count(distinct id), round(sum(usd), 2), round(sum(ars), 2), 0::bigint
    from con_detalle group by company, pv, vendedor, canal
  union all
  select company, pv, vendedor, canal, count(*), 0::numeric, round(sum(ars), 2), count(*)
    from sin_detalle group by company, pv, vendedor, canal;
$$;

-- Ventas por mes y canal (los mini gráficos del Resumen). Mismo criterio; solo dólares (renglones).
create or replace function public.gerencia_ventas_mensual(desde date, hasta date)
returns table (mes text, canal text, usd numeric)
language sql
stable
security invoker
set search_path = public
as $$
  select to_char(i.fecha, 'YYYY-MM') as mes,
         case when i.canal = 'ml' or coalesce(c.origen, '') ~* 'mercado\s*(libre|pago)' then 'ml'
              when coalesce(c.origen, '') ~* 'shopify' then 'shopify' else 'directo' end as canal,
         round(sum((case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.neto_usd, 0)), 2) as usd
    from public.contabilium_items i
    left join public.contabilium_comprobantes c on c.company = i.company and c.id = i.comprobante_id
   where i.fecha between desde and hasta
     and not gerencia_no_es_venta(i.codigo, i.nombre)
     and (c.numero is null or c.numero not like '%-00000000')
   group by 1, 2;
$$;

-- Clientes distintos por vendedor (la columna «Clientes» de Ventas → Por vendedor). Mismo criterio que
-- src/seller-stats.mjs: sin borradores ni facturas de Mercado Libre; facturas, notas, COT o con renglones.
create or replace function public.gerencia_vendedores_clientes(desde date, hasta date)
returns table (vendedor text, clientes bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select case when coalesce(nullif(btrim(c.vendedor), ''), '0') = '0' then 'sin-vendedor' else btrim(c.vendedor) end,
         count(distinct c.company || '|' || coalesce(nullif(c.cliente_id::text, ''), c.cliente))
    from public.contabilium_comprobantes c
   where c.fecha between desde and hasta
     and c.numero not like '%-00000000'
     and coalesce(c.origen, '') !~* 'mercado\s*(libre|pago)'
     and coalesce(nullif(c.cliente_id::text, ''), c.cliente) is not null
     and (upper(c.tipo) ~ '^(FC|NC|ND|COT)'
          or exists (select 1 from public.contabilium_items i where i.company = c.company and i.comprobante_id = c.id))
   group by 1;
$$;

-- Servicios que no son productos (envíos, fletes, mano de obra, aplicación por m²…): suman en ventas pero no van al
-- ranking de productos. Mismo criterio que src/non-product.mjs (clase 'servicio'); lo marcado en Stock → Clasificar
-- («No es producto») también cuenta.
create or replace function public.gerencia_es_servicio(codigo text, nombre text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select upper(btrim(coalesce(codigo, ''))) in ('1001-ENVIO', '1001-12', 'FLETE', '1001-TRASLADOS', 'MO', 'MO-CA', 'MO-M2XMA-1', 'MDO-APU', '01-1002',
                                               '1001-APLICACIONDEPU', 'PUEXP-1M2-25MM', 'APF-1M2-1MM', 'POLIUREA')
      or upper(btrim(coalesce(codigo, ''))) ~ '^(MO|MDO)-'
      or lower(translate(btrim(coalesce(nombre, '')), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')) ~
         '(mano\s+de\s+obra|^servicio\M|^(costo\s+de\s+)?envios?\M|\mflete\M|\mviaticos?\M|\msena\s+(de\s+)?trabajo|^aplicacion\M.*\mx\s?m[23]\M|^inyeccion\M.*\m(precio\s+)?x\s?m[23]\M)';
$$;

-- Ventas por producto del período (Ventas → Comparación): sin borradores, ajustes, impuesto interno ni servicios.
create or replace function public.gerencia_ventas_productos(desde date, hasta date)
returns table (codigo text, nombre text, usd numeric, ars numeric)
language sql
stable
security invoker
set search_path = public
as $$
  select upper(btrim(coalesce(i.codigo, ''))) as codigo,
         min(btrim(i.nombre)) as nombre,
         round(sum((case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.neto_usd, 0)), 2) as usd,
         round(sum((case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.neto, 0)
           * (case when upper(coalesce(i.moneda, '')) = 'USD' then coalesce(nullif(i.tc, 0), 1) else 1 end)), 2) as ars
    from public.contabilium_items i
    left join public.contabilium_comprobantes c on c.company = i.company and c.id = i.comprobante_id
   where i.fecha between desde and hasta
     and (c.numero is null or c.numero not like '%-00000000')
     and not public.gerencia_no_es_venta(i.codigo, i.nombre)
     and not public.gerencia_es_servicio(i.codigo, i.nombre)
     and not exists (select 1 from public.stock_sku_config s
                      where s.tipo = 'no_producto' and upper(btrim(s.sku)) = upper(regexp_replace(coalesce(i.codigo, ''), '\s+', '', 'g')))
   group by 1, case when btrim(coalesce(i.codigo, '')) = '' then btrim(i.nombre) else '' end;
$$;

revoke all on function public.gerencia_ventas(date, date) from public, anon;
revoke all on function public.gerencia_ventas_mensual(date, date) from public, anon;
grant execute on function public.gerencia_ventas(date, date) to authenticated;
grant execute on function public.gerencia_ventas_mensual(date, date) to authenticated;
revoke all on function public.gerencia_vendedores_clientes(date, date) from public, anon;
revoke all on function public.gerencia_ventas_productos(date, date) from public, anon;
grant execute on function public.gerencia_ventas_productos(date, date) to authenticated;
grant execute on function public.gerencia_es_servicio(text, text) to authenticated;
grant execute on function public.gerencia_vendedores_clientes(date, date) to authenticated;
grant execute on function public.gerencia_no_es_venta(text, text) to authenticated;

-- 3) Stock → Clasificar: «No es producto» (envíos, fletes, mano de obra, servicios por m²…). Lo usan el ranking, la
--    ganancia y Gerencia (src/non-product.mjs).
alter table public.stock_sku_config drop constraint if exists stock_sku_config_tipo_check;
alter table public.stock_sku_config add constraint stock_sku_config_tipo_check
  check (tipo is null or tipo in ('producto', 'combo', 'no_producto'));

-- 4) Histórico de renglones desde la primera factura (Felipe: «¿no podemos extraer la información histórica desde la
--    primer factura?»). Interruptor en crm_system_status key 'contabilium-historico' (prendido por defecto; se apaga
--    con detail.enabled = false). Corre de noche, cada 5 minutos de 22 a 6 (hora argentina), de a pocos comprobantes
--    para no pasar el límite de Contabilium (si responde 429, espera a la próxima vuelta).
insert into public.crm_system_status (key, ok, detail, updated_at)
values ('contabilium-historico', true, jsonb_build_object('enabled', true), now())
on conflict (key) do nothing;

select cron.schedule('contabilium-historico', '*/5 1-9 * * *', $cron$ select public.crm_call_cron('contabilium-historico'); $cron$);
