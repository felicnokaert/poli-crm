-- 11/12 (Felipe): dos pedidos sobre Ventas.
--
-- A) «Ventas POLIOCHO 0003: lo factura todo una persona, por eso sale sin vendedor. Que se pueda asignar el vendedor real
--    a esas ventas.» La tabla comprobante_vendedor YA existe (07/12, MAS TIN) y su disparador comprobante_vendedor_aplicar
--    pisa contabilium_comprobantes.vendedor cada vez que la copia de Contabilium reescribe el comprobante. Como TODAS las
--    cuentas (gerencia_ventas*, gerencia_explorar, comisiones, aviso de deudas, Mis ventas, Deudores) leen
--    contabilium_comprobantes.vendedor, una venta asignada a un comercial deja de ser «sin vendedor» y ya no se reparte
--    por la ficha del cliente (cliente_vendedores): manda la asignación por venta, sin tocar esas funciones.
--    Esta migración suma:
--     - puede_asignar_venta(): administradores, Gerencia, Jefe de ventas y Administrativo.
--     - asignar_vendedor_ventas(items jsonb, vendedor text): asigna (o quita, con vendedor vacío) el vendedor de una o
--       varias ventas del punto de venta 0003. Solo a comerciales con mail (vendedores_con_mail). Al quitar, vuelve el
--       vendedor que trae Contabilium (raw.IDVendedor). Las unidas a un pedido de MAS TIN no se pueden quitar (sí cambiar).
--     - ventas_0003_vendedor(desde, hasta): la lista para la pantalla (ventas 0003 cuyo vendedor de Contabilium NO es
--       comercial), con el importe en dólares sin IVA, quién la asignó y una sugerencia (el de la ficha del cliente o, si
--       no tiene, el comercial que más le vendió en 24 meses).
--
-- B) «En Ventas, que no se puedan ver las de los otros comerciales.» Las funciones de ventas ya filtran (20261209). Quedaba
--    que los OBJETIVOS de todos los comerciales (crm_system_status 'objetivos-vendedores') los leía cualquier cuenta de la
--    oficina. Ahora la oficina deja de leer esa fila directo y la pantalla usa mis_objetivos_vendedores(): todo para
--    administradores, Gerencia y Jefe de ventas; a un comercial solo sus objetivos.
--
-- Se puede correr dos veces. No borra ni cambia datos de ventas.

-- 1) Columnas nuevas (auditoría).
alter table public.comprobante_vendedor add column if not exists updated_at timestamptz not null default now();

-- 2) ¿Puede asignar el vendedor de una venta?
create or replace function public.puede_asignar_venta()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(auth.role(), '') = 'service_role'
      or public.is_poliplast_crm_admin()
      or public.is_poliplast_gerencia()
      or exists (select 1 from public.app_user_roles r
                  where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
                    and lower(r.email) like '%@grupopoliplast.com.ar'
                    and r.role in ('admin', 'gerencia', 'jefe_ventas', 'administrativo'));
$$;
revoke all on function public.puede_asignar_venta() from public, anon;
grant execute on function public.puede_asignar_venta() to authenticated, service_role;

-- 3) Asignar / quitar en lote. items = [{ "company": "POLIOCHO", "id": "123" }, …]. Devuelve cuántas cambió.
create or replace function public.asignar_vendedor_ventas(p_items jsonb, p_vendedor text)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  it record;
  comp record;
  previo record;
  quien text := coalesce(auth.jwt() ->> 'email', '');
  v text := nullif(btrim(coalesce(p_vendedor, '')), '');
  n integer := 0;
