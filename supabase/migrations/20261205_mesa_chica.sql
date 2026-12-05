-- Mesa chica (5/12, Felipe: «agentes siempre activos, discutiendo y conociendo la empresa cada día más; 10 agentes
-- adentro de cada uno; que ayuden a Poli»). lib/mesa-chica.mjs + src/mesa-chica.mjs.
-- ESCRITA SIN APLICAR: aplicarla con OK de Felipe (DDL con apply_migration). Requiere 20261203_mesa_agentes.sql aplicada
-- (agent_items, agent_profiles, agent_can_see) y 20261203_tiempo_real.sql (crm_call_cron, token 'tiempo-real').
-- Sin esta migración la pantalla avisa y nada se rompe: Poli sigue igual y las corridas devuelven el aviso.
--
-- Lectura: solo administradores (agent_can_see; lo de RRHH solo felipe@ y los lectores de RRHH). Escritura: solo el
-- servidor (service_role). Borrar un hecho de la memoria = marcarlo obsoleto (lo hace el servidor, op 'forget').
-- Los agentes NUNCA escriben en datos de negocio: solo en estas tablas y en agent_items.

-- 1) Poli deja preguntas para la mesa: nuevo tipo 'pregunta-poli' en agent_items.
alter table public.agent_items drop constraint if exists agent_items_tipo_check;
alter table public.agent_items add constraint agent_items_tipo_check
  check (tipo in ('propuesta', 'pregunta', 'hecho', 'pregunta-poli'));

-- 2) Memoria por agente: cada hecho con su fuente (sin inventar), confianza, vencimiento y marca de obsoleto.
create table if not exists public.agent_memory (
  id uuid primary key default gen_random_uuid(),
  agente text not null,
  clave text not null unique,
  hecho text not null,
  fuente text not null,
  confianza text not null default 'media' check (confianza in ('alta', 'media', 'baja')),
  origen text not null default 'mesa' check (origen in ('mesa', 'personas', 'reunion')),
  creado timestamptz not null default now(),
  vence date,
  obsoleto boolean not null default false,
  obsoleto_por text,
  obsoleto_at timestamptz
);
create index if not exists agent_memory_agente on public.agent_memory (agente, obsoleto, creado desc);

-- 3) Actas de la reunión de la noche (una por día).
create table if not exists public.agent_minutes (
  dia date primary key,
  acta jsonb not null default '{}'::jsonb,
  usd numeric not null default 0,
  error text,
  creado timestamptz not null default now()
);

alter table public.agent_memory enable row level security;
alter table public.agent_minutes enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'agent_memory' and policyname = 'agent_memory_read') then
    create policy agent_memory_read on public.agent_memory for select to authenticated
      using ((select public.agent_can_see(agente)));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'agent_minutes' and policyname = 'agent_minutes_read') then
    -- El acta nunca lleva RRHH (la reunión lo deja afuera): la ven los administradores.
    create policy agent_minutes_read on public.agent_minutes for select to authenticated
      using ((select public.is_poliplast_crm_admin()));
  end if;
end $$;

revoke all on public.agent_memory, public.agent_minutes from anon;
revoke insert, update, delete on public.agent_memory, public.agent_minutes from authenticated;
grant select on public.agent_memory, public.agent_minutes to authenticated;

-- 4) Relojes (pg_cron → crm_call_cron, mismo token 'tiempo-real'; los nombres están en la lista cerrada de
--    lib/pg-cron-auth.mjs). Cada área cada 2 horas de lunes a sábado de 8 a 20 (Argentina = 11 a 23 UTC), escalonadas
--    5 minutos para no correr juntas; la reunión a las 20:50 (23:50 UTC), después de la última ronda.
--    Con la mesa apagada (interruptor en la pantalla) el servidor contesta «apagada» sin gastar nada.
select cron.schedule('mesa-chica-lider',          '2 11-23/2 * * 1-6',  $cron$ select public.crm_call_cron('mesa-chica-lider', 60000) $cron$);
select cron.schedule('mesa-chica-ventas',         '7 11-23/2 * * 1-6',  $cron$ select public.crm_call_cron('mesa-chica-ventas', 60000) $cron$);
select cron.schedule('mesa-chica-cobranzas',      '12 11-23/2 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-cobranzas', 60000) $cron$);
select cron.schedule('mesa-chica-compras',        '17 11-23/2 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-compras', 60000) $cron$);
select cron.schedule('mesa-chica-administracion', '22 11-23/2 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-administracion', 60000) $cron$);
select cron.schedule('mesa-chica-marketing',      '27 11-23/2 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-marketing', 60000) $cron$);
select cron.schedule('mesa-chica-tesorero',       '32 11-23/2 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-tesorero', 60000) $cron$);
select cron.schedule('mesa-chica-rrhh',           '37 11-23/2 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-rrhh', 60000) $cron$);
select cron.schedule('mesa-chica-reunion',        '50 23 * * 1-6',      $cron$ select public.crm_call_cron('mesa-chica-reunion', 60000) $cron$);
