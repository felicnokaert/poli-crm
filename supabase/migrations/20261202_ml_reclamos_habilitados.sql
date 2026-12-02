-- 02/12 (Felipe vía orquestador; SIN APLICAR hasta que lo apruebe): Brenda (perfil comercial) atiende Mercado Libre y tiene
-- que ver y cargar «Pedidos con problemas». En vez de una lista de mails fija, vale el mismo permiso de la app: quien tenga
-- tildado el submódulo Etiquetas → Reclamos en «Equipo y cuentas» (module_access 'etiquetas.reclamos' = true).
-- Sigue: administradores, perfil depósito (Diego / jefe) y Gerencia. Expedición nunca. No borra datos.
create or replace function public.puede_ver_reclamos()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) <> 'expedicion@grupopoliplast.com.ar' and (
    public.puede_editar_deposito_layout()
    or exists (
      select 1 from public.app_user_roles r
      where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        and r.role = 'gerencia' and lower(r.email) like '%@grupopoliplast.com.ar'
    )
    or exists (
      select 1 from public.module_access m
      where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        and m.module = 'etiquetas.reclamos' and m.allowed
        and lower(m.email) like '%@grupopoliplast.com.ar'
    )
  );
$$;
revoke all on function public.puede_ver_reclamos() from public, anon;
grant execute on function public.puede_ver_reclamos() to authenticated;
-- Para habilitar a Brenda (lo hace Felipe en Equipo y cuentas, o con estas filas): ver Etiquetas solo con la pestaña Reclamos.
--   insert into module_access (email, module, allowed) values
--     ('brenda@grupopoliplast.com.ar', 'etiquetas', true), ('brenda@grupopoliplast.com.ar', 'etiquetas.reclamos', true),
--     ('brenda@grupopoliplast.com.ar', 'etiquetas.escanear', false), ('brenda@grupopoliplast.com.ar', 'etiquetas.pendientes', false),
--     ('brenda@grupopoliplast.com.ar', 'etiquetas.hecho', false), ('brenda@grupopoliplast.com.ar', 'etiquetas.cortes', false)
--   on conflict do nothing;
