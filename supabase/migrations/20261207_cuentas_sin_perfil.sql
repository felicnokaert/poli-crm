-- 7/12 (Felipe: «Braian se registró solo y aparecía como administrador; cuidado con los nuevos usuarios»).
-- 1) Una cuenta del dominio que se registra sola, mientras un administrador no le asigna perfil (app_user_roles), NO es
--    «oficina»: no lee facturas, clientes, saldos ni nada de la oficina. Hoy todas las cuentas tienen perfil.
-- 2) Expedición se reconoce por el perfil «expedicion» (cualquier cuenta, también personales como la de Braian) además
--    de la cuenta compartida; expedicion2@ (Mar del Plata) se reemplaza por la cuenta propia de Braian.
create or replace function public.is_expedicion_email(p_email text)
returns boolean language sql stable security definer set search_path = public as $$
  select lower(coalesce(p_email, '')) in ('expedicion@grupopoliplast.com.ar', 'braian@grupopoliplast.com.ar')
    or exists (select 1 from public.app_user_roles r where lower(r.email) = lower(coalesce(p_email, '')) and r.role = 'expedicion');
$$;

create or replace function public.is_poliplast_oficina()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_poliplast_crm_user()
    and not public.is_expedicion_email(auth.jwt() ->> 'email')
    and exists (select 1 from public.app_user_roles r where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
