-- 02/12 Gerencia v2 · ESCRITA SIN APLICAR (pide el OK de Felipe). La app funciona sin esto: cada parte lo avisa.
-- 1) Gerencia puede sacar o sumar productos en Tambores y Máquinas (stock_sku_config), como el Jefe de depósito.
-- 2) poliplast_equipo_nombres(): mail, nombre e id de cada usuario de la app, para que Gerencia vea a cada vendedor
--    con su nombre (hoy app_user_roles solo la leen los administradores) y cuente sus presupuestos.
-- 3) Gerencia y administradores leen los presupuestos (sales_quotes) de todos, para la pestaña Equipo.

create or replace function public.is_poliplast_gerencia()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.app_user_roles r
    where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and r.role = 'gerencia'
      and lower(r.email) like '%@grupopoliplast.com.ar'
  );
$$;
revoke all on function public.is_poliplast_gerencia() from public;
grant execute on function public.is_poliplast_gerencia() to authenticated;

drop policy if exists stock_sku_config_alta on public.stock_sku_config;
create policy stock_sku_config_alta on public.stock_sku_config for insert to authenticated
  with check ((select public.puede_editar_deposito_layout()) or (select public.is_poliplast_gerencia()));
drop policy if exists stock_sku_config_cambio on public.stock_sku_config;
create policy stock_sku_config_cambio on public.stock_sku_config for update to authenticated
  using ((select public.puede_editar_deposito_layout()) or (select public.is_poliplast_gerencia()))
  with check ((select public.puede_editar_deposito_layout()) or (select public.is_poliplast_gerencia()));

create or replace function public.poliplast_equipo_nombres()
returns table(email text, full_name text, user_id uuid)
language sql stable security definer set search_path = public as $$
  select lower(r.email), coalesce(nullif(r.full_name, ''), u.raw_user_meta_data ->> 'full_name', ''), u.id
  from public.app_user_roles r
  left join auth.users u on lower(u.email) = lower(r.email)
  where (select public.is_poliplast_crm_user())
    and lower(r.email) <> 'expedicion@grupopoliplast.com.ar';
$$;
revoke all on function public.poliplast_equipo_nombres() from public;
grant execute on function public.poliplast_equipo_nombres() to authenticated;

drop policy if exists sales_quotes_gerencia_lectura on public.sales_quotes;
create policy sales_quotes_gerencia_lectura on public.sales_quotes for select to authenticated
  using ((select public.is_poliplast_crm_admin()) or (select public.is_poliplast_gerencia()));
