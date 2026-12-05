-- 5/12 (demoras de pestañas): la app pide «synced_at DESC NULLS LAST» (el índice anterior era NULLS FIRST y no se usaba)
-- y lee los eventos de WhatsApp por dirección y fecha (450-900 ms × ~1.700 por día recorriendo toda la tabla).
create index if not exists contabilium_comprobantes_synced_at_nl on public.contabilium_comprobantes (synced_at desc nulls last);
create index if not exists contabilium_clientes_synced_at_nl on public.contabilium_clientes (synced_at desc nulls last);
create index if not exists whatsapp_events_direction_occurred on public.whatsapp_events (direction, occurred_at desc);
drop index if exists public.contabilium_comprobantes_synced_at;
drop index if exists public.contabilium_clientes_synced_at;
