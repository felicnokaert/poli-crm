-- 02/12 (Felipe y Diego; SIN APLICAR hasta que lo apruebe): «Tambores» y «Máquinas y repuestos» separados (antes un solo
-- tilde tambor_maquina), stock mínimo por SKU (aviso a Gerencia + admins + Diego) y la demora de entrega para Compras.
-- No borra nada: tambor_maquina queda (la app lo sigue escribiendo = tambor o máquina) y se completa lo nuevo desde ahí.
alter table public.stock_sku_config add column if not exists es_tambor boolean;
alter table public.stock_sku_config add column if not exists es_maquina boolean;
alter table public.stock_sku_config add column if not exists stock_minimo numeric check (stock_minimo is null or stock_minimo >= 0);
alter table public.stock_sku_config add column if not exists demora_dias integer check (demora_dias is null or (demora_dias >= 0 and demora_dias <= 365));
-- Lo ya tildado como «Tamb./Máq.»: si la unidad es Tambor → Tambores; si no → Máquinas y repuestos.
update public.stock_sku_config set es_tambor = true where tambor_maquina is true and es_tambor is null and um = 'Tambor';
update public.stock_sku_config set es_maquina = true where tambor_maquina is true and es_maquina is null and coalesce(um, '') <> 'Tambor';
