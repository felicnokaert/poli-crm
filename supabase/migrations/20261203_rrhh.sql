-- 03/12 (Felipe): RRHH en la app (Administración → RRHH): legajos, organigrama, vacaciones, indumentaria y la estructura
-- para horas extras y recibos de sueldo. ESCRITA SIN APLICAR: aplicarla con OK de Felipe.
-- Datos MUY sensibles: los ve y los escribe solo felipe@ y quienes Felipe marque como lectores del agente RRHH
-- (Mesa de agentes → agent_profiles 'rrhh'.lectores; hoy Karen y Diego). La misma regla que el Fichero (PR #500):
-- puede_ver_rrhh() se define igual que allá, así da lo mismo cuál se aplique primero.
-- Sin políticas de borrado: una persona que se va queda como «baja»; un pedido de vacaciones se cancela.
-- Se puede correr dos veces (if not exists, políticas dentro de do-blocks).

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

-- Legajos: una ficha por persona. id de texto (la semilla usa nombres cortos; las nuevas, un uuid).
create table if not exists public.rrhh_legajos (
  id text primary key default gen_random_uuid()::text,
  nombre text not null,                       -- cómo se lo llama («Diego», «Juan Manuel D.»)
  nombre_completo text,                       -- apellido y nombre como en el recibo
  cuil text,
  sector text,                                -- área del organigrama (Ventas, Depósito Villa Domínico…)
  puesto text,                                -- rol principal
  puestos_extra jsonb not null default '[]'::jsonb,   -- otros roles: [{titulo, area}]
  deposito text,                              -- Villa Domínico / Mar del Plata
  unidades text[] not null default '{}',      -- unidades de negocio (Poliplast, Resinplast, Imperpur…)
  ingreso_real date,
  ingreso_recibo date,
  convenio text,                              -- «CCT 797/22» (plástico) u otro; decide el mínimo de 17 días
  reporta_a text references public.rrhh_legajos(id) on delete set null,
  email text,                                 -- mail de la app, si tiene
  estado text not null default 'activo' check (estado in ('activo', 'revisar', 'baja')),
  baja_fecha date,
  baja_motivo text,
  talles jsonb not null default '{}'::jsonb,  -- {remera, pantalon, calzado, campera, guantes}
  notas text,
  orden int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
create index if not exists rrhh_legajos_reporta on public.rrhh_legajos (reporta_a);

-- Vacaciones: pedidos y lo ya tomado (lo importado de la planilla puede no tener fechas).
create table if not exists public.rrhh_vacaciones (
  id uuid primary key default gen_random_uuid(),
  legajo_id text not null references public.rrhh_legajos(id) on delete cascade,
  periodo int not null,                       -- año de las vacaciones (se gozan del 1/10 al 30/4 siguiente)
  desde date,
  hasta date,
  dias numeric not null default 0,
  estado text not null default 'pedida' check (estado in ('pedida', 'aprobada', 'rechazada', 'cancelada')),
  origen text not null default 'app' check (origen in ('app', 'planilla')),
  nota text,
  pedido_por text,
  resuelto_por text,
  resuelto_at timestamptz,
  created_at timestamptz not null default now(),
  check (hasta is null or desde is null or hasta >= desde)
);
create index if not exists rrhh_vacaciones_legajo on public.rrhh_vacaciones (legajo_id, periodo);
create index if not exists rrhh_vacaciones_fechas on public.rrhh_vacaciones (desde, hasta);

-- Ajustes por persona y período: días a mano (si el contador lo define distinto), arrastre y lo que decía la planilla.
create table if not exists public.rrhh_vac_saldos (
  legajo_id text not null references public.rrhh_legajos(id) on delete cascade,
  periodo int not null,
  corresponden numeric,                       -- null = el cálculo de la app
  arrastre numeric not null default 0,        -- días de períodos anteriores que se suman (+) o se adelantaron (-)
  planilla jsonb not null default '{}'::jsonb,
  nota text,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (legajo_id, periodo)
);

-- Indumentaria: qué se entregó, talle, cuándo y quién lo recibió (firma opcional en el celular).
create table if not exists public.rrhh_indumentaria (
  id uuid primary key default gen_random_uuid(),
  legajo_id text not null references public.rrhh_legajos(id) on delete cascade,
  prenda text not null,
  talle text,
  cantidad int not null default 1,
  entregada date,
  proxima date,
  recibio text,                               -- aclaración de quien recibió
  firma text,                                 -- PNG chico (data URL) de la firma con el dedo
  estado text not null default 'entregada' check (estado in ('pendiente', 'entregada', 'anulada')),
  nota text,
  created_at timestamptz not null default now(),
  created_by text
);
create index if not exists rrhh_indumentaria_legajo on public.rrhh_indumentaria (legajo_id, entregada desc);

-- Horas extras (estructura; la carga la hace después el agente de RRHH desde los recibos o una persona).
create table if not exists public.rrhh_horas_extras (
  id uuid primary key default gen_random_uuid(),
  legajo_id text not null references public.rrhh_legajos(id) on delete cascade,
  fecha date not null,
  horas numeric not null check (horas > 0),
  recargo int not null default 50 check (recargo in (50, 100)),
  motivo text,
  origen text not null default 'app' check (origen in ('app', 'recibo', 'fichero')),
  aprobado_por text,
  created_at timestamptz not null default now()
);
create index if not exists rrhh_horas_extras_legajo on public.rrhh_horas_extras (legajo_id, fecha desc);

-- Recibos de sueldo (estructura; el PDF iría en un bucket privado que todavía NO se crea).
create table if not exists public.rrhh_recibos (
  id uuid primary key default gen_random_uuid(),
  legajo_id text not null references public.rrhh_legajos(id) on delete cascade,
  periodo text not null check (periodo ~ '^\d{4}-\d{2}$'),
  tipo text not null default 'mensual' check (tipo in ('mensual', 'sac', 'vacaciones', 'final')),
  bruto numeric,
  neto numeric,
  conceptos jsonb not null default '[]'::jsonb,   -- [{codigo, detalle, cantidad, importe}]
  archivo_path text,
  leido_por text,                              -- 'agente' o el mail de quien lo cargó
  created_at timestamptz not null default now(),
  unique (legajo_id, periodo, tipo)
);

alter table public.rrhh_legajos enable row level security;
alter table public.rrhh_vacaciones enable row level security;
alter table public.rrhh_vac_saldos enable row level security;
alter table public.rrhh_indumentaria enable row level security;
alter table public.rrhh_horas_extras enable row level security;
alter table public.rrhh_recibos enable row level security;

do $$
declare t text;
begin
  foreach t in array array['rrhh_legajos', 'rrhh_vacaciones', 'rrhh_vac_saldos', 'rrhh_indumentaria', 'rrhh_horas_extras', 'rrhh_recibos'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_rrhh_lee') then
      execute format('create policy %I on public.%I for select to authenticated using ((select public.puede_ver_rrhh()))', t || '_rrhh_lee', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_rrhh_alta') then
      execute format('create policy %I on public.%I for insert to authenticated with check ((select public.puede_ver_rrhh()))', t || '_rrhh_alta', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_rrhh_cambia') then
      execute format('create policy %I on public.%I for update to authenticated using ((select public.puede_ver_rrhh())) with check ((select public.puede_ver_rrhh()))', t || '_rrhh_cambia', t);
    end if;
  end loop;
end $$;

revoke all on public.rrhh_legajos, public.rrhh_vacaciones, public.rrhh_vac_saldos, public.rrhh_indumentaria, public.rrhh_horas_extras, public.rrhh_recibos from anon;
revoke delete, truncate on public.rrhh_legajos, public.rrhh_vacaciones, public.rrhh_vac_saldos, public.rrhh_indumentaria, public.rrhh_horas_extras, public.rrhh_recibos from authenticated;
