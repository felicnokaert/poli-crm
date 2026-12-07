-- 6/12 (Felipe, Stock v2): «Ocultar» productos que no usamos y SUBFAMILIA propia por SKU.
-- ESCRITA SIN APLICAR: la aplica Felipe. Sin ella la app anda igual:
--  - ocultar se guarda como eliminado con motivo «Oculto» (solo administradores) y no sale de Stock;
--  - la subfamilia avisa «falta el cambio de la base» y no se guarda.
-- Solo suma columnas (nada se borra). Las políticas de stock_sku_config no cambian: escriben Diego (layout del depósito),
-- Gerencia y administradores; leen todos los usuarios de la app.

alter table public.stock_sku_config add column if not exists oculto boolean not null default false;
alter table public.stock_sku_config add column if not exists subfamilia text;

comment on column public.stock_sku_config.oculto is 'Producto que no usamos: no aparece en las listas de Stock (se ve en el filtro Ocultos). No es lo mismo que productos_eliminados.';
comment on column public.stock_sku_config.subfamilia is 'Subfamilia elegida en Stock (pisa la del catálogo). Vacío = la del catálogo.';

-- Los que se ocultaron antes de esta migración (guardados como eliminados con motivo «Oculto») pasan a la columna.
insert into public.stock_sku_config (sku, oculto, updated_by)
select upper(regexp_replace(trim(e.sku), '\s+', '', 'g')), true, coalesce(e.eliminado_por, 'migración stock v2')
from public.productos_eliminados e
where e.activo and e.motivo = 'Oculto'
on conflict (sku) do update set oculto = true;

update public.productos_eliminados set activo = false where activo and motivo = 'Oculto';
