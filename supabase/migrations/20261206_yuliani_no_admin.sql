-- 06/12 (Felipe): Yuliani es Jefa de ventas, NO administradora. Sale de la lista fija de administradores de la base
-- (antes: 20261120_admin_yuliani). Su perfil sigue siendo jefe_ventas en app_user_roles; lo de administración no lo ve.
create or replace function public.is_poliplast_channel_admin()
returns boolean
language sql
stable
set search_path to 'public'
as $function$
  select (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('felipecnokaert@gmail.com', 'felipe@grupopoliplast.com.ar')
    and public.poliplast_mfa_ok()
  ) or public.is_poliplast_role_admin();
$function$;

create or replace function public.is_poliplast_crm_admin()
returns boolean
language sql
stable
set search_path to 'public'
as $function$
  select (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('felipecnokaert@gmail.com', 'felipe@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar')
    and public.poliplast_mfa_ok()
  ) or public.is_poliplast_role_admin();
$function$;
