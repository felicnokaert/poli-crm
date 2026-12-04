-- 04/12 (Felipe: «ponete en el lugar de un gerente: la respuesta clara y acotada»). ESCRITA SIN APLICAR: se aplica con
-- el OK de Felipe. Solo agrega o reemplaza funciones de lectura y suma UNA tabla. No borra datos.
-- La app funciona sin esta migración (calcula como antes); con ella:
--
-- 1) Ventas de Gerencia en DÓLARES y NETO, con el mismo criterio que la base de comisiones (src/commissions.mjs
--    isNotSaleLine): nunca suman impuesto interno, ajustes, envíos/fletes, intereses, recargos ni percepciones.
--    Las notas de débito (ND) no suman: no traen renglones y son intereses o diferencias (28 en sep-dic 2026, ~USD 29 mil).
--    El comprobante sin renglones se pasa a dólares con SU tipo de cambio (neto ÷ tc), sin IVA.
-- 2) gerencia_ventas_clientes: ventas por vendedor, cliente, unidad (marca del catálogo) y familia, para la tabla
--    «Por vendedor», los objetivos por razón social / unidad / familia y el reparto de lo facturado por alguien que no es
--    vendedor (POLIOCHO 0003: lo factura Francisco, IDVendedor 18003, o sale sin vendedor).
-- 3) Tabla cliente_vendedores: el/los vendedor/es de cada cliente y el % de cada uno (ficha del cliente).

