-- 07/12 (revisión global, puntos 3 y 6). ESCRITA SIN APLICAR: la aplica el orquestador con el OK de Felipe.
-- Se puede correr varias veces (todo mira si existe antes).
--
-- 1) Tres funciones de disparadores quedaban ejecutables por anon (cualquiera sin iniciar sesión).
--    Son funciones de trigger: el disparador sigue funcionando igual, porque el permiso EXECUTE
--    se mira al crear el trigger, no cada vez que se dispara.
-- 2) Índices repetidos (company, fecha) en contabilium_comprobantes y contabilium_comprobantes_ml:
--    se deja el *_empresa_fecha y se borra el *_fecha (misma definición; medido con pg_indexes el 07/12).
--    Menos trabajo para el cron de Contabilium al escribir; las lecturas usan el que queda.

do $$
declare
  fn text;
begin
  foreach fn in array array['agent_profiles_guard_lectores', 'comision_liq_guard', 'comision_liq_sello'] loop
    if exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = fn and pg_get_function_identity_arguments(p.oid) = ''
    ) then
      execute format('revoke execute on function public.%I() from anon', fn);
      execute format('revoke execute on function public.%I() from public', fn);
    end if;
  end loop;
end $$;

do $$
begin
  -- Solo se borra el repetido si sigue existiendo el que queda (para no dejar la tabla sin índice por fecha).
  if exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'contabilium_comprobantes_empresa_fecha') then
    drop index if exists public.contabilium_comprobantes_fecha;
  end if;
  if exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'contabilium_comprobantes_ml_empresa_fecha') then
    drop index if exists public.contabilium_comprobantes_ml_fecha;
  end if;
end $$;
