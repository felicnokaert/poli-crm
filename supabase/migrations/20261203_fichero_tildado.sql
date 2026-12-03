-- 03/12 (Felipe): el Fichero sin candado. Lo leen Felipe y los lectores de RRHH (puede_ver_rrhh) y además a quien un
-- administrador le tilde «Fichero» en Equipo y cuentas → Qué ve (module_access fichero = true; ej. Diego).
create or replace function public.puede_ver_fichero()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.puede_ver_rrhh()
      or exists (
        select 1 from public.module_access m
         where m.module = 'fichero' and m.allowed
           and lower(m.email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
           and public.is_poliplast_oficina()
      );
$$;
revoke all on function public.puede_ver_fichero() from public, anon;
grant execute on function public.puede_ver_fichero() to authenticated;

drop policy if exists equipo_fichajes_rrhh_lee on public.equipo_fichajes;
create policy equipo_fichajes_rrhh_lee on public.equipo_fichajes for select to authenticated
  using ((select public.puede_ver_fichero()));
