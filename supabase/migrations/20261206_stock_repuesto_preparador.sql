-- 06/12 (Felipe, Stock → Clasificar): marca «Repuesto» junto a «Tambor» y «Máquina». SIN APLICAR hasta que lo apruebe.
-- Solo suma una columna a stock_sku_config: las políticas (RLS) de la tabla no cambian, así que la escriben los mismos
-- que hoy (administradores) y la leen los mismos. Sin esta migración la app anda igual: no manda es_repuesto y los
-- repuestos se siguen separando por el nombre (src/tambores.mjs separarMaquinas).
-- El PREPARADOR no necesita migración: vive en etq_config.ubicaciones (por SKU, igual que zona y pasillo).
alter table public.stock_sku_config add column if not exists es_repuesto boolean;
