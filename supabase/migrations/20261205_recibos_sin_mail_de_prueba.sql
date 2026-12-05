-- 05/12 (testeo, SIN APLICAR: la aplica el orquestador con OK de Felipe).
-- recibos_puede() (quién entra a Cobros/tesorería) tenía fija la cuenta de pruebas pruebas-app@grupopoliplast.com.ar:
-- cualquiera con esa contraseña veía y escribía cobros, cheques y cajas reales. Se saca. El resto queda IGUAL que en la
-- base al 05/12 (copiado de pg_get_functiondef): administradores, perfiles admin/administrativo/gerencia, quien tenga
-- Cobros tildado en «Qué ve» y las tres personas de administración que estaban fijas (Nahuel, Juan Manuel, Karen).
-- Si la cuenta de pruebas tiene que seguir entrando, se le tilda Cobros en Equipo y cuentas (queda a la vista y se quita
-- con un clic).
create or replace function public.recibos_puede()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce(public.is_poliplast_crm_user(), false) and (
    coalesce(public.is_poliplast_crm_admin(), false)
    or coalesce(public.is_poliplast_channel_admin(), false)
    or exists (select 1 from public.app_user_roles r where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and r.role in ('admin', 'administrativo', 'gerencia'))
    or exists (select 1 from public.module_access m where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and m.module = 'recibos' and m.allowed)
    or lower(coalesce(auth.jwt() ->> 'email', '')) in ('nahuel@grupopoliplast.com.ar', 'juanmanuel@grupopoliplast.com.ar', 'karen@grupopoliplast.com.ar')
  )
$function$;
