-- 11/12 (Felipe): «si un remito se hace mal, se marca como ANULADO». Un remito de MAS TIN anulado queda en la lista con
-- su número USADO (el talonario no lo vuelve a ofrecer), su pedido / factura vuelve a quedar sin remito y Abigail lo ve
-- como ANULADO en su link (sin poder cambiarle el estado). El PDF guardado pasa a ser el sellado «ANULADO» y el original
-- queda en pdf_original_path. No se borra nada.
--
-- Sin esta migración la app igual anula: deja el estado como estaba y marca el texto «sistemas» con
-- «ANULADO · motivo · quién · fecha» (src/mastin-anular.mjs). Escrita SIN APLICAR (11/12): se aplica con OK de Felipe.

alter table public.mastin_remitos drop constraint if exists mastin_remitos_estado_check;
alter table public.mastin_remitos
  add constraint mastin_remitos_estado_check check (estado in ('pendiente', 'preparacion', 'sale', 'salio', 'anulado'));

alter table public.mastin_remitos add column if not exists anulado_at timestamptz;
alter table public.mastin_remitos add column if not exists anulado_por text;
alter table public.mastin_remitos add column if not exists anulado_motivo text;
alter table public.mastin_remitos add column if not exists pdf_original_path text;

-- Un número anulado no se vuelve a usar: se busca por número al armar el remito siguiente.
create index if not exists mastin_remitos_numero_idx on public.mastin_remitos (numero) where numero <> '';

comment on column public.mastin_remitos.anulado_motivo is 'Por qué se anuló el remito (obligatorio al anular desde la app).';
comment on column public.mastin_remitos.pdf_original_path is 'PDF tal como se guardó antes de sellarlo ANULADO (pdf_path pasa a ser el sellado).';
