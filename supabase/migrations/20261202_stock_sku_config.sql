-- 02/12 (Diego, OK de Felipe): datos de cada SKU para la hoja de Stock, que carga Diego (o cualquier administrador):
--   um            unidad de medida: Tambor, Unidad, Tira, Caja, Rollo, Bidón, Balde…
--   presentacion  lo que trae cada una: «250 kg», «20 unidades», «4 m», «6 m x 1,20 m»…
--   tambor_maquina  entra en la sección «Tambores y máquinas» (la ven Gerencia y Expedición)
--   conteo        se cuenta en Conteo (null = todavía no se decidió: se sigue como hasta hoy)
--   dosificado    aparece para dosificar en Dosificado (null = todavía no se decidió)
-- La lee el equipo; la escriben solo los administradores. Sin borrar filas (se destilda).
create table if not exists public.stock_sku_config (
  sku text primary key check (sku = upper(sku) and length(sku) between 1 and 80),
  um text check (um is null or length(um) <= 30),
  presentacion text check (presentacion is null or length(presentacion) <= 80),
  tambor_maquina boolean not null default false,
  conteo boolean,
  dosificado boolean,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.stock_sku_config enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'stock_sku_config' and policyname = 'stock_sku_config_lectura') then
    create policy stock_sku_config_lectura on public.stock_sku_config for select to authenticated using ((select public.is_poliplast_crm_user()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'stock_sku_config' and policyname = 'stock_sku_config_alta') then
    create policy stock_sku_config_alta on public.stock_sku_config for insert to authenticated with check ((select public.is_poliplast_crm_admin()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'stock_sku_config' and policyname = 'stock_sku_config_cambio') then
    create policy stock_sku_config_cambio on public.stock_sku_config for update to authenticated using ((select public.is_poliplast_crm_admin())) with check ((select public.is_poliplast_crm_admin()));
  end if;
end $$;
revoke all on public.stock_sku_config from anon;
grant select, insert, update on public.stock_sku_config to authenticated;
