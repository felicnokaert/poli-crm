-- 03/12 (decisión de Felipe 2/12, OK 3/12): los COSTOS solo los ven administradores, perfil gerencia, perfil deposito
-- (Jefe de depósito) y quien tenga module_access 'costos' = true  →  public.is_poliplast_costos() (ya aplicada).
--
-- El testeo del 3/12 encontró dos costos que seguía leyendo cualquier cuenta de oficina (comercial, administrativo):
--   1) purchase_order_items.unit_cost  (órdenes de compra; políticas con is_poliplast_oficina)
--   2) ml_item_economics.unit_cost / cost_note  (costo cargado a mano por publicación de ML; lectura is_poliplast_oficina)
--
-- Solución: el costo se MUDA a una tabla aparte, con RLS is_poliplast_costos(), y la columna vieja queda siempre vacía.
--   * purchase_order_item_costs (item_id → costo). La orden (proveedor, cantidades, estado, recibido) la sigue viendo y
--     armando todo Compras; el costo, solo quien tiene permiso de costos.
--   * ml_item_costs (publicación → costo y nota). Comisión, envío y ventas siguen en ml_item_economics para todos.
--   * Un disparador «desvía» cualquier valor que todavía se escriba en la columna vieja (una pestaña abierta con la versión
--     anterior, la IA que lee una factura, un cron viejo) a la tabla nueva y deja la columna en NULL. Así quien no ve
--     costos puede seguir ARMANDO una orden con costos (por ejemplo, la que lee la IA de la factura) sin poder leerlos.
--   * Al RECIBIR mercadería, la base pasa sola el costo de la orden a product_costs (antes lo hacía el navegador y, si quien
--     recibía no tenía permiso, el costo quedaba escrito en el historial de la orden, que lee toda la oficina).
--
-- Orden: publicar primero la app (lee la tabla nueva si existe y si no, la columna) y DESPUÉS aplicar esta migración.
-- Se puede correr dos veces (if not exists, create or replace, drop ... if exists, copias con on conflict).
-- No borra datos: copia los costos a la tabla nueva y recién después vacía la columna vieja.

