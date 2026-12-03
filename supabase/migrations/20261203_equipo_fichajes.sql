-- 03/12 (Felipe): FICHERO en la app (Equipo → Fichero). Copia de SOLO LECTURA de la hoja «Fichajes» del archivo
-- «Fichero Berazategui» (Google Sheets). La hoja «Usuarios» (PIN y descriptor de rostro) NUNCA se lee ni se copia.
-- Lo ven solo Felipe y quienes él marque como lectores del agente RRHH (agent_profiles 'rrhh'.lectores).
-- Solo crea cosas nuevas (no borra ni cambia datos existentes).

create table if not exists public.equipo_fichajes (
  id text primary key,                 -- fecha|hora|usuario|tipo (la misma fila de la hoja no se duplica)
  fecha date not null,
  hora text not null,
  at timestamptz not null,             -- fecha + hora en horario argentino
  usuario_id text not null,            -- «U004» (id interno del fichero; no es un dato biométrico)
  nombre text not null default '',
  tipo text not null,                  -- Entrada / Salida / Salida almuerzo / Vuelta almuerzo
  deposito text not null default '',   -- depósito más cercano según el GPS
  distancia_m numeric,                 -- distancia a ese depósito (null = sin ubicación)
  precision_m numeric,
  synced_at timestamptz not null default now()
);
create index if not exists equipo_fichajes_fecha on public.equipo_fichajes (fecha desc, at);
alter table public.equipo_fichajes enable row level security;

-- ¿Quien consulta puede ver RRHH? Felipe o un lector del agente RRHH (lo marca Felipe en la Mesa de agentes).
create or replace function public.puede_ver_rrhh()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_poliplast_crm_user() and (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'felipe@grupopoliplast.com.ar'
    or exists (
      select 1 from public.agent_profiles p
      where p.agente = 'rrhh' and lower(coalesce(auth.jwt() ->> 'email', '')) = any (select lower(x) from unnest(coalesce(p.lectores, '{}')) x)
    )
  );
$$;
revoke all on function public.puede_ver_rrhh() from public, anon;
grant execute on function public.puede_ver_rrhh() to authenticated;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'equipo_fichajes' and policyname = 'equipo_fichajes_rrhh_lee') then
    create policy equipo_fichajes_rrhh_lee on public.equipo_fichajes for select to authenticated using ((select public.puede_ver_rrhh()));
  end if;
end $$;
-- Escribe solo el servidor (clave de servicio): sin políticas de alta/cambio para el navegador.
revoke insert, update, delete on public.equipo_fichajes from anon, authenticated;

-- Reloj: cada 5 minutos de 6 a 21 h argentinas (9 a 0 UTC), lunes a sábado. Solo lee la hoja y escribe acá.
-- Usa el mismo token de pg_cron que los demás relojes (crm_cron_tokens 'tiempo-real'; el servidor permite 'fichero').
select cron.schedule('fichero', '*/5 9-23 * * 1-6', $cron$ select public.crm_call_cron('fichero', 30000) $cron$);
