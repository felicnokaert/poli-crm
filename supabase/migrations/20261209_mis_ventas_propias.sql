-- 09/12 (Felipe): «un comercial NO puede ver las ventas de otros comerciales». Hasta hoy la pantalla «Mis ventas» filtraba
-- en el navegador, pero las funciones gerencia_ventas_clientes, gerencia_ventas y gerencia_vendedores_clientes devolvían
-- las ventas de TODOS los vendedores a cualquier cuenta de la oficina (se podían pedir desde la consola del navegador).
--
-- Desde esta migración las tres funciones devuelven:
--  - todo, a administradores, Gerencia y Jefe de ventas (y a la clave del servidor);
--  - a un comercial, SOLO sus filas (sus números de vendedor de Contabilium, según el mail cargado en
--    Datos → Contabilium → Vendedores = crm_system_status 'contabilium-vendedores'.detail.emails) y, de lo facturado por
--    quien no es comercial (POLIOCHO 0003, «sin vendedor»), solo lo de los clientes que tiene asignados en la ficha
--    (cliente_vendedores), que es lo que la pantalla le reparte.
-- Cómo: las funciones de hoy pasan a llamarse *_todo (sin permiso para el equipo) y las de siempre las envuelven con el filtro.
-- La pantalla no cambia: pide lo mismo y recibe menos filas.
--
-- OJO (no lo cubre esta migración, decisión de Felipe): las tablas contabilium_comprobantes / contabilium_items las lee
-- toda la oficina (las usan la ficha del cliente, Saldos, Cobranzas…) y traen la columna «vendedor». Quien sepa consultar
-- la base desde la consola podría sumar ventas por vendedor desde ahí. Cerrar eso pide una vista sin «vendedor» para el
-- resto del equipo y cambiar esas pantallas.

-- 1) ¿Ve las ventas de todos?
create or replace function public.puede_ver_ventas_de_todos()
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
                    and r.role in ('admin', 'gerencia', 'jefe_ventas'));
$$;
revoke all on function public.puede_ver_ventas_de_todos() from public, anon;
grant execute on function public.puede_ver_ventas_de_todos() to authenticated, service_role;

-- 2) Mis números de vendedor de Contabilium (por mail o, si no, por el nombre completo de la cuenta).
create or replace function public.mis_vendedores()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  with conf as (select detail from public.crm_system_status where key = 'contabilium-vendedores' limit 1),
  yo as (
    select lower(coalesce(auth.jwt() ->> 'email', '')) as email,
           lower(btrim(coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name', ''))) as nombre
  )
  select coalesce(array_agg(distinct id), '{}')
    from (
      select e.key as id from conf, yo, jsonb_each_text(coalesce(conf.detail -> 'emails', '{}'::jsonb)) e
       where yo.email <> '' and lower(btrim(e.value)) = yo.email
      union
      select n.key from conf, yo, jsonb_each_text(coalesce(conf.detail -> 'names', '{}'::jsonb)) n
       where yo.nombre <> '' and lower(btrim(n.value)) = yo.nombre
         and not exists (select 1 from jsonb_each_text(coalesce(conf.detail -> 'emails', '{}'::jsonb)) o
                          where o.key = n.key and lower(btrim(o.value)) <> yo.email)
    ) ids;
$$;
revoke all on function public.mis_vendedores() from public, anon;
grant execute on function public.mis_vendedores() to authenticated, service_role;

-- Números de vendedor que SON comerciales con mail (sus ventas nunca se reparten a otro).
create or replace function public.vendedores_con_mail()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(e.key), '{}')
    from public.crm_system_status s, jsonb_each_text(coalesce(s.detail -> 'emails', '{}'::jsonb)) e
   where s.key = 'contabilium-vendedores' and btrim(e.value) <> '';
$$;
revoke all on function public.vendedores_con_mail() from public, anon;
grant execute on function public.vendedores_con_mail() to authenticated, service_role;

-- 3) Las funciones de hoy pasan a *_todo (solo las llama el envoltorio o el servidor).
do $$
begin
  if to_regprocedure('public.gerencia_ventas_clientes_todo(date,date)') is null then
    alter function public.gerencia_ventas_clientes(date, date) rename to gerencia_ventas_clientes_todo;
  end if;
  if to_regprocedure('public.gerencia_ventas_todo(date,date)') is null then
    alter function public.gerencia_ventas(date, date) rename to gerencia_ventas_todo;
  end if;
  if to_regprocedure('public.gerencia_vendedores_clientes_todo(date,date)') is null then
    alter function public.gerencia_vendedores_clientes(date, date) rename to gerencia_vendedores_clientes_todo;
  end if;
