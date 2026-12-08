-- 7/12 (Felipe): módulo MAS TIN, pasos 1 y 2.
-- 1) El comercial (Juan, David o Felipe) carga el pedido de sistemas en la app (mastin_pedidos) en vez del grupo.
-- 2) Juan Manuel factura en Contabilium (POLIOCHO, punto de venta 0003) como siempre; la función
--    mastin_vincular_facturas() (pg_cron cada 3 minutos) une la factura al pedido por cliente (CUIT o nombre) y
--    productos, y deja el VENDEDOR del pedido en la factura (comprobante_vendedor + disparador): así la venta deja de
--    figurar como de administración (Nicolás, IDVendedor 18003) y aparece en Ventas y comisiones del comercial.
-- Sin políticas de borrado: un pedido se cancela (estado), no se borra.

create table if not exists public.mastin_pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  created_at timestamptz not null default now(),
  created_by text not null default '',
  updated_at timestamptz not null default now(),
  vendedor_id text not null,
  vendedor_nombre text not null default '',
  cliente_nombre text not null,
  cliente_cuit text not null default '',
  cliente_ficha text not null default '',
  renglones jsonb not null default '[]',
  descuento numeric not null default 0 check (descuento >= 0 and descuento <= 50),
  destino text not null default 'cliente' check (destino in ('cliente', 'villa-dominico', 'otro')),
  destino_texto text not null default '',
  entrega text not null default 'expreso' check (entrega in ('expreso', 'retira')),
  expreso text not null default '',
  mail text not null default '',
  nota text not null default '',
  estado text not null default 'para-facturar' check (estado in ('para-facturar', 'facturado', 'cancelado')),
  cancelado_motivo text not null default '',
  factura_company text,
  factura_id text,
  factura_numero text,
  factura_fecha date,
  factura_at timestamptz,
  vinculado_por text not null default ''
);
create index if not exists mastin_pedidos_estado on public.mastin_pedidos (estado, created_at desc);
create unique index if not exists mastin_pedidos_factura on public.mastin_pedidos (factura_company, factura_id) where factura_id is not null;

alter table public.mastin_pedidos enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'mastin_pedidos' and policyname = 'mastin_pedidos_leer') then
    create policy mastin_pedidos_leer on public.mastin_pedidos for select to authenticated using ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mastin_pedidos' and policyname = 'mastin_pedidos_alta') then
    create policy mastin_pedidos_alta on public.mastin_pedidos for insert to authenticated with check ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'mastin_pedidos' and policyname = 'mastin_pedidos_editar') then
    create policy mastin_pedidos_editar on public.mastin_pedidos for update to authenticated using ((select public.is_poliplast_oficina())) with check ((select public.is_poliplast_oficina()));
  end if;
end $$;

-- Vendedor de cada comprobante cuando Contabilium no lo sabe (POLIOCHO 0003 sale facturado por administración).
create table if not exists public.comprobante_vendedor (
  company text not null,
  comprobante_id text not null,
  vendedor text not null,
  origen text not null default 'manual' check (origen in ('mastin-pedido', 'manual')),
  pedido_id uuid references public.mastin_pedidos(id),
  asignado_por text not null default '',
  created_at timestamptz not null default now(),
  primary key (company, comprobante_id)
);
alter table public.comprobante_vendedor enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'comprobante_vendedor' and policyname = 'comprobante_vendedor_leer') then
    create policy comprobante_vendedor_leer on public.comprobante_vendedor for select to authenticated using ((select public.is_poliplast_oficina()));
  end if;
end $$;

-- La copia de Contabilium se vuelve a escribir cada pocos minutos: el vendedor asignado se respeta siempre.
create or replace function public.comprobante_vendedor_aplicar() returns trigger language plpgsql security definer set search_path = public as $$
declare v text;
begin
  select cv.vendedor into v from public.comprobante_vendedor cv where cv.company = new.company and cv.comprobante_id = new.id;
  if v is not null then new.vendedor := v; end if;
  return new;
end $$;
drop trigger if exists comprobante_vendedor_aplicar on public.contabilium_comprobantes;
create trigger comprobante_vendedor_aplicar before insert or update on public.contabilium_comprobantes
  for each row execute function public.comprobante_vendedor_aplicar();

