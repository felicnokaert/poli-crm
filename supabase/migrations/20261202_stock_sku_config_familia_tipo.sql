-- 02/12 (Felipe, vía orquestador): en Stock → Clasificar también la FAMILIA de cada SKU (pisa la del catálogo en la Hoja)
-- y si es Producto o Combo/kit. Solo agrega columnas (no borra nada). PENDIENTE DEL OK DE FELIPE para aplicarla.
alter table public.stock_sku_config add column if not exists familia text check (familia is null or length(familia) <= 60);
alter table public.stock_sku_config add column if not exists tipo text check (tipo is null or tipo in ('producto', 'combo'));
