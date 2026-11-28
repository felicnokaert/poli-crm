-- Compras: órdenes de compra, sus renglones y el historial (28/11, Felipe: «saber qué estamos por recibir, si está
-- pagada, si llegó, demora, desde dónde sale, por dónde viene; al recibir, preguntar si se suma al conteo»).
-- Pago y llegada van por separado (a veces se paga y no llega). Lee y escribe el equipo; borrar, solo administradores.
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  number text not null default ('OC-' || to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'YYMMDD-HH24MISS')),
  supplier text not null default '',
  company text not null default '',
  depot text not null default 'vd' check (depot in ('vd', 'mdq', 'otro')),
  status text not null default 'borrador' check (status in ('borrador', 'pedida', 'en_camino', 'recibida_parcial', 'recibida', 'cancelada')),
  paid boolean not null default false,
  paid_at date,
  payment_ref text not null default '',
  invoice_ref text not null default '',
  ordered_at date,
  eta date,
  origin text not null default '',
  carrier text not null default '',
  tracking text not null default '',
  currency text not null default 'USD' check (currency in ('USD', 'ARS')),
  notes text not null default '',
  created_by uuid default auth.uid(),
  created_by_email text not null default coalesce(auth.jwt() ->> 'email', ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.purchase_orders(id) on delete cascade,
  sku text not null default '',
  name text not null default '',
  unit text not null default '',
  quantity numeric not null default 0 check (quantity >= 0),
  unit_cost numeric,
  received_qty numeric not null default 0 check (received_qty >= 0),
  added_to_count boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists purchase_order_items_order on public.purchase_order_items(order_id);

create table if not exists public.purchase_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.purchase_orders(id) on delete cascade,
  kind text not null,
  detail jsonb not null default '{}'::jsonb,
  by_email text not null default coalesce(auth.jwt() ->> 'email', ''),
  at timestamptz not null default now()
);
create index if not exists purchase_order_events_order on public.purchase_order_events(order_id);

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.purchase_order_events enable row level security;

do $$
declare t text;
begin
  foreach t in array array['purchase_orders', 'purchase_order_items', 'purchase_order_events'] loop
    if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_read') then
      execute format('create policy %I on public.%I for select using (public.is_poliplast_crm_user())', t || '_read', t);
    end if;
    if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_insert') then
      execute format('create policy %I on public.%I for insert with check (public.is_poliplast_crm_user())', t || '_insert', t);
    end if;
    if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_update') then
      execute format('create policy %I on public.%I for update using (public.is_poliplast_crm_user()) with check (public.is_poliplast_crm_user())', t || '_update', t);
    end if;
    if not exists (select 1 from pg_policies where tablename = t and policyname = t || '_delete') then
      -- Renglones: los borra quien edita la orden; órdenes y historial, solo administradores.
      execute format('create policy %I on public.%I for delete using (%s)', t || '_delete', t, case when t = 'purchase_order_items' then 'public.is_poliplast_crm_user()' else 'public.is_poliplast_crm_admin()' end);
    end if;
  end loop;
end $$;
