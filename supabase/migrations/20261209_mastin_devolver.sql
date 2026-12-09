-- 9/12 (Felipe): un pedido MAS TIN «para facturar» no lo edita el comercial: primero Nicolás lo DEVUELVE (si no, capaz
-- ya lo estaba facturando y nos pisamos). Estado nuevo 'devuelto'; el comercial pide la devolución con un motivo.
-- Nicolás edita o devuelve desde su link (clave de servicio). La base frena que la sesión de la app cambie el contenido
-- de un pedido 'para-facturar'.
alter table public.mastin_pedidos drop constraint if exists mastin_pedidos_estado_check;
alter table public.mastin_pedidos add constraint mastin_pedidos_estado_check check (estado in ('para-facturar', 'devuelto', 'facturado', 'cancelado'));
alter table public.mastin_pedidos add column if not exists devolucion_pedida_at timestamptz;
alter table public.mastin_pedidos add column if not exists devolucion_pedida_por text;
alter table public.mastin_pedidos add column if not exists devolucion_motivo text;
alter table public.mastin_pedidos add column if not exists devuelto_at timestamptz;
alter table public.mastin_pedidos add column if not exists editado_at timestamptz;
alter table public.mastin_pedidos add column if not exists editado_por text;

create or replace function public.mastin_pedidos_bloqueo()
returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') = 'authenticated' and old.estado = 'para-facturar' and (
    new.renglones is distinct from old.renglones or new.descuento is distinct from old.descuento
    or new.cliente_nombre is distinct from old.cliente_nombre or new.cliente_cuit is distinct from old.cliente_cuit
    or new.destino is distinct from old.destino or new.destino_texto is distinct from old.destino_texto
    or new.entrega is distinct from old.entrega or new.expreso is distinct from old.expreso or new.mail is distinct from old.mail
    or new.vendedor_id is distinct from old.vendedor_id
    or (new.estado is distinct from old.estado and new.estado not in ('cancelado'))
  ) then
    raise exception 'El pedido está para facturar: pedile a Nicolás que te lo devuelva para editarlo.' using errcode = 'P0001';
  end if;
  if coalesce(auth.role(), '') = 'authenticated' and old.estado = 'facturado' and new.estado is distinct from old.estado then
    raise exception 'El pedido ya está facturado.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists mastin_pedidos_bloqueo on public.mastin_pedidos;
create trigger mastin_pedidos_bloqueo before update on public.mastin_pedidos for each row execute function public.mastin_pedidos_bloqueo();
