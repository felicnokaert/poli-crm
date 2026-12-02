-- 02/12 Full de Mercado Libre: tipo de logística e inventario de cada publicación.
-- APLICAR ANTES de mezclar la rama canales-limpieza: lib/mercadolibre.mjs ya manda estas columnas al guardar
-- ml_items (sin ellas la sincronización de publicaciones falla). Solo agrega columnas; no borra nada.
alter table public.ml_items add column if not exists logistic_type text, add column if not exists inventory_id text;
create index if not exists ml_items_logistic_type_idx on public.ml_items (logistic_type) where logistic_type is not null;