begin
  if not public.puede_asignar_venta() then raise exception 'Sin permiso para asignar vendedores'; end if;
  if jsonb_typeof(coalesce(p_items, 'null'::jsonb)) <> 'array' then raise exception 'Faltan las ventas'; end if;
  if jsonb_array_length(p_items) > 500 then raise exception 'Como mucho 500 ventas por vez'; end if;
  if v is not null and not (v = any(public.vendedores_con_mail())) then raise exception 'Ese vendedor no es un comercial con mail'; end if;

  for it in select btrim(coalesce(e ->> 'company', '')) as company, btrim(coalesce(e ->> 'id', '')) as id
              from jsonb_array_elements(p_items) e loop
    select c.company, c.id, c.numero, coalesce(nullif(btrim(c.raw ->> 'IDVendedor'), ''), '0') as original
      into comp
      from public.contabilium_comprobantes c
     where c.company = it.company and c.id::text = it.id;
    if not found then raise exception 'No existe la venta % de %', it.id, it.company; end if;
    if comp.numero not like '0003-%' then raise exception 'La venta % no es del punto de venta 0003', comp.numero; end if;

    select * into previo from public.comprobante_vendedor cv where cv.company = comp.company and cv.comprobante_id = comp.id::text;

    if v is null then
      if previo.comprobante_id is null then continue; end if;
      if previo.pedido_id is not null then raise exception 'La venta % está unida a un pedido de MAS TIN: cambiale el vendedor, no se puede dejar sin', comp.numero; end if;
      delete from public.comprobante_vendedor cv where cv.company = comp.company and cv.comprobante_id = comp.id::text;
      update public.contabilium_comprobantes c set vendedor = comp.original where c.company = comp.company and c.id = comp.id;
      n := n + 1;
    else
      if previo.comprobante_id is not null and previo.vendedor = v then continue; end if;
      insert into public.comprobante_vendedor (company, comprobante_id, vendedor, origen, asignado_por, updated_at)
      values (comp.company, comp.id::text, v, 'manual', quien, now())
      on conflict (company, comprobante_id) do update
        set vendedor = excluded.vendedor, asignado_por = excluded.asignado_por, updated_at = now();
      update public.contabilium_comprobantes c set vendedor = v where c.company = comp.company and c.id = comp.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function public.asignar_vendedor_ventas(jsonb, text) from public, anon;
grant execute on function public.asignar_vendedor_ventas(jsonb, text) to authenticated, service_role;

-- 4) La lista para la pantalla: ventas del punto de venta 0003 en el período cuyo vendedor de Contabilium no es comercial.
create or replace function public.ventas_0003_vendedor(desde date, hasta date)
returns table(company text, id text, numero text, fecha date, tipo text, cliente text, cliente_id text, cliente_key text,
              usd numeric, original text, vendedor text, asignado boolean, origen text, asignado_por text, asignado_at timestamptz,
              sugerido text, sugerido_por text)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  comerciales text[] := public.vendedores_con_mail();
