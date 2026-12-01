-- 01/12 (Felipe OK): velocidad. Las políticas llamaban is_poliplast_crm_user(), user_allowed_channels(), auth.uid()…
-- en CADA fila (funciones SECURITY DEFINER que Postgres no puede incorporar). Envueltas en (SELECT …) se evalúan una
-- sola vez por consulta: mismo resultado, una página de 1000 comprobantes pasa de ~700 ms a ~30 ms.
-- Se reescriben solo las llamadas que no estaban ya envueltas (las envueltas se marcan antes y se restauran).
do $$
declare
  p record;
  fn constant text := '(is_poliplast_[a-z_]+|user_allowed_channels|entregas_mi_rol|entregas_operador|entregas_deposito|auth\.uid|auth\.jwt|auth\.email)';
  nq text; nc text; sql text;
begin
  for p in select tablename, policyname, qual, with_check from pg_policies where schemaname = 'public' loop
    nq := p.qual; nc := p.with_check;
    if nq is not null then
      nq := regexp_replace(regexp_replace(regexp_replace(nq, 'SELECT ' || fn || '\(\)', 'SELECT \1@@()', 'g'), '\m' || fn || '\(\)', '(SELECT \1())', 'g'), '@@\(\)', '()', 'g');
    end if;
    if nc is not null then
      nc := regexp_replace(regexp_replace(regexp_replace(nc, 'SELECT ' || fn || '\(\)', 'SELECT \1@@()', 'g'), '\m' || fn || '\(\)', '(SELECT \1())', 'g'), '@@\(\)', '()', 'g');
    end if;
    -- «= ANY ((SELECT arr))» Postgres lo toma como subconsulta (text = text[]): con el cast queda como arreglo.
    nq := replace(nq, 'ANY ((SELECT user_allowed_channels()))', 'ANY ((SELECT user_allowed_channels())::text[])');
    nc := replace(nc, 'ANY ((SELECT user_allowed_channels()))', 'ANY ((SELECT user_allowed_channels())::text[])');
    if nq is distinct from p.qual or nc is distinct from p.with_check then
      sql := format('alter policy %I on public.%I', p.policyname, p.tablename);
      if nq is not null then sql := sql || ' using (' || nq || ')'; end if;
      if nc is not null then sql := sql || ' with check (' || nc || ')'; end if;
      execute sql;
    end if;
  end loop;
end $$;

-- Estadísticas viejas (Postgres creía 29 filas y hay ~7.700).
analyze public.whatsapp_events;
