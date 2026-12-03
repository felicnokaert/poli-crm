-- Seguridad «al 100 %» (3/12). SIN APLICAR: la aplica Felipe/el chat principal con apply_migration.
-- Se puede correr dos veces (create or replace, triggers y políticas con control previo).
--
-- 1) is_poliplast_crm_user(): además del dominio, el mail tiene que estar CONFIRMADO en auth.users y la cuenta no
--    puede ser anónima. Hoy alcanzaba con que el token dijera «@grupopoliplast.com.ar»: si la confirmación de mail
--    se apaga por error en el panel, cualquiera que se registre con un mail inventado del dominio leería todo.
-- 2) Verificación en dos pasos: quien la activó y entró solo con contraseña (aal1) no es administrador en la base
--    (poliplast_mfa_ok). Quien no la activó sigue igual: no deja a nadie afuera.
-- 3) Lista fija de administradores en la base sin diego@ y cowork@ (esas cuentas no existen: si alguien las creara,
--    nacería administrador). Diego (diegoraul@) y cualquier otro se nombran con el perfil «Administrador».
-- 4) Alta de cuentas solo con mail @grupopoliplast.com.ar (y la cuenta de respaldo de Felipe), también en la base.
-- 5) Expedición (cuenta compartida del depósito) deja de leer compras, proveedores, precios y condiciones, ventas de
--    Shopify y de Mercado Libre, directorio de empresas y notas del equipo (usa is_poliplast_oficina()).
-- 6) Fichas técnicas (storage): borrar solo administradores; subir/reemplazar, la oficina (no expedición).
-- 7) Funciones nuevas en public: sin permiso de ejecución para «anon» por defecto.

-- 1) Usuario del equipo: dominio + mail confirmado + no anónimo -------------------------------------------------
create or replace function public.is_poliplast_crm_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'felipecnokaert@gmail.com'
    or lower(coalesce(auth.jwt() ->> 'email', '')) like '%@grupopoliplast.com.ar'
  )
  and exists (
    select 1 from auth.users u
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and not coalesce(u.is_anonymous, false)
      and lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- 2) Dos pasos: true si la persona no tiene un factor verificado o si esta sesión ya lo completó (aal2) -----------
create or replace function public.poliplast_mfa_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = auth.uid() and f.status = 'verified'
    );
$$;
revoke all on function public.poliplast_mfa_ok() from public, anon;
grant execute on function public.poliplast_mfa_ok() to authenticated, service_role;

create or replace function public.is_poliplast_role_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.app_user_roles r
    where lower(r.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and r.role = 'admin'
      and lower(r.email) like '%@grupopoliplast.com.ar'
      and lower(r.email) <> 'expedicion@grupopoliplast.com.ar'
  ) and public.poliplast_mfa_ok();
$$;

-- 3) Listas fijas sin cuentas inexistentes, con el mismo control de dos pasos.
create or replace function public.is_poliplast_crm_admin()
returns boolean
language sql
stable
set search_path = public
as $$
  select (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('felipecnokaert@gmail.com', 'felipe@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar', 'yuliani@grupopoliplast.com.ar')
    and public.poliplast_mfa_ok()
  ) or public.is_poliplast_role_admin();
$$;

create or replace function public.is_poliplast_channel_admin()
returns boolean
language sql
stable
set search_path = public
as $$
  select (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('felipecnokaert@gmail.com', 'felipe@grupopoliplast.com.ar', 'yuliani@grupopoliplast.com.ar')
    and public.poliplast_mfa_ok()
  ) or public.is_poliplast_role_admin();
$$;

-- 4) Alta solo con mail de la empresa ----------------------------------------------------------------------------
create or replace function public.poliplast_validar_alta()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) !~ '@grupopoliplast\.com\.ar$' and lower(coalesce(new.email, '')) <> 'felipecnokaert@gmail.com' then
    raise exception 'Solo se permiten cuentas @grupopoliplast.com.ar';
  end if;
  return new;
