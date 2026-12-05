-- 7/12 · Ventas → Embudo de oportunidades (src/SalesPipeline.jsx, src/opportunities.mjs). ESCRITA SIN APLICAR: la aplica
-- el orquestador con OK de Felipe. Sin esta migración el embudo funciona en modo automático (solo lee).
--
-- 1) oportunidades: lo que una persona marca a mano sobre un presupuesto (etapa, motivo de pérdida, cierre esperado, nota).
--    id = sales_quotes.id (texto) o «cotice:<id del cliente>». Cada comercial escribe las suyas; administradores, Gerencia
--    y Jefe de ventas, todas. Sin DELETE (volver a la etapa automática = guardar otra etapa).
-- 2) oportunidades_config: probabilidad por etapa (una sola fila). La lee el equipo; la cambian administradores y Jefe de ventas.
-- 3) Lectura de presupuestos para el Jefe de ventas y de renglones para administradores, Gerencia y Jefe de ventas
--    (hoy Gerencia ve los presupuestos pero no sus renglones: los montos le salen en 0).
-- Se puede correr varias veces (if not exists y políticas dentro de do-blocks).

create table if not exists public.oportunidades (
  id text primary key,
  owner_id uuid,
  stage text check (stage is null or stage in ('presupuestado', 'conversacion', 'negociacion', 'ganada', 'perdida')),
  loss_reason text check (loss_reason is null or loss_reason in ('precio', 'plazo', 'proveedor', 'no-respondio', 'otro')),
  note text not null default '' check (char_length(note) <= 1000),
  expected_close date,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  constraint oportunidades_perdida_con_motivo check (stage is distinct from 'perdida' or loss_reason is not null)
);
create index if not exists oportunidades_owner on public.oportunidades (owner_id);
alter table public.oportunidades enable row level security;

create table if not exists public.oportunidades_config (
  id int primary key default 1 check (id = 1),
  probabilities jsonb not null default '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.oportunidades_config enable row level security;

-- Quién ve y cambia todo el embudo: administradores, Gerencia y Jefe de ventas.
create or replace function public.puede_ver_embudo_todo()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.is_poliplast_crm_admin()
      or public.is_poliplast_gerencia()
      or exists (select 1 from public.app_user_roles r
                  where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and r.role = 'jefe_ventas'
                    and lower(r.email) like '%@grupopoliplast.com.ar');
$$;
revoke all on function public.puede_ver_embudo_todo() from public, anon;
grant execute on function public.puede_ver_embudo_todo() to authenticated;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'oportunidades' and policyname = 'oportunidades_leer') then
    create policy oportunidades_leer on public.oportunidades for select to authenticated
      using ((select public.is_poliplast_crm_user()) and (owner_id = (select auth.uid()) or (select public.puede_ver_embudo_todo())));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'oportunidades' and policyname = 'oportunidades_alta') then
    create policy oportunidades_alta on public.oportunidades for insert to authenticated
      with check ((select public.is_poliplast_crm_user()) and (owner_id = (select auth.uid()) or (select public.puede_ver_embudo_todo())));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'oportunidades' and policyname = 'oportunidades_cambio') then
    create policy oportunidades_cambio on public.oportunidades for update to authenticated
      using ((select public.is_poliplast_crm_user()) and (owner_id = (select auth.uid()) or (select public.puede_ver_embudo_todo())))
      with check ((select public.is_poliplast_crm_user()) and (owner_id = (select auth.uid()) or (select public.puede_ver_embudo_todo())));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'oportunidades_config' and policyname = 'oportunidades_config_leer') then
    create policy oportunidades_config_leer on public.oportunidades_config for select to authenticated
      using ((select public.is_poliplast_crm_user()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'oportunidades_config' and policyname = 'oportunidades_config_escribir') then
    create policy oportunidades_config_escribir on public.oportunidades_config for insert to authenticated
      with check ((select public.puede_asignar_vendedor()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'oportunidades_config' and policyname = 'oportunidades_config_cambiar') then
    create policy oportunidades_config_cambiar on public.oportunidades_config for update to authenticated
      using ((select public.puede_asignar_vendedor())) with check ((select public.puede_asignar_vendedor()));
  end if;
  -- Presupuestos: el Jefe de ventas los lee todos (administradores y Gerencia ya los leían).
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sales_quotes' and policyname = 'sales_quotes_embudo_lectura') then
    create policy sales_quotes_embudo_lectura on public.sales_quotes for select to authenticated
      using ((select public.puede_ver_embudo_todo()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sales_quote_items' and policyname = 'sales_quote_items_embudo_lectura') then
    create policy sales_quote_items_embudo_lectura on public.sales_quote_items for select to authenticated
      using ((select public.puede_ver_embudo_todo()));
  end if;
end $$;

grant select, insert, update on public.oportunidades to authenticated;
grant select, insert, update on public.oportunidades_config to authenticated;
