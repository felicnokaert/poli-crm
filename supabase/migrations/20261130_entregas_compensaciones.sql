-- Entregas parciales (30/11, Felipe): compensaciones confirmadas A MANO entre lo que el cliente pagó (factura de
-- Contabilium) y lo que se llevó (remito de Entregas). La app sugiere; una persona de Ventas / Administración confirma.
-- Una fila por (factura, remito, producto, cantidad). factura_id null = remito que NO lleva factura (muestra, cambio,
-- garantía…), con motivo. Lee todo el equipo (Expedición también: avisa al comercial); escribe el equipo menos la cuenta
-- compartida de Expedición (confirma Ventas / Administración). Qué pantalla ve cada uno lo decide el permiso entregas.entregas-parciales.
create table if not exists public.entregas_compensaciones (
  id uuid primary key default gen_random_uuid(),
  factura_id text,
  factura_company text not null default '',
  factura_numero text not null default '',
  remito_id text not null,
  sku text not null default '',
  cantidad numeric not null default 0 check (cantidad >= 0),
  cliente_cuit text not null default '',
  motivo text not null default '',
  created_by text not null default coalesce(auth.email(), ''),
  created_at timestamptz not null default now()
);
create index if not exists entregas_compensaciones_cuit on public.entregas_compensaciones (cliente_cuit);

alter table public.entregas_compensaciones enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'entregas_compensaciones' and policyname = 'entregas_comp_read') then
    create policy entregas_comp_read on public.entregas_compensaciones for select
      using (public.is_poliplast_crm_user());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'entregas_compensaciones' and policyname = 'entregas_comp_insert') then
    create policy entregas_comp_insert on public.entregas_compensaciones for insert
      with check (public.is_poliplast_crm_user() and coalesce(auth.email(), '') <> 'expedicion@grupopoliplast.com.ar');
  end if;
  if not exists (select 1 from pg_policies where tablename = 'entregas_compensaciones' and policyname = 'entregas_comp_delete') then
    create policy entregas_comp_delete on public.entregas_compensaciones for delete
      using (public.is_poliplast_crm_user() and coalesce(auth.email(), '') <> 'expedicion@grupopoliplast.com.ar');
  end if;
end $$;
