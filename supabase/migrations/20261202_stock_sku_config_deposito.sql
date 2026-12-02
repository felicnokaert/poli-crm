-- 02/12 (testeo por perfil): el Jefe de depósito también clasifica (unidad, presentación, medidas, tildes) en
-- Stock → Clasificar. Mismo criterio que el Depósito 3D (puede_editar_deposito_layout: administradores y rol
-- «deposito» del dominio, nunca la cuenta compartida de Expedición). Lectura sin cambios.
drop policy if exists stock_sku_config_alta on public.stock_sku_config;
create policy stock_sku_config_alta on public.stock_sku_config for insert to authenticated
  with check ((select public.puede_editar_deposito_layout()));
drop policy if exists stock_sku_config_cambio on public.stock_sku_config;
create policy stock_sku_config_cambio on public.stock_sku_config for update to authenticated
  using ((select public.puede_editar_deposito_layout())) with check ((select public.puede_editar_deposito_layout()));
