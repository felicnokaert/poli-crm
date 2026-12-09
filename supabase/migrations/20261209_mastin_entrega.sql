-- 9/12 (Felipe): MAS TIN.
--  - mastin_pedidos.entrega_fecha: para cuándo lo necesita el cliente (opcional; aparece en el Calendario de MAS TIN).
--  - mastin_remitos.pedido_id: el remito se arma desde UN pedido (uno por pedido). Sin la columna la app igual funciona:
--    el texto del remito lleva «Pedido #N» y así se sabe qué pedido ya tiene remito.
-- Sin políticas nuevas: las dos tablas ya tienen RLS y estas columnas se leen/escriben con las mismas reglas.
alter table public.mastin_pedidos add column if not exists entrega_fecha date;
alter table public.mastin_remitos add column if not exists pedido_id uuid references public.mastin_pedidos(id) on delete set null;
create index if not exists mastin_remitos_pedido_idx on public.mastin_remitos (pedido_id) where pedido_id is not null;
