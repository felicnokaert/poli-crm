-- Ventas → Mostrador (3/12, Felipe: «Ezequiel tiene más clientes por mostrador»). SIN APLICAR: esperar OK de Felipe.
-- Se puede correr dos veces.
-- Un pedido de mostrador: el comercial (Ezequiel) arma el carrito (renglones con precio de lista en USD), lo manda al
-- depósito de Mar del Plata, el depósito (Braian, desde Entregas en la app de conteo, por /api/entregas/mostrador con la
-- clave del servidor) responde «Todo ok» o «Faltantes» con lo que hay por renglón, el comercial acepta o rechaza y queda
-- «Listo para facturar» con línea, empresa, punto de venta y tipo (FC/COT). La factura o la COT se hace A MANO en
-- Contabilium (la app no escribe allá) y después se anota su número acá. El cobro en caja queda en `cobro`.
--
-- Quién: SOLO administradores y quien tenga tildado Ventas → Mostrador en «Qué ve» (module_access 'sales.mostrador').
-- El depósito (expedición) no entra con usuario: lo hace el servidor con la clave de servicio (salta la RLS).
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
  -- línea de venta: define empresa y punto de venta por defecto (resinplast → POLIPLAST 0011; imperpur → FOAMFACTORY 0008)
  linea text not null default 'resinplast' check (linea in ('resinplast', 'imperpur', 'otra')),
  -- [{ key, variant_id, sku, name, unit, quantity, gross, net, vat, currency, list }] (precio unitario de lista, USD)
  lineas jsonb not null default '[]'::jsonb,
  -- { kind: 'ok'|'faltantes', lines: [{ key, available }], nota, by, deposito, at }
  respuesta jsonb,
  -- renglones finales después de aceptar los faltantes (los que se facturan)
  lineas_finales jsonb,
  unidad text not null default '',
  punto_venta text not null default '',
  tipo_comprobante text not null default '' check (tipo_comprobante in ('', 'FC', 'COT')),
  comprobante text not null default '',
  -- { medio: efectivo|transferencia|tarjeta|mercadopago, monto (pesos), moneda, caja, caja_id, movimiento_id, nota, by, at }
  cobro jsonb,
  nota text not null default '',
  historial jsonb not null default '[]'::jsonb
);

-- Por si la tabla ya existía con la versión anterior de esta migración.
alter table public.mostrador_pedidos add column if not exists linea text not null default 'resinplast';
alter table public.mostrador_pedidos add column if not exists cobro jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'mostrador_pedidos_linea_check' and conrelid = 'public.mostrador_pedidos'::regclass) then
    alter table public.mostrador_pedidos add constraint mostrador_pedidos_linea_check check (linea in ('resinplast', 'imperpur', 'otra'));
  end if;
end $$;

create index if not exists mostrador_pedidos_estado_idx on public.mostrador_pedidos (estado, created_at desc);
create index if not exists mostrador_pedidos_deposito_idx on public.mostrador_pedidos (deposito, estado);

-- ¿Puede usar Mostrador? Administradores, o el tilde Ventas → Mostrador en «Qué ve». Expedición nunca.
create or replace function public.puede_usar_mostrador()
returns boolean language sql stable security definer set search_path = public as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) <> 'expedicion@grupopoliplast.com.ar' and (
    public.is_poliplast_crm_admin()
    or exists (
      select 1 from public.module_access m
       where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
         and m.module = 'sales.mostrador' and m.allowed
         and lower(m.email) like '%@grupopoliplast.com.ar'
    )
  );
$$;
revoke all on function public.puede_usar_mostrador() from public, anon;
grant execute on function public.puede_usar_mostrador() to authenticated;

alter table public.mostrador_pedidos enable row level security;

-- Nadie borra: se cancela. Alta solo a nombre propio.
drop policy if exists mostrador_pedidos_read on public.mostrador_pedidos;
create policy mostrador_pedidos_read on public.mostrador_pedidos for select to authenticated
  using ((select public.puede_usar_mostrador()));
drop policy if exists mostrador_pedidos_insert on public.mostrador_pedidos;
create policy mostrador_pedidos_insert on public.mostrador_pedidos for insert to authenticated
  with check ((select public.puede_usar_mostrador()) and created_by = (select auth.uid()));
drop policy if exists mostrador_pedidos_update on public.mostrador_pedidos;
create policy mostrador_pedidos_update on public.mostrador_pedidos for update to authenticated
  using ((select public.puede_usar_mostrador())) with check ((select public.puede_usar_mostrador()));

grant select, insert, update on public.mostrador_pedidos to authenticated;

-- Para habilitar a Ezequiel (lo hace Felipe en Equipo y cuentas → Qué ve, o con esta fila):
--   insert into public.module_access (email, module, allowed)
--   values ('ezequiel@grupopoliplast.com.ar', 'sales.mostrador', true)
--   on conflict (email, module) do update set allowed = true;
