-- Comisiones (3/12, Felipe: «hasta que la factura no esté abonada no se paga la comisión»).
-- ESCRITA SIN APLICAR: aplicarla con OK de Felipe. Sin estas tablas, Gerencia → Comisiones calcula la liquidación del mes
-- en pantalla (simulación, con esquemas que no se guardan) pero no guarda esquemas, cierres ni pagos.
--
-- Quién ve qué (RLS estricta):
--   * Gerencia de comisiones (leer y escribir todo): felipe@, juan@, david@ y quien tenga el perfil «gerencia».
--   * RRHH (leer todo y marcar «pagada»): los lectores de RRHH de la Mesa de agentes (agent_profiles.lectores de 'rrhh'),
--     si esa tabla existe.
--   * Cada persona, SOLO si su esquema tiene ver_propio = true (apagado por defecto): su esquema y sus liquidaciones
--     aprobadas o pagadas, con su detalle. Nunca las de otro.
--   * Nadie más (tampoco los demás administradores ni comerciales).
-- Se puede correr dos veces.

create table if not exists public.comision_esquemas (
  persona text primary key,            -- mail de la cuenta, o «cb:<IDVendedor>» si no tiene cuenta (como Gerencia v3)
  nombre text not null default '',
  tipo text not null default 'ventas' check (tipo in ('ventas', 'fijo', 'productividad')),
  vendedores text[] not null default '{}',   -- IDVendedor de Contabilium que cuentan para esta persona
  pct numeric not null default 0 check (pct >= 0 and pct <= 100),
  reglas jsonb not null default '[]'::jsonb, -- [{ campo: 'empresa'|'rubro'|'canal', valor, pct }]: la primera que coincide manda
  excluir_canales text[] not null default '{}', -- 'ml', 'shopify'
  excluir_servicios boolean not null default false, -- mano de obra y servicios no comisionan
  excluir_clientes text[] not null default '{}',    -- parte del nombre del cliente (empresas del grupo, MAS TIN…)
  piso_usd numeric not null default 0 check (piso_usd >= 0),
  monto_fijo_usd numeric not null default 0 check (monto_fijo_usd >= 0),
  desde text not null default '2026-11' check (desde ~ '^\d{4}-(0[1-9]|1[0-2])$'), -- primer mes que cuenta (el arrastre no mira antes)
  activo boolean not null default true,
  ver_propio boolean not null default false,
  nota text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists public.comision_liquidaciones (
  id uuid primary key default gen_random_uuid(),
  periodo text not null check (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  persona text not null,
  nombre text not null default '',
  estado text not null default 'aprobada' check (estado in ('aprobada', 'pagada', 'anulada')),
  monto_usd numeric not null default 0,       -- lo que se paga este mes (comisión de lo cobrado + fijo + productividad)
  pendiente_usd numeric not null default 0,   -- comisión que queda esperando cobro (arrastre al mes siguiente)
  productividad_usd numeric not null default 0,
  resumen jsonb not null default '{}'::jsonb, -- totales, esquema usado y avisos, congelados al aprobar
  aprobada_por text,
  aprobada_at timestamptz not null default now(),
  pagada_por text,
  pagada_at timestamptz,
  nota text not null default ''
);
-- Una liquidación vigente por persona y mes (las anuladas no cuentan).
create unique index if not exists comision_liquidaciones_vigente on public.comision_liquidaciones (periodo, persona) where estado <> 'anulada';
create index if not exists comision_liquidaciones_persona on public.comision_liquidaciones (persona, periodo desc);

-- Detalle congelado: cada comprobante de la liquidación (los que se pagan y los que quedan pendientes).
create table if not exists public.comision_lineas (
  id bigint generated always as identity primary key,
  liquidacion_id uuid not null references public.comision_liquidaciones (id) on delete cascade,
  persona text not null,
  periodo text not null,
  company text not null,
  comprobante_id text not null,
  tipo text not null default '',
  numero text not null default '',
  fecha date,
  cliente text not null default '',
  base_usd numeric not null default 0,
  comision_usd numeric not null default 0,
  estado text not null check (estado in ('paga', 'pendiente')),
  origen text not null default 'mes' check (origen in ('mes', 'arrastre')),
  saldo numeric,
  saldo_leido_at timestamptz
);
create index if not exists comision_lineas_liq on public.comision_lineas (liquidacion_id);
create index if not exists comision_lineas_comp on public.comision_lineas (persona, company, comprobante_id);

-- ── Permisos ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- 'gerencia' (lee y escribe), 'rrhh' (lee y marca pagado) o null. Security definer: lee perfiles sin recursión de RLS.
create or replace function public.comisiones_acceso()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
  es_rrhh boolean := false;
begin
  if mail = '' or mail = 'expedicion@grupopoliplast.com.ar' then return null; end if;
  if mail in ('felipe@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar', 'david@grupopoliplast.com.ar') then return 'gerencia'; end if;
  if exists (select 1 from public.app_user_roles r where lower(r.email) = mail and r.role = 'gerencia') then return 'gerencia'; end if;
  if to_regclass('public.agent_profiles') is not null then
    execute 'select exists (select 1 from public.agent_profiles p where p.agente = ''rrhh'' and $1 = any (p.lectores))' into es_rrhh using mail;
    if es_rrhh then return 'rrhh'; end if;
  end if;
  return null;
end;
$$;
revoke all on function public.comisiones_acceso() from public, anon;
grant execute on function public.comisiones_acceso() to authenticated;

-- ¿Esta persona puede ver lo suyo? (su esquema con ver_propio prendido)
create or replace function public.comisiones_ver_propio(p_persona text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.comision_esquemas e
    where e.persona = p_persona and e.ver_propio
      and p_persona = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.comisiones_ver_propio(text) from public, anon;
grant execute on function public.comisiones_ver_propio(text) to authenticated;

alter table public.comision_esquemas enable row level security;
alter table public.comision_liquidaciones enable row level security;
alter table public.comision_lineas enable row level security;

do $$ begin
  -- Esquemas: gerencia todo; RRHH lee; cada uno el suyo si ver_propio.
  if not exists (select 1 from pg_policies where tablename = 'comision_esquemas' and policyname = 'comision_esquemas_leer') then
    create policy comision_esquemas_leer on public.comision_esquemas for select to authenticated
      using ((select public.comisiones_acceso()) is not null or (ver_propio and persona = lower(coalesce((select auth.jwt()) ->> 'email', ''))));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'comision_esquemas' and policyname = 'comision_esquemas_gerencia') then
    create policy comision_esquemas_gerencia on public.comision_esquemas for all to authenticated
      using ((select public.comisiones_acceso()) = 'gerencia')
      with check ((select public.comisiones_acceso()) = 'gerencia');
  end if;

  -- Liquidaciones: gerencia todo; RRHH lee y actualiza (el disparador solo le deja marcar pagada); cada uno las suyas.
  if not exists (select 1 from pg_policies where tablename = 'comision_liquidaciones' and policyname = 'comision_liq_leer') then
    create policy comision_liq_leer on public.comision_liquidaciones for select to authenticated
      using ((select public.comisiones_acceso()) is not null or (estado in ('aprobada', 'pagada') and public.comisiones_ver_propio(persona)));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'comision_liquidaciones' and policyname = 'comision_liq_crear') then
    create policy comision_liq_crear on public.comision_liquidaciones for insert to authenticated
      with check ((select public.comisiones_acceso()) = 'gerencia');
  end if;
  if not exists (select 1 from pg_policies where tablename = 'comision_liquidaciones' and policyname = 'comision_liq_cambiar') then
    create policy comision_liq_cambiar on public.comision_liquidaciones for update to authenticated
      using ((select public.comisiones_acceso()) in ('gerencia', 'rrhh'))
      with check ((select public.comisiones_acceso()) in ('gerencia', 'rrhh'));
  end if;
  -- Sin política de borrar: lo aprobado no se borra, se anula.

  -- Líneas: gerencia las crea; nadie las cambia ni las borra (se van solo si se borra la liquidación, que no se puede).
  if not exists (select 1 from pg_policies where tablename = 'comision_lineas' and policyname = 'comision_lineas_leer') then
    create policy comision_lineas_leer on public.comision_lineas for select to authenticated
      using ((select public.comisiones_acceso()) is not null or public.comisiones_ver_propio(persona));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'comision_lineas' and policyname = 'comision_lineas_crear') then
    create policy comision_lineas_crear on public.comision_lineas for insert to authenticated
      with check ((select public.comisiones_acceso()) = 'gerencia');
  end if;
