-- 5/12 (Felipe: «demoras de las pestañas»): «¿cuándo se copió por última vez?» (Conexiones, Facturación, Inicio) recorría
-- toda la tabla: 2,1 s en comprobantes y 1,1 s en clientes, ~86 veces por día cada una. Con el índice es instantáneo.
create index if not exists contabilium_comprobantes_synced_at on public.contabilium_comprobantes (synced_at desc);
create index if not exists contabilium_clientes_synced_at on public.contabilium_clientes (synced_at desc);
