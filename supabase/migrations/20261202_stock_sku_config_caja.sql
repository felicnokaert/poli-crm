-- 02/12 (Felipe: «STOCK REAL dibujado» en el Depósito 3D; SIN APLICAR hasta que lo apruebe): medidas de la caja (o del bulto)
-- de cada SKU y cuántas unidades trae, para dibujar las cajas a escala y en cantidad (cajas = stock ÷ unidades por caja).
-- Se cargan en Stock → Clasificar (también a varios a la vez, p. ej. todas las de Penosil). Solo agrega columnas; no borra.
alter table public.stock_sku_config add column if not exists caja_alto_cm numeric check (caja_alto_cm is null or (caja_alto_cm >= 1 and caja_alto_cm <= 300));
alter table public.stock_sku_config add column if not exists caja_ancho_cm numeric check (caja_ancho_cm is null or (caja_ancho_cm >= 1 and caja_ancho_cm <= 300));
alter table public.stock_sku_config add column if not exists caja_largo_cm numeric check (caja_largo_cm is null or (caja_largo_cm >= 1 and caja_largo_cm <= 300));
alter table public.stock_sku_config add column if not exists unidades_por_caja integer check (unidades_por_caja is null or (unidades_por_caja >= 1 and unidades_por_caja <= 10000));