end $$;
revoke all on function public.gerencia_ventas_clientes_todo(date, date) from public, anon, authenticated;
revoke all on function public.gerencia_ventas_todo(date, date) from public, anon, authenticated;
revoke all on function public.gerencia_vendedores_clientes_todo(date, date) from public, anon, authenticated;
grant execute on function public.gerencia_ventas_clientes_todo(date, date) to service_role;
grant execute on function public.gerencia_ventas_todo(date, date) to service_role;
grant execute on function public.gerencia_vendedores_clientes_todo(date, date) to service_role;

-- 4) Los envoltorios con el mismo nombre y las mismas columnas de siempre.
create or replace function public.gerencia_ventas_clientes(desde date, hasta date)
returns table(company text, vendedor text, cliente_key text, cliente text, unidad text, familia text, comprobantes bigint, usd numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  todos boolean := public.puede_ver_ventas_de_todos();
  mios text[] := public.mis_vendedores();
  comerciales text[] := public.vendedores_con_mail();
begin
  if not (todos or public.is_poliplast_oficina()) then return; end if;
  return query
    select t.company, t.vendedor, t.cliente_key, t.cliente, t.unidad, t.familia, t.comprobantes, t.usd
      from public.gerencia_ventas_clientes_todo(desde, hasta) t
     where todos
        or t.vendedor = any(mios)
        or (not (t.vendedor = any(comerciales))
            and exists (select 1 from public.cliente_vendedores cv where cv.cliente_key = t.cliente_key and cv.vendedor = any(mios)));
end;
$$;

create or replace function public.gerencia_ventas(desde date, hasta date)
returns table(company text, pv text, vendedor text, canal text, comprobantes bigint, usd numeric, ars numeric, sin_detalle bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  todos boolean := public.puede_ver_ventas_de_todos();
  mios text[] := public.mis_vendedores();
begin
  if not (todos or public.is_poliplast_oficina()) then return; end if;
  return query
    select t.company, t.pv, t.vendedor, t.canal, t.comprobantes, t.usd, t.ars, t.sin_detalle
      from public.gerencia_ventas_todo(desde, hasta) t
     where todos or t.vendedor = any(mios);
end;
$$;

create or replace function public.gerencia_vendedores_clientes(desde date, hasta date)
returns table(vendedor text, clientes bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  todos boolean := public.puede_ver_ventas_de_todos();
  mios text[] := public.mis_vendedores();
begin
  if not (todos or public.is_poliplast_oficina()) then return; end if;
  return query
    select t.vendedor, t.clientes
      from public.gerencia_vendedores_clientes_todo(desde, hasta) t
     where todos or t.vendedor = any(mios);
end;
$$;

revoke all on function public.gerencia_ventas_clientes(date, date) from public, anon;
revoke all on function public.gerencia_ventas(date, date) from public, anon;
revoke all on function public.gerencia_vendedores_clientes(date, date) from public, anon;
grant execute on function public.gerencia_ventas_clientes(date, date) to authenticated, service_role;
grant execute on function public.gerencia_ventas(date, date) to authenticated, service_role;
grant execute on function public.gerencia_vendedores_clientes(date, date) to authenticated, service_role;