end $$;

-- Lo aprobado queda congelado: solo se puede pasar a «pagada» (gerencia o RRHH) o «anulada» (gerencia), y cambiar la nota.
create or replace function public.comision_liq_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  quien text := public.comisiones_acceso();
begin
  if auth.role() = 'service_role' then return new; end if;
  if new.periodo is distinct from old.periodo or new.persona is distinct from old.persona
     or new.monto_usd is distinct from old.monto_usd or new.pendiente_usd is distinct from old.pendiente_usd
     or new.productividad_usd is distinct from old.productividad_usd or new.resumen is distinct from old.resumen
     or new.aprobada_por is distinct from old.aprobada_por or new.aprobada_at is distinct from old.aprobada_at then
    raise exception 'La liquidación aprobada está congelada: anulala y aprobá una nueva.';
  end if;
  if old.estado = 'anulada' then raise exception 'La liquidación está anulada.'; end if;
  if new.estado = 'anulada' and quien <> 'gerencia' then raise exception 'Solo gerencia anula una liquidación.'; end if;
  if new.estado = 'aprobada' and old.estado = 'pagada' and quien <> 'gerencia' then raise exception 'Solo gerencia deshace un pago.'; end if;
  if new.estado = 'pagada' and old.estado <> 'pagada' then
    new.pagada_por := lower(coalesce(auth.jwt() ->> 'email', ''));
    new.pagada_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists comision_liq_guard on public.comision_liquidaciones;
create trigger comision_liq_guard before update on public.comision_liquidaciones
  for each row execute function public.comision_liq_guard();

-- Al aprobar: quién y cuándo los pone la base (no el navegador).
create or replace function public.comision_liq_sello()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' then
    new.aprobada_por := lower(coalesce(auth.jwt() ->> 'email', ''));
    new.aprobada_at := now();
    new.estado := 'aprobada';
    new.pagada_por := null;
    new.pagada_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists comision_liq_sello on public.comision_liquidaciones;
create trigger comision_liq_sello before insert on public.comision_liquidaciones
  for each row execute function public.comision_liq_sello();
