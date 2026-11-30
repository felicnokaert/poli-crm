-- 30/11 (Felipe): «Precios y condiciones» del cotizador lo ve y lo edita quien el administrador habilite
-- (module_access 'quoter.precios-y-condiciones' allowed true), además de los administradores (aplicada).
create or replace function public.is_poliplast_price_editor()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.is_poliplast_crm_admin() or exists (
    select 1 from public.module_access m
    where lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and m.module = 'quoter.precios-y-condiciones' and m.allowed = true
      and lower(m.email) like '%@grupopoliplast.com.ar'
      and lower(m.email) <> 'expedicion@grupopoliplast.com.ar'
  );
$$;
revoke all on function public.is_poliplast_price_editor() from public, anon;
grant execute on function public.is_poliplast_price_editor() to authenticated;

alter policy "Admin administra políticas de pago" on public.payment_policies using (public.is_poliplast_price_editor()) with check (public.is_poliplast_price_editor());
alter policy "Admin administra listas" on public.price_lists using (public.is_poliplast_price_editor()) with check (public.is_poliplast_price_editor());
alter policy "Admin administra precios" on public.variant_prices using (public.is_poliplast_price_editor()) with check (public.is_poliplast_price_editor());