-- Asignar (o cambiar) el vendedor de una factura 0003 a mano: Juan, David o Felipe. Lo hace la oficina.
create or replace function public.mastin_asignar_vendedor(p_company text, p_comprobante text, p_vendedor text, p_pedido uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (select public.is_poliplast_oficina()) then raise exception 'Sin permiso'; end if;
  if p_vendedor not in ('19719', '20224', '20594') then raise exception 'Vendedor inválido'; end if;
  if not exists (select 1 from public.contabilium_comprobantes c where c.company = p_company and c.id = p_comprobante and c.numero like '0003-%') then
    raise exception 'No es una factura del punto de venta 0003';
  end if;
  insert into public.comprobante_vendedor (company, comprobante_id, vendedor, origen, pedido_id, asignado_por)
  values (p_company, p_comprobante, p_vendedor, case when p_pedido is null then 'manual' else 'mastin-pedido' end, p_pedido, coalesce(auth.jwt() ->> 'email', ''))
  on conflict (company, comprobante_id) do update set vendedor = excluded.vendedor, origen = excluded.origen,
    pedido_id = coalesce(excluded.pedido_id, public.comprobante_vendedor.pedido_id), asignado_por = excluded.asignado_por, created_at = now();
  update public.contabilium_comprobantes set vendedor = p_vendedor where company = p_company and id = p_comprobante;
  if p_pedido is not null then
    update public.mastin_pedidos p set estado = 'facturado', factura_company = c.company, factura_id = c.id, factura_numero = c.numero,
      factura_fecha = c.fecha, factura_at = now(), vinculado_por = coalesce(auth.jwt() ->> 'email', ''), updated_at = now()
    from public.contabilium_comprobantes c where p.id = p_pedido and c.company = p_company and c.id = p_comprobante;
  end if;
end $$;
revoke all on function public.mastin_asignar_vendedor(text, text, text, uuid) from public, anon;
grant execute on function public.mastin_asignar_vendedor(text, text, text, uuid) to authenticated;

-- Une cada pedido «para facturar» con su factura 0003: mismo cliente (CUIT de la ficha o nombre normalizado),
-- facturada desde el día anterior al pedido, sin otro pedido, y con al menos un producto en común (si ya llegaron
-- los renglones). Si hay varias, la más vieja. Devuelve cuántos unió.
create or replace function public.mastin_vincular_facturas() returns integer language plpgsql security definer set search_path = public as $$
declare p record; f record; n integer := 0;
begin
  for p in select * from public.mastin_pedidos where estado = 'para-facturar' order by created_at loop
    select c.company, c.id, c.numero, c.fecha into f
    from public.contabilium_comprobantes c
    left join public.contabilium_clientes cl on cl.company = c.company and cl.id = c.cliente_id
    where c.company = 'POLIOCHO' and c.numero like '0003-%' and c.tipo like 'FC%'
      and c.fecha >= ((p.created_at at time zone 'America/Argentina/Buenos_Aires')::date - 1)
      and not exists (select 1 from public.mastin_pedidos o where o.factura_company = c.company and o.factura_id = c.id)
      and (
        (length(regexp_replace(p.cliente_cuit, '\D', '', 'g')) = 11 and regexp_replace(coalesce(cl.cuit, ''), '\D', '', 'g') = regexp_replace(p.cliente_cuit, '\D', '', 'g'))
        or public.memoria_nombre(coalesce(cl.razon_social, c.cliente)) = public.memoria_nombre(p.cliente_nombre)
        or public.memoria_nombre(c.cliente) = public.memoria_nombre(p.cliente_nombre)
      )
      and (
        not exists (select 1 from public.contabilium_items i where i.company = c.company and i.comprobante_id = c.id)
        or exists (select 1 from public.contabilium_items i where i.company = c.company and i.comprobante_id = c.id
                   and i.codigo in (select r ->> 'codigo' from jsonb_array_elements(p.renglones) r))
      )
    order by c.fecha, c.numero
    limit 1;
    if found then
      insert into public.comprobante_vendedor (company, comprobante_id, vendedor, origen, pedido_id, asignado_por)
      values (f.company, f.id, p.vendedor_id, 'mastin-pedido', p.id, 'automático')
      on conflict (company, comprobante_id) do nothing;
      update public.contabilium_comprobantes set vendedor = p.vendedor_id where company = f.company and id = f.id
        and exists (select 1 from public.comprobante_vendedor cv where cv.company = f.company and cv.comprobante_id = f.id and cv.vendedor = p.vendedor_id);
      update public.mastin_pedidos set estado = 'facturado', factura_company = f.company, factura_id = f.id, factura_numero = f.numero,
        factura_fecha = f.fecha, factura_at = now(), vinculado_por = 'automático', updated_at = now() where id = p.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.mastin_vincular_facturas() from public, anon, authenticated;

-- Cada 3 minutos de lunes a sábado, de 7 a 21 (hora argentina = 10 a 0 UTC).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'mastin-vincular';
    perform cron.schedule('mastin-vincular', '*/3 10-23 * * 1-6', 'select public.mastin_vincular_facturas()');
  end if;
end $$;