end;
$$;
revoke all on function public.poliplast_validar_alta() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'poliplast_validar_alta' and tgrelid = 'auth.users'::regclass) then
    create trigger poliplast_validar_alta before insert or update of email on auth.users
      for each row execute function public.poliplast_validar_alta();
  end if;
end $$;

-- 5) Expedición sin datos de oficina ------------------------------------------------------------------------------
-- Cambia is_poliplast_crm_user() por is_poliplast_oficina() en las políticas de estas tablas (todas las acciones;
-- en team_shared_notes solo la lectura, para que la copia de notas de cada navegador siga escribiendo lo suyo).
do $$
declare
  pol record;
  full_tables text[] := array[
    'purchase_orders', 'purchase_order_items', 'purchase_order_events', 'supplier_codes',
    'contabilium_comprobantes_ml', 'contabilium_precios',
    'shopify_orders', 'shopify_checkouts', 'shopify_daily', 'shopify_pedidos',
    'ml_account_metrics', 'contacts', 'accounts', 'conversations', 'commercial_client_phones',
    'shared_companies', 'variant_prices', 'price_lists', 'payment_policies', 'wholesale_order_policies',
    'commercial_rules', 'map_shares', 'quote_templates'
  ];
  new_qual text;
  new_check text;
  sql text;
begin
  for pol in
    select p.tablename, p.policyname, p.cmd, p.qual, p.with_check
    from pg_policies p
    where p.schemaname = 'public'
      and (p.tablename = any(full_tables) or (p.tablename = 'team_shared_notes' and p.cmd = 'SELECT'))
      and (coalesce(p.qual, '') like '%is_poliplast_crm_user()%' or coalesce(p.with_check, '') like '%is_poliplast_crm_user()%')
  loop
    new_qual := replace(pol.qual, 'is_poliplast_crm_user()', 'is_poliplast_oficina()');
    new_check := replace(pol.with_check, 'is_poliplast_crm_user()', 'is_poliplast_oficina()');
    sql := format('alter policy %I on public.%I', pol.policyname, pol.tablename);
    if new_qual is not null then sql := sql || format(' using (%s)', new_qual); end if;
    if new_check is not null then sql := sql || format(' with check (%s)', new_check); end if;
    execute sql;
  end loop;
end $$;

-- 6) Fichas técnicas en storage ------------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Equipo Poliplast borra fichas tecnicas adjuntas') then
    alter policy "Equipo Poliplast borra fichas tecnicas adjuntas" on storage.objects
      using (bucket_id = 'technical-documents' and (select public.is_poliplast_crm_admin()));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Equipo Poliplast adjunta fichas tecnicas') then
    alter policy "Equipo Poliplast adjunta fichas tecnicas" on storage.objects
      with check (bucket_id = 'technical-documents' and (select public.is_poliplast_oficina()));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Equipo Poliplast reemplaza fichas tecnicas adjuntas') then
    alter policy "Equipo Poliplast reemplaza fichas tecnicas adjuntas" on storage.objects
      using (bucket_id = 'technical-documents' and (select public.is_poliplast_oficina()))
      with check (bucket_id = 'technical-documents' and (select public.is_poliplast_oficina()));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Equipo Poliplast lee fichas tecnicas adjuntas') then
    alter policy "Equipo Poliplast lee fichas tecnicas adjuntas" on storage.objects
      using (bucket_id = 'technical-documents' and (select public.is_poliplast_crm_user()));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'product-photos admin write') then
    alter policy "product-photos admin write" on storage.objects
      using (bucket_id = 'product-photos' and (select public.is_poliplast_crm_admin()))
      with check (bucket_id = 'product-photos' and (select public.is_poliplast_crm_admin()));
  end if;
end $$;

-- 7) Funciones nuevas en public: no ejecutables por anon salvo que se dé el permiso a propósito --------------------
alter default privileges for role postgres in schema public revoke execute on functions from anon, public;