create or replace function public.gerencia_excluir_neto(codigo text, nombre text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select public.gerencia_no_es_venta(codigo, nombre)
      or upper(btrim(coalesce(codigo, ''))) ~ '^\d*-?ENVIO$'
      or lower(translate(btrim(coalesce(nombre, '')), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'))
         ~ '\m(impuesto|imp\.? ?interno|percepcion|percepciones|retencion|retenciones|interes|intereses|recargo|recargos|flete|fletes|envio|envios|cheque|redondeo|gasto|gastos)\M';
$$;

-- Tipo de cambio del comprobante (columna de texto) → número; null si no es un número.
create or replace function public.gerencia_tc(tc text)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case when btrim(coalesce(tc, '')) ~ '^[0-9]+(\.[0-9]+)?$' and btrim(tc)::numeric > 1 then btrim(tc)::numeric end;
$$;

create or replace function public.gerencia_moneda_usd(moneda text)
returns boolean
language sql
immutable
set search_path = public
as $$ select coalesce(moneda, '') in ('12756', '14654', '57213'); $$;

-- Misma forma que antes (la usa el Resumen, la comparación y el respaldo de «Por vendedor»).
create or replace function public.gerencia_ventas(desde date, hasta date)
returns table (company text, pv text, vendedor text, canal text, comprobantes bigint, usd numeric, ars numeric, sin_detalle bigint)
language sql
stable
security invoker
set search_path = public
as $$
  with comps as (
    select c.company, c.id, c.tipo, c.numero, c.total, c.neto, c.moneda, c.tc,
           case when coalesce(c.origen, '') ~* 'mercado\s*(libre|pago)' then 'ml'
                when coalesce(c.origen, '') ~* 'shopify' then 'shopify' else 'directo' end as canal,
           case when coalesce(c.origen, '') ~* 'mercado\s*(libre|pago)' then 'ml'
                when coalesce(nullif(btrim(c.vendedor), ''), '0') = '0' then 'sin-vendedor' else btrim(c.vendedor) end as vendedor
      from public.contabilium_comprobantes c
     where c.fecha between desde and hasta and c.numero not like '%-00000000'
    union all
    select m.company, m.id, m.tipo, m.numero, m.total, null::numeric, null::text, null::text, 'ml', 'ml'
      from public.contabilium_comprobantes_ml m
     where m.fecha between desde and hasta
  ),
  lineas as (
    select i.company, i.comprobante_id, i.canal,
           gerencia_excluir_neto(i.codigo, i.nombre) as excluida,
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
           (case when upper(c.tipo) like 'NC%' then -1 else 1 end)
             * case when gerencia_moneda_usd(c.moneda) then abs(coalesce(c.neto, 0))
                    else abs(coalesce(c.neto, 0)) / gerencia_tc(c.tc) end as usd,
           (case when upper(c.tipo) like 'NC%' then -1 else 1 end)
             * abs(coalesce(c.neto, c.total, 0)) * (case when gerencia_moneda_usd(c.moneda) then coalesce(gerencia_tc(c.tc), 1) else 1 end) as ars
      from comps c
     where (upper(c.tipo) like 'FC%' or upper(c.tipo) like 'NC%' or upper(c.tipo) like 'COT%')
       and not exists (select 1 from lineas l where l.company = c.company and l.comprobante_id = c.id)
  )
  select company, pv, vendedor, canal, count(distinct id), round(sum(usd), 2), round(sum(ars), 2), 0::bigint
    from con_detalle group by company, pv, vendedor, canal
  union all
  select company, pv, vendedor, canal, count(*), round(coalesce(sum(usd), 0), 2), round(sum(ars), 2), count(*)
    from sin_detalle group by company, pv, vendedor, canal;
$$;

create or replace function public.gerencia_ventas_mensual(desde date, hasta date)
returns table (mes text, canal text, usd numeric)
language sql
stable
security invoker
set search_path = public
as $$
  select to_char(r.fecha, 'YYYY-MM'), r.canal, round(sum(r.usd), 2)
    from (
      select i.fecha,
             case when i.canal = 'ml' or coalesce(c.origen, '') ~* 'mercado\s*(libre|pago)' then 'ml'
                  when coalesce(c.origen, '') ~* 'shopify' then 'shopify' else 'directo' end as canal,
             (case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.neto_usd, 0) as usd
        from public.contabilium_items i
        left join public.contabilium_comprobantes c on c.company = i.company and c.id = i.comprobante_id
       where i.fecha between desde and hasta
         and not gerencia_excluir_neto(i.codigo, i.nombre)
         and coalesce(c.numero, '') not like '%-00000000'
    ) r
   group by 1, 2;
$$;

-- Ventas directas y de Shopify (sin Mercado Libre) por vendedor, cliente, unidad y familia (dólares netos).
-- cliente_key = 'cuit:<11 números>' si la ficha de Contabilium tiene CUIT; si no, 'ficha:<EMPRESA>:<id>' (como
-- src/contabilium-clients.mjs groupKey). unidad = marca del catálogo (Grupo Poliplast, Resinplast, PURMAC, Penosil),
-- familia = familia del catálogo; lo que no está en el catálogo queda vacío («Sin clasificar»).
create or replace function public.gerencia_ventas_clientes(desde date, hasta date)
returns table (company text, vendedor text, cliente_key text, cliente text, unidad text, familia text, comprobantes bigint, usd numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with comps as (
    select c.company, c.id, c.tipo, c.neto, c.moneda, c.tc, c.cliente,
           case when coalesce(nullif(btrim(c.vendedor), ''), '0') = '0' then 'sin-vendedor' else btrim(c.vendedor) end as vendedor,
           case when length(regexp_replace(coalesce(f.cuit, ''), '\D', '', 'g')) = 11
                then 'cuit:' || regexp_replace(f.cuit, '\D', '', 'g')
                else 'ficha:' || c.company || ':' || coalesce(nullif(c.cliente_id::text, ''), '0') end as cliente_key
      from public.contabilium_comprobantes c
      left join public.contabilium_clientes f on f.company = c.company and f.id::text = c.cliente_id::text
     where c.fecha between desde and hasta
       and c.numero not like '%-00000000'
       and coalesce(c.origen, '') !~* 'mercado\s*(libre|pago)'
  ),
  familias as (
    select distinct on (upper(v.sku)) upper(v.sku) as sku, coalesce(p.brand, '') as unidad, coalesce(p.family, '') as familia
      from public.catalog_variants v
      join public.catalog_products p on p.id = v.product_id
     where coalesce(v.sku, '') <> ''
     order by upper(v.sku), v.active desc nulls last
  ),
  lineas as (
    select i.company, i.comprobante_id, coalesce(fa.unidad, '') as unidad, coalesce(fa.familia, '') as familia,
           (case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.neto_usd, 0) as usd
      from public.contabilium_items i
      left join familias fa on fa.sku = upper(i.codigo)
     where i.fecha between desde and hasta
       and coalesce(i.canal, 'directo') <> 'ml'
       and not gerencia_excluir_neto(i.codigo, i.nombre)
  ),
  todo as (
    select c.company, c.vendedor, c.cliente_key, c.cliente, l.unidad, l.familia, c.id, l.usd
      from comps c join lineas l on l.company = c.company and l.comprobante_id = c.id
    union all
    select c.company, c.vendedor, c.cliente_key, c.cliente, '', '', c.id,
           (case when upper(c.tipo) like 'NC%' then -1 else 1 end)
             * case when gerencia_moneda_usd(c.moneda) then abs(coalesce(c.neto, 0)) else abs(coalesce(c.neto, 0)) / gerencia_tc(c.tc) end
      from comps c
     where (upper(c.tipo) like 'FC%' or upper(c.tipo) like 'NC%' or upper(c.tipo) like 'COT%')
       and not exists (select 1 from public.contabilium_items i where i.company = c.company and i.comprobante_id = c.id)
  )
  select company, vendedor, cliente_key, max(cliente), unidad, familia, count(distinct id), round(coalesce(sum(usd), 0), 2)
    from todo
   group by company, vendedor, cliente_key, unidad, familia;
$$;

revoke all on function public.gerencia_ventas_clientes(date, date) from public, anon;
grant execute on function public.gerencia_ventas_clientes(date, date) to authenticated;
revoke all on function public.gerencia_ventas(date, date) from public, anon;
grant execute on function public.gerencia_ventas(date, date) to authenticated;
revoke all on function public.gerencia_ventas_mensual(date, date) from public, anon;
grant execute on function public.gerencia_ventas_mensual(date, date) to authenticated;

-- 3) Vendedor/es de cada cliente (ficha del cliente → «Vendedor» y «+ vendedor»). vendedor = IDVendedor de Contabilium.
--    pct: el % de cada uno (por defecto partes iguales: la app guarda 50/50, 33,34/33,33/33,33…). Sin filas, nada cambia.
create table if not exists public.cliente_vendedores (
  cliente_key text not null check (cliente_key ~ '^(cuit:\d{11}|ficha:[A-Z]+:[0-9A-Za-z-]+)$'),
  vendedor text not null check (vendedor ~ '^\d{1,12}$'),
  pct numeric not null check (pct > 0 and pct <= 100),
  cliente text not null default '',
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  primary key (cliente_key, vendedor)
);

alter table public.cliente_vendedores enable row level security;

-- Escriben administradores y el perfil Jefe de ventas.
create or replace function public.puede_asignar_vendedor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_poliplast_crm_admin()
      or exists (select 1 from public.app_user_roles r
                  where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and r.role = 'jefe_ventas');
$$;
revoke all on function public.puede_asignar_vendedor() from public, anon;
grant execute on function public.puede_asignar_vendedor() to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'cliente_vendedores' and policyname = 'cliente_vendedores_leer') then
    create policy cliente_vendedores_leer on public.cliente_vendedores for select to authenticated using ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'cliente_vendedores' and policyname = 'cliente_vendedores_alta') then
    create policy cliente_vendedores_alta on public.cliente_vendedores for insert to authenticated with check ((select public.puede_asignar_vendedor()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'cliente_vendedores' and policyname = 'cliente_vendedores_editar') then
    create policy cliente_vendedores_editar on public.cliente_vendedores for update to authenticated
      using ((select public.puede_asignar_vendedor())) with check ((select public.puede_asignar_vendedor()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'cliente_vendedores' and policyname = 'cliente_vendedores_borrar') then
    create policy cliente_vendedores_borrar on public.cliente_vendedores for delete to authenticated using ((select public.puede_asignar_vendedor()));
  end if;
end $$;
