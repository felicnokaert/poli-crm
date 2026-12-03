-- Ventas → Mostrador (3/12, Felipe: «Ezequiel tiene más clientes por mostrador»). SIN APLICAR: esperar OK de Felipe.
-- Un pedido de mostrador: el comercial arma el carrito (renglones con precio de lista en USD), lo manda al depósito
-- (Mar del Plata, Braian), el depósito responde «Todo ok» o «Faltantes» con lo que hay por renglón, el comercial acepta
-- o rechaza y queda «Listo para facturar» con unidad de negocio, punto de venta y tipo (FC/COT). La factura o la COT se
-- hace A MANO en Contabilium (la app no escribe allá) y después se anota su número acá.
create table if not exists public.mostrador_pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  vendedor_email text not null default coalesce(auth.jwt() ->> 'email', ''),
  vendedor_nombre text not null default '',
  cliente text not null,
  cuit text not null default '',
  telefono text not null default '',
  deposito text not null default 'Mar del Plata',
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'respondido', 'confirmado', 'rechazado', 'facturado', 'cancelado')),
  modo text not null default 'minorista' check (modo in ('minorista', 'mayorista')),
  -- [{ key, variant_id, sku, name, unit, quantity, gross, net, vat, currency, list }] (precio unitario de lista, USD)
  lineas jsonb not null default '[]'::jsonb,
  -- { kind: 'ok'|'faltantes', lines: [{ key, available }], nota, by, at }
  respuesta jsonb,
  -- renglones finales después de aceptar los faltantes (los que se facturan)
  lineas_finales jsonb,
  unidad text not null default '',
  punto_venta text not null default '',
  tipo_comprobante text not null default '' check (tipo_comprobante in ('', 'FC', 'COT')),
  comprobante text not null default '',
  nota text not null default '',
  historial jsonb not null default '[]'::jsonb
);

create index if not exists mostrador_pedidos_estado_idx on public.mostrador_pedidos (estado, created_at desc);

alter table public.mostrador_pedidos enable row level security;

-- Lee y escribe el equipo del CRM (el comercial y el depósito tocan el mismo pedido). Nadie borra: se cancela.
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'mostrador_pedidos' and policyname = 'mostrador_pedidos_read') then
    create policy mostrador_pedidos_read on public.mostrador_pedidos for select using ((select public.is_poliplast_crm_user()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mostrador_pedidos' and policyname = 'mostrador_pedidos_insert') then
    create policy mostrador_pedidos_insert on public.mostrador_pedidos for insert
      with check ((select public.is_poliplast_crm_user()) and created_by = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mostrador_pedidos' and policyname = 'mostrador_pedidos_update') then
    create policy mostrador_pedidos_update on public.mostrador_pedidos for update
      using ((select public.is_poliplast_crm_user())) with check ((select public.is_poliplast_crm_user()));
  end if;
end $$;
