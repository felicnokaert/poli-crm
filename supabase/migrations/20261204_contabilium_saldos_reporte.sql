-- Reporte de saldos de Contabilium (04/12, Felipe: «los saldos tienen que coincidir TODO»; «proveedores en pesos →
-- pasarlos a USD»). La API de Contabilium NO da el saldo por cliente ni por proveedor (probado el 03/12: ficha sin saldo,
-- cuenta corriente/recibos/reportes 404). Administración baja de Contabilium «Saldos de clientes» y «Saldos de
-- proveedores» (Excel) y lo sube en Facturación → Reporte de Contabilium. Una fila por razón social de cada reporte.
-- Leen: administradores, perfiles Gerencia y Administrativo, y quien tenga Facturación o Compras sumado a mano.
-- Escriben (subir / reemplazar un reporte): solo administradores. Nunca se escribe en Contabilium.
-- SIN APLICAR (04/12): sin la tabla la pantalla compara igual, en memoria, sin guardar.

create or replace function public.is_poliplast_saldos()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) <> 'expedicion@grupopoliplast.com.ar'
    and (
      public.is_poliplast_crm_admin()
      or (
        lower(coalesce(auth.jwt() ->> 'email', '')) like '%@grupopoliplast.com.ar'
        and not exists (
          select 1 from public.module_access m
          where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and m.module = 'facturacion' and m.allowed = false
        )
        and (
          exists (
            select 1 from public.app_user_roles r
            where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and r.role in ('gerencia', 'administrativo')
          )
          or exists (
            select 1 from public.module_access m
            where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and m.module in ('facturacion', 'compras') and m.allowed = true
          )
        )
      )
    );
$$;
revoke all on function public.is_poliplast_saldos() from public, anon;
grant execute on function public.is_poliplast_saldos() to authenticated, service_role;

create table if not exists public.contabilium_saldos_reporte (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('clientes', 'proveedores')),
  company text not null check (company in ('POLIPLAST', 'COMARG', 'FOAMFACTORY', 'POLIOCHO')),
  fecha_reporte date not null,
  razon_social text not null,
  tags text not null default '',
  tipo_doc text not null default '',
  nro_doc text not null default '',
  cond_iva text not null default '',
  saldo numeric not null,
  moneda text not null default 'USD' check (moneda in ('USD', 'ARS')),
  dolar_bna numeric,
  subido_por text not null default coalesce(auth.jwt() ->> 'email', ''),
  subido_at timestamptz not null default now()
);
create index if not exists contabilium_saldos_reporte_ultimo on public.contabilium_saldos_reporte (tipo, company, fecha_reporte desc);

alter table public.contabilium_saldos_reporte enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'contabilium_saldos_reporte' and policyname = 'saldos_reporte_read') then
    create policy saldos_reporte_read on public.contabilium_saldos_reporte for select using ((select public.is_poliplast_saldos()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'contabilium_saldos_reporte' and policyname = 'saldos_reporte_insert') then
    create policy saldos_reporte_insert on public.contabilium_saldos_reporte for insert with check ((select public.is_poliplast_crm_admin()));
  end if;
  -- Reemplazar un reporte del mismo día (borrar las filas de ese tipo, empresa y fecha antes de volver a subirlo).
  if not exists (select 1 from pg_policies where tablename = 'contabilium_saldos_reporte' and policyname = 'saldos_reporte_delete') then
    create policy saldos_reporte_delete on public.contabilium_saldos_reporte for delete using ((select public.is_poliplast_crm_admin()));
  end if;
end $$;

grant select, insert, delete on public.contabilium_saldos_reporte to authenticated;
