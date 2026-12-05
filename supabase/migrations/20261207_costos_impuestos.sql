-- 07/12 (Felipe: «que cada costo diga claro qué impuesto lleva, así el contador ve el costo real»).
-- ESCRITA SIN APLICAR: la aplica el orquestador con OK de Felipe. La app anda antes y después (sin estas columnas los
-- impuestos no se guardan y la pantalla lo avisa; los costos siguen como hoy).
--
-- Qué agrega (solo columnas jsonb que admiten NULL y una tabla chica; no borra ni cambia datos):
--   1) purchase_order_item_costs.taxes  — impuestos de cada renglón de una orden de compra: alícuota de IVA, impuesto
--      interno por unidad, peso por unidad (para repartir costos de importación) y la «foto» del costo real c/u
--      (costo_real_unit + neto_ref). Vive al lado del costo: la misma regla de lectura (is_poliplast_costos).
--   2) purchase_order_taxes (order_id → data) — impuestos del comprobante: letra, si el IVA da crédito fiscal,
--      percepciones, retenciones, flete y el bloque de importación (FOB, flete, seguro, derechos, tasa estadística,
--      despachante, puerto, flete interno, IVA y percepciones de aduana, tipo de cambio, prorrateo por valor o peso).
--      Es tabla aparte (y no una columna de purchase_orders) porque purchase_orders la lee toda la oficina y el flete o
--      los derechos también son costos: solo is_poliplast_costos() (03/12).
--   3) gastos.impuestos — alícuota, si el IVA es crédito fiscal (factura A) o costo (ticket, B, C), percepciones e
--      impuesto interno. Misma regla que el gasto (is_poliplast_gastos).
--   4) purchase_item_apply_cost: al recibir, si el renglón tiene la foto del costo real Y fue calculada sobre el costo
--      c/u actual (neto_ref = unit_cost), product_costs recibe el COSTO REAL; si no, el costo c/u como siempre.
-- Se puede correr dos veces (if not exists, create or replace, políticas dentro de do-blocks).

alter table public.purchase_order_item_costs add column if not exists taxes jsonb;
comment on column public.purchase_order_item_costs.taxes is 'Impuestos del renglón (07/12): iva, imp_interno, peso_kg, costo_real_unit, neto_ref. src/cost-taxes.mjs.';

alter table public.gastos add column if not exists impuestos jsonb;
comment on column public.gastos.impuestos is 'Impuestos del gasto (07/12): iva (alícuota), credito_fiscal, percepciones [{kind, amount}], imp_interno. src/cost-taxes.mjs gastoTaxes.';

create table if not exists public.purchase_order_taxes (
  order_id uuid primary key references public.purchase_orders(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
comment on table public.purchase_order_taxes is 'Impuestos del comprobante y costos de importación de cada orden de compra (07/12). Solo is_poliplast_costos().';

alter table public.purchase_order_taxes enable row level security;
revoke all on public.purchase_order_taxes from anon;
grant select, insert, update, delete on public.purchase_order_taxes to authenticated;
grant all on public.purchase_order_taxes to service_role;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_order_taxes' and policyname = 'purchase_order_taxes_read') then
    create policy purchase_order_taxes_read on public.purchase_order_taxes for select to authenticated using ((select public.is_poliplast_costos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_order_taxes' and policyname = 'purchase_order_taxes_insert') then
    create policy purchase_order_taxes_insert on public.purchase_order_taxes for insert to authenticated with check ((select public.is_poliplast_costos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_order_taxes' and policyname = 'purchase_order_taxes_update') then
    create policy purchase_order_taxes_update on public.purchase_order_taxes for update to authenticated using ((select public.is_poliplast_costos())) with check ((select public.is_poliplast_costos()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'purchase_order_taxes' and policyname = 'purchase_order_taxes_delete') then
    create policy purchase_order_taxes_delete on public.purchase_order_taxes for delete to authenticated using ((select public.is_poliplast_costos()));
  end if;
end $$;

-- Igual a la del 03/12 + el costo real cuando la foto está al día. Sin foto (o vieja) se comporta exactamente igual.
create or replace function public.purchase_item_apply_cost()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_sku text;
  v_cost numeric;
  v_taxes jsonb;
  v_real numeric;
  v_ref numeric;
  v_order record;
  v_detail jsonb;
begin
  if coalesce(new.received_qty, 0) <= coalesce(old.received_qty, 0) then
    return new;
  end if;
  v_sku := upper(regexp_replace(coalesce(new.sku, ''), '[[:space:]]+', '', 'g'));
  if v_sku = '' then
    return new;
  end if;
  select c.unit_cost, c.taxes into v_cost, v_taxes from public.purchase_order_item_costs c where c.item_id = new.id;
  if v_cost is null or v_cost <= 0 then
    return new;
  end if;
  select o.number, o.supplier, o.company, o.currency, o.is_test into v_order from public.purchase_orders o where o.id = new.order_id;
  if not found or coalesce(v_order.is_test, false) then
    return new;
  end if;
  v_detail := jsonb_build_object('orden', coalesce(v_order.number::text, ''), 'proveedor', coalesce(v_order.supplier, ''), 'unidad', coalesce(new.unit, ''));
  begin
    v_real := nullif(v_taxes ->> 'costo_real_unit', '')::numeric;
    v_ref := nullif(v_taxes ->> 'neto_ref', '')::numeric;
  exception when others then
    v_real := null; v_ref := null;
  end;
  if v_real is not null and v_real > 0 and v_ref is not null and abs(v_ref - v_cost) < 0.0001 then
    v_detail := v_detail || jsonb_build_object('costo_real', true, 'neto', v_cost);
    v_cost := v_real;
  end if;
  insert into public.product_costs (sku, name, cost, currency, source, company, detail, updated_by, updated_at)
  values (
    v_sku, coalesce(new.name, ''), v_cost,
    case when v_order.currency = 'ARS' then 'ARS' else 'USD' end,
    'compra', coalesce(v_order.company, ''), v_detail,
    coalesce(auth.jwt() ->> 'email', ''), now()
  )
  on conflict (sku) do update set
    name = excluded.name, cost = excluded.cost, currency = excluded.currency, source = excluded.source,
    company = excluded.company, detail = excluded.detail, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return new;
end;
$$;
revoke all on function public.purchase_item_apply_cost() from public, anon, authenticated;
