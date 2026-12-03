-- 03/12 (Felipe): stock mínimo en Full de Mercado Libre por SKU. Con esto, el cron de alertas (lib/crm-alerts.mjs)
-- avisa «Reponer Full» si el stock en Full queda por debajo (además de la regla de menos de 15 días al ritmo de 30 días).
-- Solo suma una columna (no borra ni cambia datos). Lectura y escritura con las políticas que ya tiene stock_sku_config.
alter table public.stock_sku_config add column if not exists full_minimo numeric check (full_minimo is null or full_minimo >= 0);
comment on column public.stock_sku_config.full_minimo is 'Stock mínimo en Full (ML) para este SKU; null = sin mínimo (solo avisa por días de cobertura)';