begin
  if not public.puede_asignar_venta() then return; end if;
  if hasta - desde > 400 then raise exception 'Como mucho 400 días'; end if;
  return query
  with ventas as (
    select c.company, c.id::text as id, c.numero, c.fecha, c.tipo, c.cliente, c.cliente_id::text as cliente_id, c.neto, c.moneda, c.tc,
           coalesce(nullif(btrim(c.raw ->> 'IDVendedor'), ''), '0') as original,
           case when length(regexp_replace(coalesce(f.cuit, ''), '\D', '', 'g')) = 11
                then 'cuit:' || regexp_replace(f.cuit, '\D', '', 'g')
                else 'ficha:' || c.company || ':' || coalesce(nullif(c.cliente_id::text, ''), '0') end as cliente_key,
           regexp_replace(coalesce(f.cuit, ''), '\D', '', 'g') as cuit
      from public.contabilium_comprobantes c
      left join public.contabilium_clientes f on f.company = c.company and f.id::text = c.cliente_id::text
     where c.fecha between desde and hasta
       and c.numero like '0003-%'
       and c.numero not like '%-00000000'
       and (upper(c.tipo) like 'FC%' or upper(c.tipo) like 'NC%' or upper(c.tipo) like 'COT%')
       and coalesce(c.origen, '') !~* 'mercado\s*(libre|pago)'
  ),
  propias as (
    select ve.* from ventas ve where not (ve.original = any(comerciales))
  ),
  importes as (
    select p.company, p.id,
           coalesce(
             (select sum((case when coalesce(i.signo, 0) = 0 then 1 else i.signo end) * coalesce(i.neto_usd, 0))
                from public.contabilium_items i
               where i.company = p.company and i.comprobante_id = p.id and not gerencia_excluir_neto(i.codigo, i.nombre)),
             (case when upper(p.tipo) like 'NC%' then -1 else 1 end)
               * case when gerencia_moneda_usd(p.moneda) then abs(coalesce(p.neto, 0)) else abs(coalesce(p.neto, 0)) / gerencia_tc(p.tc) end
           ) as usd
      from propias p
  ),
  ficha as (
    select distinct on (cv.cliente_key) cv.cliente_key, cv.vendedor
      from public.cliente_vendedores cv
     where cv.cliente_key in (select p.cliente_key from propias p) and cv.vendedor = any(comerciales) and coalesce(cv.pct, 0) > 0
     order by cv.cliente_key, cv.pct desc, cv.vendedor
  ),
  historial as (
    -- El comercial que más le facturó al mismo cliente (misma clave: CUIT o, sin CUIT, la ficha) en 24 meses.
    -- Se arma una sola vez para todos (con un lateral por cliente tardaba más de un minuto).
    select distinct on (h.cliente_key) h.cliente_key, h.vendedor
      from (
        select btrim(c.vendedor) as vendedor,
               case when length(regexp_replace(coalesce(f.cuit, ''), '\D', '', 'g')) = 11
                    then 'cuit:' || regexp_replace(f.cuit, '\D', '', 'g')
                    else 'ficha:' || c.company || ':' || coalesce(nullif(c.cliente_id::text, ''), '0') end as cliente_key,
               sum(abs(coalesce(c.neto, 0)) / case when gerencia_moneda_usd(c.moneda) then 1 else gerencia_tc(c.tc) end) as usd
          from public.contabilium_comprobantes c
          left join public.contabilium_clientes f on f.company = c.company and f.id::text = c.cliente_id::text
         where c.fecha >= hasta - 730
           and upper(c.tipo) like 'FC%'
           and btrim(coalesce(c.vendedor, '')) = any(comerciales)
         group by 1, 2
      ) h
     where h.cliente_key in (select p.cliente_key from propias p)
     order by h.cliente_key, h.usd desc, h.vendedor
  )
  select p.company, p.id, p.numero, p.fecha, p.tipo, p.cliente, p.cliente_id, p.cliente_key,
         round(coalesce(im.usd, 0), 2),
         p.original,
         coalesce(cv.vendedor, p.original),
         cv.comprobante_id is not null,
         coalesce(cv.origen, ''), coalesce(cv.asignado_por, ''), coalesce(cv.updated_at, cv.created_at),
         coalesce(fi.vendedor, hi.vendedor, ''),
         case when fi.vendedor is not null then 'ficha' when hi.vendedor is not null then 'historial' else '' end
    from propias p
    left join importes im on im.company = p.company and im.id = p.id
    left join public.comprobante_vendedor cv on cv.company = p.company and cv.comprobante_id = p.id
    left join ficha fi on fi.cliente_key = p.cliente_key
    left join historial hi on hi.cliente_key = p.cliente_key
   order by p.fecha desc, p.numero desc;
end;
$$;
revoke all on function public.ventas_0003_vendedor(date, date) from public, anon;
grant execute on function public.ventas_0003_vendedor(date, date) to authenticated, service_role;

-- 5) Objetivos de los comerciales: cada comercial solo los suyos.
--    Claves de detail.meses: '<mail>' o 'cb:<IDVendedor>' y sus partes '<clave>|rs:…', '<clave>|ru:…', '<clave>|fa:…'.
create or replace function public.mis_objetivos_vendedores()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  todos boolean := public.puede_ver_ventas_de_todos();
  mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
  mias text[];
  overrides jsonb;
  meses jsonb;
