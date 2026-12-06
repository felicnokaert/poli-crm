-- 06/12 (Felipe): «Las cajas las puede ver quien esté habilitado, simple, y seleccionamos qué cajas y cuál tiene
-- predeterminada: ej. Ezequiel → Mar del Plata, Diego → Villa Domínico. Administración tiene sus cajas y puede ver las
-- cajas chicas, así como también las de gerencia; Gerencia puede ver los movimientos de todas.»
-- ESCRITA, SIN APLICAR. Se puede correr dos veces. No borra datos ni le saca acceso a nadie: las políticas nuevas se
-- SUMAN (permisivas) a las de hoy (auth_all_* con recibos_puede()), así que quien hoy ve Cobros completo sigue igual.
--
-- Modelo:
--   * recibos.cajas.grupo: 'chica' | 'mostrador' | 'administracion' | 'gerencia' | 'banco' (sin grupo = por tipo:
--     banco → 'banco', el resto → 'administracion').
--   * recibos.caja_accesos: una fila por persona y caja (email, caja_id, puede_mover, predeterminada, activo).
--     Una sola predeterminada activa por persona. Sacar el tilde = activo false (sin borrar).
-- Quién ve / mueve (además de recibos_puede(), que sigue dando todo):
--   * administradores (is_poliplast_crm_admin / is_poliplast_channel_admin): ven y mueven todas;
--   * perfil gerencia: ve TODAS; mueve las de grupo 'gerencia' (y las que tenga asignadas con «puede mover»);
--   * perfil administrativo: ve 'administracion', 'banco', 'chica', 'mostrador' y 'gerencia'; mueve 'administracion'
--     y 'banco' (y las asignadas con «puede mover»);
--   * el resto: solo las cajas asignadas (y mueve las que tienen «puede mover»);
--   * expedicion@ nunca, aunque tenga filas.

-- 1) Grupo de cada caja.
alter table recibos.cajas add column if not exists grupo text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cajas_grupo_check' and conrelid = 'recibos.cajas'::regclass) then
    alter table recibos.cajas add constraint cajas_grupo_check
      check (grupo is null or grupo in ('chica', 'mostrador', 'administracion', 'gerencia', 'banco'));
  end if;
end $$;

-- Grupo inicial (solo donde está vacío; no pisa lo que se haya elegido):
update recibos.cajas set grupo = 'banco' where grupo is null and tipo = 'banco';
update recibos.cajas set grupo = 'mostrador'
  where grupo is null and (lower(nombre) like 'caja resinplast mdp%' or lower(nombre) like 'caja imperpur mdp%' or lower(nombre) like 'mostrador %');
update recibos.cajas set grupo = 'administracion' where grupo is null and lower(nombre) = 'cuenta promo';

-- 2) Acceso por persona y caja.
create table if not exists recibos.caja_accesos (
  email text not null check (email = lower(email) and email like '%@grupopoliplast.com.ar'),
  caja_id uuid not null references recibos.cajas(id) on delete cascade,
  puede_mover boolean not null default false,
  predeterminada boolean not null default false,
  activo boolean not null default true,
  actualizado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (email, caja_id)
);
create unique index if not exists caja_accesos_una_predeterminada
  on recibos.caja_accesos (email) where predeterminada and activo;
create index if not exists caja_accesos_caja_idx on recibos.caja_accesos (caja_id);
alter table recibos.caja_accesos enable row level security;

-- 3) Funciones (security definer, search_path fijo). Devuelven ARREGLOS de ids para que las políticas las evalúen una
--    sola vez por consulta: caja_id = any ((select recibos.cajas_visibles())::uuid[]).
create or replace function recibos.caja_grupo(p_grupo text, p_tipo text)
returns text language sql immutable set search_path = recibos, pg_temp as $$
  select coalesce(p_grupo, case when p_tipo = 'banco' then 'banco' else 'administracion' end)
$$;

create or replace function recibos.mi_email_caja()
returns text language sql stable security definer set search_path = recibos, public, pg_temp as $$
  select case
    when not coalesce(public.is_poliplast_crm_user(), false) then ''
    when lower(coalesce(auth.jwt() ->> 'email', '')) = 'expedicion@grupopoliplast.com.ar' then ''
    else lower(coalesce(auth.jwt() ->> 'email', ''))
  end
$$;

create or replace function recibos.cajas_admin()
returns boolean language sql stable security definer set search_path = recibos, public, pg_temp as $$
  select recibos.mi_email_caja() <> ''
    and (coalesce(public.is_poliplast_crm_admin(), false) or coalesce(public.is_poliplast_channel_admin(), false))
