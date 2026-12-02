-- 02/12 (Felipe): el CSV de Zipnova son las medidas del PAQUETE de envío (el bulto que se despacha), no la caja de N.
-- Columnas aparte en stock_sku_config. Solo agrega; no toca caja_* ni unidades_por_caja.
alter table public.stock_sku_config add column if not exists paquete_alto_cm numeric check (paquete_alto_cm is null or (paquete_alto_cm >= 1 and paquete_alto_cm <= 300));
alter table public.stock_sku_config add column if not exists paquete_ancho_cm numeric check (paquete_ancho_cm is null or (paquete_ancho_cm >= 1 and paquete_ancho_cm <= 300));
alter table public.stock_sku_config add column if not exists paquete_largo_cm numeric check (paquete_largo_cm is null or (paquete_largo_cm >= 1 and paquete_largo_cm <= 300));
alter table public.stock_sku_config add column if not exists paquete_peso_kg numeric check (paquete_peso_kg is null or (paquete_peso_kg > 0 and paquete_peso_kg <= 2000));