begin
  if not (todos or public.is_poliplast_oficina()) then return jsonb_build_object('overrides', '{}'::jsonb, 'meses', '{}'::jsonb); end if;
  select coalesce(detail -> 'overrides', '{}'::jsonb) into overrides from public.crm_system_status where key = 'vendedores-app';
  select coalesce(detail -> 'meses', '{}'::jsonb) into meses from public.crm_system_status where key = 'objetivos-vendedores';
  overrides := coalesce(overrides, '{}'::jsonb);
  meses := coalesce(meses, '{}'::jsonb);
  if todos then return jsonb_build_object('overrides', overrides, 'meses', meses); end if;
  mias := array(select 'cb:' || x from unnest(public.mis_vendedores()) x);
  if mail <> '' then mias := mias || mail; end if;
  return jsonb_build_object('overrides', overrides, 'meses', coalesce((
    select jsonb_object_agg(m.key, coalesce((
      select jsonb_object_agg(g.key, g.value)
        from jsonb_each(case when jsonb_typeof(m.value) = 'object' then m.value else '{}'::jsonb end) g
       where lower(split_part(g.key, '|', 1)) = any(mias)
    ), '{}'::jsonb))
      from jsonb_each(case when jsonb_typeof(meses) = 'object' then meses else '{}'::jsonb end) m
  ), '{}'::jsonb));
end;
$$;
revoke all on function public.mis_objetivos_vendedores() from public, anon;
grant execute on function public.mis_objetivos_vendedores() to authenticated, service_role;

-- La oficina deja de leer la fila de objetivos directo (la lee por la función). Misma política de antes + esa clave.
drop policy if exists crm_system_status_select on public.crm_system_status;
create policy crm_system_status_select on public.crm_system_status for select to authenticated using (
  (select public.is_poliplast_crm_admin())
  or (select public.is_poliplast_gerencia())
  or ((select public.is_poliplast_oficina()) and key <> all (array['caja-proyeccion-historial', 'tesoreria-compromisos', 'tesoreria-informes',
       'cobranza-vencidos', 'poli-usage', 'assistant-usage', 'whatsapp-autoreply', 'ai-training', 'aviso-deudas', 'objetivos-vendedores']))
  or ((select public.is_poliplast_crm_user()) and key = any (array['role-access', 'daily-maintenance', 'whatsapp-health', 'company-days']))
);

-- 6) MAS TIN: asignar el vendedor de una factura 0003 desde un pedido (20261207_mastin_pedidos) lo podía hacer CUALQUIER
--    cuenta de la oficina, comerciales incluidos (cambiar a quién cuenta una venta). Ahora pide la misma regla que
--    «Ventas 0003» (administradores, Gerencia, Jefe de ventas y Administrativo: quienes usan MAS TIN). El resto, igual.
create or replace function public.mastin_asignar_vendedor(p_company text, p_comprobante text, p_vendedor text, p_pedido uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (select public.is_poliplast_oficina()) or not public.puede_asignar_venta() then raise exception 'Sin permiso'; end if;
  if p_vendedor not in ('19719', '20224', '20594') then raise exception 'Vendedor inválido'; end if;
  if not exists (select 1 from public.contabilium_comprobantes c where c.company = p_company and c.id = p_comprobante and c.numero like '0003-%') then
    raise exception 'No es una factura del punto de venta 0003';
  end if;
  insert into public.comprobante_vendedor (company, comprobante_id, vendedor, origen, pedido_id, asignado_por)
  values (p_company, p_comprobante, p_vendedor, case when p_pedido is null then 'manual' else 'mastin-pedido' end, p_pedido, coalesce(auth.jwt() ->> 'email', ''))
  on conflict (company, comprobante_id) do update set vendedor = excluded.vendedor, origen = excluded.origen,
    pedido_id = coalesce(excluded.pedido_id, public.comprobante_vendedor.pedido_id), asignado_por = excluded.asignado_por, created_at = now(), updated_at = now();
  update public.contabilium_comprobantes set vendedor = p_vendedor where company = p_company and id = p_comprobante;
  if p_pedido is not null then
    update public.mastin_pedidos p set estado = 'facturado', factura_company = c.company, factura_id = c.id, factura_numero = c.numero,
      factura_fecha = c.fecha, factura_at = now(), vinculado_por = coalesce(auth.jwt() ->> 'email', ''), updated_at = now()
    from public.contabilium_comprobantes c where p.id = p_pedido and c.company = p_company and c.id = p_comprobante;
  end if;
end $$;
revoke all on function public.mastin_asignar_vendedor(text, text, text, uuid) from public, anon;
grant execute on function public.mastin_asignar_vendedor(text, text, text, uuid) to authenticated;
