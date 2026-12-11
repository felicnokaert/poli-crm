-- 11/12 (velocidad, Felipe: «quiero que toda la app sea veloz»). ESCRITA SIN APLICAR: la aplica el orquestador con OK.
-- Índices para las lecturas del navegador que más tardaban según pg_stat_statements (rol authenticated) y EXPLAIN ANALYZE
-- con los datos reales del 11/12. Solo agregan índices: no cambian datos, permisos ni resultados.
-- Tablas chicas (64 mil renglones, 16 mil comprobantes): cada índice se crea en menos de un segundo.

-- 1) Renglones por comprobante SIN empresa (Entregas → parciales, cotizador «historial del cliente», «se suele llevar
--    junto»): `.in("comprobante_id", ids)`. El índice (company, comprobante_id) no sirve sin la empresa y Postgres
--    recorre todo el índice: medido 376 ms para 200 comprobantes; en la app 1.021 ms de promedio (15 llamadas).
create index if not exists contabilium_items_comprobante_id
  on public.contabilium_items (comprobante_id);

-- 2) Renglones por fecha leídos de a páginas con el orden único (fecha, company, comprobante_id, linea):
--    Compras → Qué comprar (25 meses, ~45 páginas) y Gerencia. Hoy cada página ordena desde el principio:
--    302 ms de promedio por página (172 llamadas) y 795 ms la página 21. Con el índice en ese orden no hay que ordenar.
create index if not exists contabilium_items_fecha_orden
  on public.contabilium_items (fecha, company, comprobante_id, linea);

-- 3) Comprobantes por número (MAS TIN, ventas 0003, vincular una venta): `.in("numero", …)` recorre toda la tabla:
--    medido 867 ms para 50 números; en la app 3.664 ms de promedio.
create index if not exists contabilium_comprobantes_numero
  on public.contabilium_comprobantes (numero);

-- 4) Comprobantes de un cliente (ficha, cotizador, deudores): `.eq/.in("cliente_id", …)` hoy filtra toda la tabla.
create index if not exists contabilium_comprobantes_cliente
  on public.contabilium_comprobantes (company, cliente_id);

analyze public.contabilium_items;
analyze public.contabilium_comprobantes;
