-- 05/12 (testeo de Felipe, seguridad de Expedición). SIN APLICAR: la aplica Felipe / el orquestador con su OK.
--
-- La cuenta compartida expedicion@grupopoliplast.com.ar (celular del depósito) hoy lee, porque las políticas piden solo
-- is_poliplast_crm_user():
--   * crm_system_status COMPLETO: objetivos de venta por vendedor, inversión de publicidad de ML (ml-ads:*), registro de la
--     respuesta automática de WhatsApp, entrenamiento del asistente, stock y cuentas de Contabilium, etc.
--   * ml_items (precios, ventas y visitas de todas las publicaciones de ML) y shopify_variants / shopify_products (precios
--     de la tienda).
--   * crm_alerts completo (alertas de precios, ML, Shopify).
-- Se la saca con el mismo criterio que is_poliplast_oficina() / is_poliplast_costos(): oficina = usuario del CRM y NO
-- expedicion@. Nada de esto lo usa Expedición en sus pantallas (Inicio, Entregas, Etiquetas, Conteo, Dosificado,
-- Tambores); lo que sí lee queda permitido explícitamente:
--   * crm_system_status: role-access (qué menú ve cada perfil: SIN esto Expedición vería el menú por defecto),
--     daily-maintenance y whatsapp-health (avisos de Inicio) y company-days (días cerrados).
--   * crm_alerts: solo las de Entregas (entregas-*: pedidos trabados, para su campanita).
-- Las APIs de Expedición (/api/entregas/*, /api/etiquetas/*) usan la clave de servicio y no pasan por estas políticas.
-- Se puede correr dos veces: ALTER POLICY dentro de bloques que miran pg_policies (no borra ni crea tablas).

do $$
begin
  -- crm_system_status: oficina lee todo; Expedición solo las claves que usa la app.
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_system_status' and policyname = 'crm_system_status_select') then
    alter policy crm_system_status_select on public.crm_system_status
      using (
        (select public.is_poliplast_oficina())
        or ((select public.is_poliplast_crm_user()) and key = any (array['role-access', 'daily-maintenance', 'whatsapp-health', 'company-days']))
      );
  end if;

  -- ml_items: precios y ventas de Mercado Libre, solo oficina.
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ml_items' and policyname = 'ml_items_read') then
    alter policy ml_items_read on public.ml_items using ((select public.is_poliplast_oficina()));
  end if;

  -- Shopify: precios de la tienda, solo oficina.
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'shopify_variants' and policyname = 'shopify_variants_read') then
    alter policy shopify_variants_read on public.shopify_variants using ((select public.is_poliplast_oficina()));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'shopify_products' and policyname = 'shopify_products_read') then
    alter policy shopify_products_read on public.shopify_products using ((select public.is_poliplast_oficina()));
  end if;

  -- crm_alerts: oficina todo; Expedición solo los pedidos trabados de Entregas.
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'crm_alerts' and policyname = 'crm_alerts_read') then
    alter policy crm_alerts_read on public.crm_alerts
      using (
        (select public.is_poliplast_oficina())
        or ((select public.is_poliplast_crm_user()) and type like 'entregas-%')
      );
  end if;
end $$;
