-- Mesa de agentes (3/12, Felipe): cada agente (Líder, Tesorero + Contador, Administración, Cobranzas, Ventas, Compras,
-- Marketing, RRHH, Asistente) deja propuestas, preguntas y lo que hizo; una persona aprueba o descarta.
-- ESCRITA SIN APLICAR: aplicarla con OK de Felipe. Sin estas tablas la pantalla muestra los agentes y el banco de preguntas,
-- pero no guarda nada.
-- Lee y escribe solo un administrador (is_poliplast_crm_admin). Lo de RRHH (sueldos, préstamos) solo felipe@ y los mails
-- que figuren en agent_profiles.lectores de 'rrhh'. El servidor (service_role) escribe lo que hacen los agentes solos.

create table if not exists public.agent_profiles (
  agente text primary key,
  ficha jsonb not null default '{}'::jsonb,
  activo boolean not null default true,
  lectores text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists public.agent_items (
  id uuid primary key default gen_random_uuid(),
  agente text not null,
  tipo text not null check (tipo in ('propuesta', 'pregunta', 'hecho')),
  clave text unique,
  titulo text not null,
  detalle text not null default '',
  prioridad text not null default 'media' check (prioridad in ('alta', 'media', 'baja')),
  grupo text,
  para_quien text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'descartado', 'respondido', 'resuelto')),
  respuesta text,
  datos jsonb not null default '{}'::jsonb,
  creado timestamptz not null default now(),
  resuelto_por text,
  resuelto_at timestamptz
);

create index if not exists agent_items_agente_estado on public.agent_items (agente, estado, creado desc);

-- ¿Puede ver este agente? RRHH: solo felipe@ o los lectores marcados. Security definer para no caer en recursión de RLS.
create or replace function public.agent_can_see(p_agente text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_poliplast_crm_admin() and (
    p_agente <> 'rrhh'
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'felipe@grupopoliplast.com.ar'
    or exists (
      select 1 from public.agent_profiles p
      where p.agente = 'rrhh' and lower(coalesce(auth.jwt() ->> 'email', '')) = any (p.lectores)
    )
  );
$$;
revoke all on function public.agent_can_see(text) from public, anon;
grant execute on function public.agent_can_see(text) to authenticated;

alter table public.agent_profiles enable row level security;
alter table public.agent_items enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'agent_profiles' and policyname = 'agent_profiles_admin') then
    create policy agent_profiles_admin on public.agent_profiles for all to authenticated
      using ((select public.agent_can_see(agente)))
      with check ((select public.agent_can_see(agente)));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'agent_items' and policyname = 'agent_items_admin') then
    create policy agent_items_admin on public.agent_items for all to authenticated
      using ((select public.agent_can_see(agente)))
      with check ((select public.agent_can_see(agente)));
  end if;
end $$;

-- Quién puede ver RRHH lo cambia solo Felipe (los lectores no se suman entre ellos).
create or replace function public.agent_profiles_guard_lectores()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if new.lectores is distinct from (case when tg_op = 'UPDATE' then old.lectores else '{}'::text[] end)
     and lower(coalesce(auth.jwt() ->> 'email', '')) <> 'felipe@grupopoliplast.com.ar' then
    raise exception 'Solo Felipe cambia quién ve RRHH.';
  end if;
  return new;
end $$;

drop trigger if exists agent_profiles_guard_lectores on public.agent_profiles;
create trigger agent_profiles_guard_lectores before insert or update on public.agent_profiles
  for each row execute function public.agent_profiles_guard_lectores();

grant select, insert, update, delete on public.agent_profiles, public.agent_items to authenticated;
revoke all on public.agent_profiles, public.agent_items from anon;