-- ---------------------------------------------------------------------------------------------------------------
-- 1) Órdenes de compra
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.purchase_order_item_costs (
  item_id uuid primary key references public.purchase_order_items(id) on delete cascade deferrable initially deferred,
  unit_cost numeric,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
comment on table public.purchase_order_item_costs is 'Costo unitario de cada renglón de una orden de compra. Solo is_poliplast_costos() (03/12).';
comment on column public.purchase_order_items.unit_cost is 'NO USAR (03/12): siempre NULL; el costo vive en purchase_order_item_costs. Lo que se escribe acá se desvía solo.';

alter table public.purchase_order_item_costs enable row level security;
revoke all on public.purchase_order_item_costs from anon;
grant select, insert, update, delete on public.purchase_order_item_costs to authenticated;
grant all on public.purchase_order_item_costs to service_role;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_order_item_costs' and policyname = 'purchase_order_item_costs_read') then
    create policy purchase_order_item_costs_read on public.purchase_order_item_costs for select to authenticated using ((select public.is_poliplast_costos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_order_item_costs' and policyname = 'purchase_order_item_costs_insert') then
    create policy purchase_order_item_costs_insert on public.purchase_order_item_costs for insert to authenticated with check ((select public.is_poliplast_costos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_order_item_costs' and policyname = 'purchase_order_item_costs_update') then
    create policy purchase_order_item_costs_update on public.purchase_order_item_costs for update to authenticated using ((select public.is_poliplast_costos())) with check ((select public.is_poliplast_costos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_order_item_costs' and policyname = 'purchase_order_item_costs_delete') then
    create policy purchase_order_item_costs_delete on public.purchase_order_item_costs for delete to authenticated using ((select public.is_poliplast_costos()));
  end if;
end $$;

-- Copia lo que ya hay y vacía la columna vieja (la segunda vez no encuentra nada que copiar).
insert into public.purchase_order_item_costs (item_id, unit_cost, updated_at, updated_by)
select id, unit_cost, now(), 'migracion 20261203'
from public.purchase_order_items
where unit_cost is not null
on conflict (item_id) do nothing;

update public.purchase_order_items set unit_cost = null where unit_cost is not null;

-- Desvío: lo que llegue a purchase_order_items.unit_cost va a la tabla de costos y la columna queda NULL.
-- SECURITY DEFINER: quien arma la orden sin permiso de costos puede CARGAR el costo (p. ej. lo leído de la factura),
-- pero nunca leerlo. La política de purchase_order_items (oficina) ya decide quién puede escribir el renglón.
create or replace function public.purchase_item_cost_divert()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.unit_cost is not null then
    insert into public.purchase_order_item_costs (item_id, unit_cost, updated_at, updated_by)
    values (new.id, new.unit_cost, now(), coalesce(auth.jwt() ->> 'email', ''))
    on conflict (item_id) do update set unit_cost = excluded.unit_cost, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
    new.unit_cost := null;
  end if;
  return new;
end;
$$;
revoke all on function public.purchase_item_cost_divert() from public, anon, authenticated;

drop trigger if exists purchase_item_cost_divert on public.purchase_order_items;
create trigger purchase_item_cost_divert
  before insert or update on public.purchase_order_items
  for each row execute function public.purchase_item_cost_divert();

-- Al recibir (sube received_qty) en una orden REAL: el costo del renglón pasa a ser el costo del SKU (source 'compra').
-- Misma fila que armaba el navegador (src/product-costs.mjs purchaseCostRow). Las órdenes de práctica no tocan costos.
create or replace function public.purchase_item_apply_cost()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_sku text;
  v_cost numeric;
  v_order record;
begin
  if coalesce(new.received_qty, 0) <= coalesce(old.received_qty, 0) then
    return new;
  end if;
  v_sku := upper(regexp_replace(coalesce(new.sku, ''), '[[:space:]]+', '', 'g'));
  if v_sku = '' then
    return new;
  end if;
  select c.unit_cost into v_cost from public.purchase_order_item_costs c where c.item_id = new.id;
  if v_cost is null or v_cost <= 0 then
    return new;
  end if;
  select o.number, o.supplier, o.company, o.currency, o.is_test into v_order from public.purchase_orders o where o.id = new.order_id;
  if not found or coalesce(v_order.is_test, false) then
    return new;
  end if;
  insert into public.product_costs (sku, name, cost, currency, source, company, detail, updated_by, updated_at)
  values (
    v_sku, coalesce(new.name, ''), v_cost,
    case when v_order.currency = 'ARS' then 'ARS' else 'USD' end,
    'compra', coalesce(v_order.company, ''),
    jsonb_build_object('orden', coalesce(v_order.number::text, ''), 'proveedor', coalesce(v_order.supplier, ''), 'unidad', coalesce(new.unit, '')),
    coalesce(auth.jwt() ->> 'email', ''), now()
  )
  on conflict (sku) do update set
    name = excluded.name, cost = excluded.cost, currency = excluded.currency, source = excluded.source,
    company = excluded.company, detail = excluded.detail, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return new;
end;
$$;
revoke all on function public.purchase_item_apply_cost() from public, anon, authenticated;

drop trigger if exists purchase_item_apply_cost on public.purchase_order_items;
create trigger purchase_item_apply_cost
  after update of received_qty on public.purchase_order_items
  for each row execute function public.purchase_item_apply_cost();

-- ---------------------------------------------------------------------------------------------------------------
-- 2) Mercado Libre: costo cargado a mano por publicación
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.ml_item_costs (
  id text primary key,
  seller_id text not null default '',
  unit_cost numeric,
  cost_note text not null default '',
  updated_at timestamptz not null default now()
);
comment on table public.ml_item_costs is 'Costo por unidad cargado a mano por publicación de ML (antes ml_item_economics.unit_cost). Solo is_poliplast_costos(); escribe el servidor (03/12).';
comment on column public.ml_item_economics.unit_cost is 'NO USAR (03/12): siempre NULL; el costo vive en ml_item_costs.';
comment on column public.ml_item_economics.cost_note is 'NO USAR (03/12): siempre vacía; la nota vive en ml_item_costs.';

alter table public.ml_item_costs enable row level security;
revoke all on public.ml_item_costs from anon, authenticated;
grant select on public.ml_item_costs to authenticated;
grant all on public.ml_item_costs to service_role;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ml_item_costs' and policyname = 'ml_item_costs_read') then
    create policy ml_item_costs_read on public.ml_item_costs for select to authenticated using ((select public.is_poliplast_costos()));
  end if;
end $$;

insert into public.ml_item_costs (id, seller_id, unit_cost, cost_note, updated_at)
select id, coalesce(seller_id, ''), unit_cost, coalesce(cost_note, ''), coalesce(updated_at, now())
from public.ml_item_economics
where unit_cost is not null or coalesce(cost_note, '') <> ''
on conflict (id) do nothing;

update public.ml_item_economics set unit_cost = null, cost_note = ''
where unit_cost is not null or coalesce(cost_note, '') <> '';

create or replace function public.ml_item_cost_divert()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.unit_cost is not null or coalesce(new.cost_note, '') <> '' then
    insert into public.ml_item_costs (id, seller_id, unit_cost, cost_note, updated_at)
    values (new.id, coalesce(new.seller_id, ''), new.unit_cost, coalesce(new.cost_note, ''), now())
    on conflict (id) do update set seller_id = excluded.seller_id, unit_cost = excluded.unit_cost, cost_note = excluded.cost_note, updated_at = excluded.updated_at;
    new.unit_cost := null;
    new.cost_note := '';
  end if;
  return new;
end;
$$;
revoke all on function public.ml_item_cost_divert() from public, anon, authenticated;

drop trigger if exists ml_item_cost_divert on public.ml_item_economics;
create trigger ml_item_cost_divert
  before insert or update on public.ml_item_economics
  for each row execute function public.ml_item_cost_divert();
