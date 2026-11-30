-- 30/11 (Felipe): el perfil «admin» de app_user_roles también es administrador (aplicada).
-- Solo los administradores escriben app_user_roles (RLS), así que nadie se nombra solo.
create or replace function public.is_poliplast_role_admin()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.app_user_roles r
    where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and r.role = 'admin'
      and lower(r.email) like '%@grupopoliplast.com.ar'
      and lower(r.email) <> 'expedicion@grupopoliplast.com.ar'
  );
$$;
revoke all on function public.is_poliplast_role_admin() from public, anon;
grant execute on function public.is_poliplast_role_admin() to authenticated;

create or replace function public.is_poliplast_channel_admin()
returns boolean language sql stable set search_path to 'public' as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in ('felipecnokaert@gmail.com', 'felipe@grupopoliplast.com.ar', 'yuliani@grupopoliplast.com.ar')
    or public.is_poliplast_role_admin();
$$;

create or replace function public.is_poliplast_crm_admin()
returns boolean language sql stable set search_path to 'public' as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in ('felipecnokaert@gmail.com', 'felipe@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar', 'diego@grupopoliplast.com.ar', 'cowork@grupopoliplast.com.ar', 'yuliani@grupopoliplast.com.ar')
    or public.is_poliplast_role_admin();
$$;
