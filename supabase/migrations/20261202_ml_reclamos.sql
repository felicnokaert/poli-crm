-- 02/12 (Felipe vía orquestador; SIN APLICAR hasta que el orquestador lo apruebe con Felipe): «Pedidos con problemas».
-- Una fila por reclamo de Mercado Libre (de las 6 cuentas), vinculada con el pedido, el envío y el escaneo de la etiqueta
-- (quién lo preparó). La llena el servidor (lib/ml-reclamos.mjs: botón «Actualizar reclamos» y cron 2 veces por día) con la
-- clave de servicio: escribe SOLO las columnas de Mercado Libre y del escaneo. Las columnas internas (motivo_real, nota,
-- estado, revisado_*) las carga Diego o un administrador desde Etiquetas → Reclamos; la sincronización no las toca.
-- Sin datos personales del comprador (ni nombre, ni dirección, ni teléfono): solo el resumen del reclamo que escribe ML,
-- recortado antes de «Datos de entrega».
create table if not exists public.ml_reclamos (
  claim_id text primary key,
  cuenta text,
  tipo text,                -- mediations / returns
  etapa text,               -- claim / dispute
  estado_ml text,           -- opened / closed
  recurso text,             -- order / shipment
  order_id text,
  shipment_id text,
  motivo_id text,           -- PDD9941…
  motivo_codigo text,       -- different_color_or_size…
  motivo_cliente text,      -- en castellano
  categoria text,           -- preparacion / producto / envio / arrepentido / otro
  resumen text,
  lineas jsonb not null default '[]'::jsonb,   -- [{qty, sku, titulo, variacion, item_id}]
  cantidad_reclamada integer,
  fecha timestamptz,
  actualizado_ml timestamptz,
  preparo text,             -- etq_escaneos.por (base de conteo)
  preparado_at timestamptz,
  deposito text,
  motivo_real text check (motivo_real is null or motivo_real in ('producto_equivocado', 'variante_equivocada', 'cantidad', 'faltante', 'embalaje', 'error_cliente', 'transporte', 'falla_producto', 'otro')),
  nota text check (nota is null or length(nota) <= 1000),
  estado text not null default 'nuevo' check (estado in ('nuevo', 'investigando', 'cerrado')),
  revisado_por text,
  revisado_at timestamptz,
  synced_at timestamptz
);
create index if not exists ml_reclamos_fecha_idx on public.ml_reclamos (fecha desc);
alter table public.ml_reclamos enable row level security;

-- Quién la ve y completa lo interno: administradores y el perfil «Jefe de depósito» (la misma regla del plano del depósito).
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ml_reclamos' and policyname = 'ml_reclamos_select') then
    create policy ml_reclamos_select on public.ml_reclamos for select to authenticated using ((select public.puede_editar_deposito_layout()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ml_reclamos' and policyname = 'ml_reclamos_update') then
    create policy ml_reclamos_update on public.ml_reclamos for update to authenticated using ((select public.puede_editar_deposito_layout())) with check ((select public.puede_editar_deposito_layout()));
  end if;
end $$;
revoke all on public.ml_reclamos from anon, authenticated;
grant select on public.ml_reclamos to authenticated;
-- Desde la app solo se pueden cambiar las columnas internas (lo de Mercado Libre lo escribe solo el servidor).
grant update (motivo_real, nota, estado, revisado_por, revisado_at) on public.ml_reclamos to authenticated;
