-- 04/12: preguntas de Mercado Libre SIN responder (Canales online → Mercado Libre → Preguntas y aviso en la campanita).
-- SIN APLICAR: la aplica el orquestador con OK de Felipe. Sin esta tabla la pantalla trae las preguntas en vivo de
-- Mercado Libre y avisa «falta activar» (no hay campanita ni registro en la tabla; el registro de quién respondió
-- queda igual en crm_system_status «ml-answers-log»).
-- ml_questions sigue guardando SOLO las respondidas (conocimiento del asistente): las pendientes van aparte.
-- Sin quién preguntó (como ml_questions). Escribe solo el servidor (clave de servicio); lee el equipo.
-- Se puede correr varias veces.

create table if not exists public.ml_questions_pending (
  id text primary key,
  seller_id text not null,
  item_id text not null default '',
  question text not null,
  asked_at timestamptz,
  status text not null default 'pendiente' check (status in ('pendiente', 'respondida', 'cerrada')),
  answer text,
  answered_at timestamptz,
  answered_by_email text,
  answered_via text check (answered_via is null or answered_via in ('app', 'ml')),
  synced_at timestamptz not null default now()
);

create index if not exists ml_questions_pending_status on public.ml_questions_pending (status, asked_at);
create index if not exists ml_questions_pending_seller on public.ml_questions_pending (seller_id, status);

alter table public.ml_questions_pending enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ml_questions_pending' and policyname = 'ml_questions_pending_read') then
    create policy ml_questions_pending_read on public.ml_questions_pending for select to authenticated using ((select public.is_poliplast_crm_user()));
  end if;
end $$;

-- La campanita y la pantalla se actualizan solas (Supabase Realtime; solo llegan las filas que la persona puede leer).
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ml_questions_pending') then
    alter publication supabase_realtime add table public.ml_questions_pending;
  end if;
end $$;
