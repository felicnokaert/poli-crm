-- 03/12 (Felipe: «el Fichero que lo tengan habilitado Felipe y Diego nomás; que esté en RRHH, de ahí lo puede ver Diego»).
-- El Fichero pasa a ser la pestaña RRHH → Fichero (permiso «rrhh.fichero» en Equipo y cuentas → Qué ve).
-- Lo ven Felipe y a quien se lo tilden. Los lectores de RRHH (puede_ver_rrhh) YA NO lo ven solos.
-- SIN APLICAR: se aplica con el OK de Felipe. Se puede correr dos veces.

-- 1) Traspaso del tilde viejo «fichero» (Diego) a «rrhh.fichero». El viejo NO se borra: queda en allowed = false
--    (la app y el servidor miran «fichero» solo si no hay «rrhh.fichero»; así quitar el tilde nuevo no lo revive).
insert into public.module_access (email, module, allowed, updated_at)
select m.email, 'rrhh.fichero', m.allowed, now()
  from public.module_access m
 where m.module = 'fichero'
on conflict (email, module) do nothing;

update public.module_access set allowed = false, updated_at = now() where module = 'fichero' and allowed;

-- 2) Quién lee equipo_fichajes: Felipe o el tilde (sin puede_ver_rrhh).
create or replace function public.puede_ver_fichero()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_poliplast_oficina() and (
    lower(coalesce((select auth.jwt() ->> 'email'), '')) = 'felipe@grupopoliplast.com.ar'
    or exists (
      select 1 from public.module_access m
       where m.module = 'rrhh.fichero' and m.allowed
         and lower(m.email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
    )
  );
$$;
revoke all on function public.puede_ver_fichero() from public, anon;
grant execute on function public.puede_ver_fichero() to authenticated;

-- La política de equipo_fichajes ya usa puede_ver_fichero() (20261203_fichero_tildado.sql); se reafirma por las dudas.
drop policy if exists equipo_fichajes_rrhh_lee on public.equipo_fichajes;
create policy equipo_fichajes_rrhh_lee on public.equipo_fichajes for select to authenticated
  using ((select public.puede_ver_fichero()));
