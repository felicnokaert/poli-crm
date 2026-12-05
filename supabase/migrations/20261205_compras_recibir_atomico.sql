-- 05/12 (testeo, SIN APLICAR: la aplica el orquestador con OK de Felipe).
-- Recibir mercadería sumaba «recibido + lo que llegó» con el número que había en la pantalla: si dos personas
-- recibían la misma orden a la vez, la segunda pisaba a la primera. Esta función suma en un solo paso en la base.
-- security invoker: valen las mismas políticas (RLS) de purchase_order_items que para quien la llama.
create or replace function public.purchase_item_receive(p_item uuid, p_qty numeric, p_added boolean default false)
returns setof public.purchase_order_items
language sql
security invoker
set search_path = public
as $$
  update public.purchase_order_items
     set received_qty = received_qty + greatest(coalesce(p_qty, 0), 0),
         added_to_count = added_to_count or coalesce(p_added, false)
   where id = p_item
  returning *;
$$;

revoke all on function public.purchase_item_receive(uuid, numeric, boolean) from public, anon;
grant execute on function public.purchase_item_receive(uuid, numeric, boolean) to authenticated;