$$;

create or replace function recibos.cajas_visibles()
returns uuid[] language sql stable security definer set search_path = recibos, public, pg_temp as $$
  with yo as (select recibos.mi_email_caja() as email),
  rol as (select r.role from public.app_user_roles r, yo where yo.email <> '' and lower(r.email) = yo.email limit 1)
  select coalesce(array_agg(c.id), '{}'::uuid[])
  from recibos.cajas c, yo
  where yo.email <> '' and (
    recibos.cajas_admin()
    or exists (select 1 from rol where rol.role = 'gerencia')
    or (exists (select 1 from rol where rol.role = 'administrativo')
        and recibos.caja_grupo(c.grupo, c.tipo) in ('administracion', 'banco', 'chica', 'mostrador', 'gerencia'))
    or exists (select 1 from recibos.caja_accesos a where a.caja_id = c.id and a.email = yo.email and a.activo)
  )
$$;

create or replace function recibos.cajas_movibles()
returns uuid[] language sql stable security definer set search_path = recibos, public, pg_temp as $$
  with yo as (select recibos.mi_email_caja() as email),
  rol as (select r.role from public.app_user_roles r, yo where yo.email <> '' and lower(r.email) = yo.email limit 1)
  select coalesce(array_agg(c.id), '{}'::uuid[])
  from recibos.cajas c, yo
  where yo.email <> '' and (
    recibos.cajas_admin()
    or (exists (select 1 from rol where rol.role = 'gerencia') and recibos.caja_grupo(c.grupo, c.tipo) = 'gerencia')
    or (exists (select 1 from rol where rol.role = 'administrativo') and recibos.caja_grupo(c.grupo, c.tipo) in ('administracion', 'banco'))
    or exists (select 1 from recibos.caja_accesos a where a.caja_id = c.id and a.email = yo.email and a.activo and a.puede_mover)
  )
$$;

create or replace function recibos.puede_ver_caja(p_caja uuid)
returns boolean language sql stable security definer set search_path = recibos, public, pg_temp as $$
  select p_caja = any (recibos.cajas_visibles())
$$;

create or replace function recibos.puede_mover_caja(p_caja uuid)
returns boolean language sql stable security definer set search_path = recibos, public, pg_temp as $$
  select p_caja = any (recibos.cajas_movibles())
$$;

-- Lo que la pantalla necesita de una vez: qué cajas veo, cuáles muevo y cuál es la predeterminada. Quien pasa
-- recibos_puede() (Cobros completo) ve y mueve todas, como hoy; «completo» lo dice.
create or replace function recibos.mis_cajas()
returns table (caja_id uuid, puede_mover boolean, predeterminada boolean, completo boolean)
language sql stable security definer set search_path = recibos, public, pg_temp as $$
  with yo as (select recibos.mi_email_caja() as email),
  todo as (select coalesce(public.recibos_puede(), false) as ok),
  ver as (select unnest(recibos.cajas_visibles()) as id),
  mover as (select unnest(recibos.cajas_movibles()) as id)
  select c.id,
         (select ok from todo) or exists (select 1 from mover m where m.id = c.id),
         exists (select 1 from recibos.caja_accesos a, yo where a.caja_id = c.id and a.email = yo.email and a.activo and a.predeterminada),
         (select ok from todo)
  from recibos.cajas c, yo
  where yo.email <> '' and ((select ok from todo) or exists (select 1 from ver v where v.id = c.id))
$$;

revoke all on function recibos.mi_email_caja() from public, anon;
revoke all on function recibos.cajas_admin() from public, anon;
revoke all on function recibos.cajas_visibles() from public, anon;
revoke all on function recibos.cajas_movibles() from public, anon;
revoke all on function recibos.puede_ver_caja(uuid) from public, anon;
revoke all on function recibos.puede_mover_caja(uuid) from public, anon;
revoke all on function recibos.mis_cajas() from public, anon;
grant execute on function recibos.caja_grupo(text, text) to authenticated;
grant execute on function recibos.mi_email_caja() to authenticated;
grant execute on function recibos.cajas_admin() to authenticated;
grant execute on function recibos.cajas_visibles() to authenticated;
grant execute on function recibos.cajas_movibles() to authenticated;
grant execute on function recibos.puede_ver_caja(uuid) to authenticated;
grant execute on function recibos.puede_mover_caja(uuid) to authenticated;
grant execute on function recibos.mis_cajas() to authenticated;

