-- 02/12 (OK de Felipe): dos cierres de seguridad en la base.
--
-- 1) COSTOS (product_costs y la vista v_costo_sku, que es security_invoker). Decisión de Felipe (02/12, textual):
--    «Costos, no. Cualquier cuenta del equipo, no. Las cuentas habilitadas son gerencia y jefe de depósito.»
--    Leer y cambiar: administradores (is_poliplast_crm_admin), perfil 'gerencia', perfil 'deposito' (Jefe de depósito,
--    que hace Compras → Recibir mercadería) y quien tenga el permiso explícito module_access 'costos' = true.
--    module_access 'costos' = false se lo saca aunque sea Gerencia o Jefe de depósito. NO Administrativo, NO Comercial,
--    NO Compras por sí solo, nunca expedicion@. Si alguien sin permiso recibe mercadería, la app guarda ese costo como
--    PENDIENTE en el historial de la orden (no toca product_costs).
--    Las funciones del servidor (service_role) no pasan por RLS: crons de Contabilium, motor de precios, etc. siguen igual.
--    Para que Productos (comerciales) y Stock (quien edita precios) sigan viendo el PRECIO de Contabilium (que vive en
--    product_costs.detail), contabilium_precios_sku() devuelve solo sku + precio + precioFinal, sin costo ni rentabilidad.
--
-- 2) expedicion@ (cuenta compartida del depósito) deja de leer contabilium_comprobantes, contabilium_items,
--    contabilium_clientes y ml_item_economics. El resto del equipo sigue igual.
--
-- Se puede correr dos veces (create or replace + drop policy if exists).

-- ¿Puede ver y cambiar costos? (misma forma que is_poliplast_gastos)
create or replace function public.is_poliplast_costos()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) <> 'expedicion@grupopoliplast.com.ar'
    and (
      public.is_poliplast_crm_admin()
      or (
        lower(coalesce(auth.jwt() ->> 'email', '')) like '%@grupopoliplast.com.ar'
        and not exists (
          select 1 from public.module_access m
          where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and m.module = 'costos' and m.allowed = false
        )
        and (
          exists (
            select 1 from public.app_user_roles r
            where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and r.role in ('gerencia', 'deposito')
          )
          or exists (
            select 1 from public.module_access m
            where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and m.module = 'costos' and m.allowed = true
          )
        )
      )
    );
$$;

-- Equipo de oficina: cualquier cuenta del CRM menos la cuenta compartida del depósito.
create or replace function public.is_poliplast_oficina()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.is_poliplast_crm_user()
    and lower(coalesce(auth.jwt() ->> 'email', '')) <> 'expedicion@grupopoliplast.com.ar';
$$;

revoke all on function public.is_poliplast_costos() from public, anon;
revoke all on function public.is_poliplast_oficina() from public, anon;
grant execute on function public.is_poliplast_costos() to authenticated, service_role;
grant execute on function public.is_poliplast_oficina() to authenticated, service_role;

-- Precio de venta de Contabilium por SKU (sin costo ni rentabilidad) para quien no ve costos.
create or replace function public.contabilium_precios_sku()
returns table (sku text, precio numeric, precio_final numeric)
language sql
stable
security definer
set search_path to 'public'
as $$
  select p.sku, p.precio, p.precio_final
  from (
    select upper(trim(c.sku)) as sku,
           case when jsonb_typeof(c.detail -> 'precio') = 'number' then (c.detail ->> 'precio')::numeric end as precio,
           case when jsonb_typeof(c.detail -> 'precioFinal') = 'number' then (c.detail ->> 'precioFinal')::numeric end as precio_final
    from public.product_costs c
    where public.is_poliplast_oficina()
      and c.source = 'contabilium'
      and jsonb_typeof(c.detail) = 'object'
  ) p
  where coalesce(p.precio_final, p.precio, 0) > 0;
$$;

revoke all on function public.contabilium_precios_sku() from public, anon;
grant execute on function public.contabilium_precios_sku() to authenticated, service_role;

-- 1) product_costs: solo con permiso de costos.
alter table public.product_costs enable row level security;
drop policy if exists product_costs_read on public.product_costs;
drop policy if exists product_costs_write on public.product_costs;
drop policy if exists product_costs_update on public.product_costs;
create policy product_costs_read on public.product_costs
  for select to authenticated
  using ((select public.is_poliplast_costos()));
create policy product_costs_write on public.product_costs
  for insert to authenticated
  with check ((select public.is_poliplast_costos()) and source = any (array['compra'::text, 'manual'::text]));
create policy product_costs_update on public.product_costs
  for update to authenticated
  using ((select public.is_poliplast_costos()))
  with check ((select public.is_poliplast_costos()) and source = any (array['compra'::text, 'manual'::text]));

-- 2) Facturación de Contabilium y economía de ML: todo el equipo menos expedicion@.
drop policy if exists contabilium_comprobantes_read on public.contabilium_comprobantes;
create policy contabilium_comprobantes_read on public.contabilium_comprobantes
  for select to authenticated using ((select public.is_poliplast_oficina()));

drop policy if exists contabilium_items_read on public.contabilium_items;
create policy contabilium_items_read on public.contabilium_items
  for select to authenticated using ((select public.is_poliplast_oficina()));

drop policy if exists contabilium_clientes_read on public.contabilium_clientes;
create policy contabilium_clientes_read on public.contabilium_clientes
  for select to authenticated using ((select public.is_poliplast_oficina()));

drop policy if exists ml_item_economics_read on public.ml_item_economics;
create policy ml_item_economics_read on public.ml_item_economics
  for select to authenticated using ((select public.is_poliplast_oficina()));
