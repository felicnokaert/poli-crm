-- 03/12 (Yuliani, Felipe): foto diaria del stock y las vendidas acumuladas de cada publicación en Full de Mercado Libre.
-- La guarda el cron de alertas (una fila por día y publicación). Sirve para el tablero de reposición de Full:
-- «vende menos que lo habitual» y «sin ventas hace 60 días». Solo crea cosas nuevas.
create table if not exists public.ml_full_history (
  day date not null,
  id text not null,
  seller_id text not null default '',
  stock integer,
  sold_total integer,
  primary key (day, id)
);
create index if not exists ml_full_history_id on public.ml_full_history (id, day desc);
alter table public.ml_full_history enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'ml_full_history' and policyname = 'ml_full_history_equipo_lee') then
    create policy ml_full_history_equipo_lee on public.ml_full_history for select to authenticated using ((select public.is_poliplast_crm_user()));
  end if;
end $$;
-- Escribe solo el servidor (clave de servicio).
revoke insert, update, delete on public.ml_full_history from anon, authenticated;