-- 4) Políticas de caja_accesos: cada uno lee las suyas; los administradores leen y escriben todas. Sin borrado
--    (sacar el tilde = activo false).
grant select, insert, update on recibos.caja_accesos to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'caja_accesos' and policyname = 'caja_accesos_leer') then
    create policy caja_accesos_leer on recibos.caja_accesos for select to authenticated
      using (email = (select recibos.mi_email_caja()) or (select recibos.cajas_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'caja_accesos' and policyname = 'caja_accesos_alta') then
    create policy caja_accesos_alta on recibos.caja_accesos for insert to authenticated
      with check ((select recibos.cajas_admin()) and email <> 'expedicion@grupopoliplast.com.ar');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'caja_accesos' and policyname = 'caja_accesos_cambio') then
    create policy caja_accesos_cambio on recibos.caja_accesos for update to authenticated
      using ((select recibos.cajas_admin()))
      with check ((select recibos.cajas_admin()) and email <> 'expedicion@grupopoliplast.com.ar');
  end if;
end $$;

-- 5) Políticas NUEVAS (se suman a auth_all_* con recibos_puede(); ninguna de borrado).
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'cajas' and policyname = 'cajas_ver_asignadas') then
    create policy cajas_ver_asignadas on recibos.cajas for select to authenticated
      using (id = any ((select recibos.cajas_visibles())::uuid[]));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'movimientos_caja' and policyname = 'movimientos_caja_ver_asignadas') then
    create policy movimientos_caja_ver_asignadas on recibos.movimientos_caja for select to authenticated
      using (caja_id = any ((select recibos.cajas_visibles())::uuid[]));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'movimientos_caja' and policyname = 'movimientos_caja_cargar_asignadas') then
    create policy movimientos_caja_cargar_asignadas on recibos.movimientos_caja for insert to authenticated
      with check (caja_id = any ((select recibos.cajas_movibles())::uuid[]));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'cierres_caja' and policyname = 'cierres_caja_ver_asignadas') then
    create policy cierres_caja_ver_asignadas on recibos.cierres_caja for select to authenticated
      using (caja_id = any ((select recibos.cajas_visibles())::uuid[]));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'cierres_caja' and policyname = 'cierres_caja_cerrar_asignadas') then
    create policy cierres_caja_cerrar_asignadas on recibos.cierres_caja for insert to authenticated
      with check (caja_id = any ((select recibos.cajas_movibles())::uuid[]));
  end if;
  -- El cierre se guarda con upsert (volver a cerrar el mismo día): hace falta poder actualizar el suyo.
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'cierres_caja' and policyname = 'cierres_caja_recerrar_asignadas') then
    create policy cierres_caja_recerrar_asignadas on recibos.cierres_caja for update to authenticated
      using (caja_id = any ((select recibos.cajas_movibles())::uuid[]))
      with check (caja_id = any ((select recibos.cajas_movibles())::uuid[]));
  end if;
end $$;

-- 6) Semilla propuesta (idempotente: no pisa filas que ya existan).
-- Ezequiel → Mar del Plata: Caja Resinplast MdP (pesos, predeterminada), Caja Resinplast MdP (dólares) y Caja Imperpur MdP,
-- con «puede mover» (cobra y cierra la caja del mostrador).
insert into recibos.caja_accesos (email, caja_id, puede_mover, predeterminada, actualizado_por)
select 'ezequiel@grupopoliplast.com.ar', c.id, true, (c.moneda = 'ARS' and lower(c.nombre) like 'caja resinplast mdp%'), 'migracion 20261207'
from recibos.cajas c
where lower(c.nombre) in ('caja resinplast mdp (pesos)', 'caja resinplast mdp (dólares)', 'caja resinplast mdp (dolares)', 'caja imperpur mdp')
on conflict (email, caja_id) do nothing;

-- Diego → Villa Domínico: al 06/12 NO existe ninguna caja de Villa Domínico (solo las de Mar del Plata y Cuenta promo).
-- Cuando se cree (p. ej. «Caja chica mostrador VD», grupo 'chica' o 'mostrador'), asignarla desde Equipo y cuentas o con:
-- insert into recibos.caja_accesos (email, caja_id, puede_mover, predeterminada, actualizado_por)
-- select 'diegoraul@grupopoliplast.com.ar', c.id, true, true, 'manual'
-- from recibos.cajas c where lower(c.nombre) like '%villa dom%'
-- on conflict (email, caja_id) do nothing;
