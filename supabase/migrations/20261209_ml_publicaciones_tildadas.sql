-- 9/12 (Felipe): Marcos tiene el perfil de Expedición y, encima, Mercado Libre → Publicaciones y Preguntas tildados en
-- «Qué ve». Las publicaciones (ml_items) solo las leía la oficina (is_poliplast_oficina excluye a Expedición), así que
-- la pantalla le quedaba vacía. Ahora también las lee quien tiene Mercado Libre tildado a mano en module_access.
-- No cambia nada para nadie más: las ventas (ml_account_metrics) y la ganancia (ml_item_economics) siguen siendo de la
-- oficina.
create or replace function public.is_ml_tildado()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_poliplast_crm_user()
    and exists (
      select 1 from public.module_access m
      where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        and m.allowed = true
        and m.module in ('mercadolibre', 'mercadolibre.publicaciones', 'mercadolibre.preguntas')
    );
$$;

revoke all on function public.is_ml_tildado() from public;
grant execute on function public.is_ml_tildado() to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'ml_items' and policyname = 'ml_items_read_tildado') then
    create policy ml_items_read_tildado on public.ml_items for select to authenticated using ((select public.is_ml_tildado()));
  end if;
end $$;
