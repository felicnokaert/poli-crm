-- 6/12 (QA por perfil): toda la oficina (comerciales, marketing, depósito) leía claves de plata de crm_system_status
-- (proyección de caja, compromisos e informes de tesorería, vencidos de cobranza, gasto de IA por persona, registro de
-- la respuesta automática de WhatsApp, respuestas de los comerciales sobre deudas). Esas claves solo las lee el
-- servidor (clave de servicio); el navegador no las pide. Ahora las ven solo administradores y Gerencia.
drop policy if exists crm_system_status_select on public.crm_system_status;
create policy crm_system_status_select on public.crm_system_status for select to authenticated using (
  (select is_poliplast_crm_admin()) or (select is_poliplast_gerencia())
  or ((select is_poliplast_oficina()) and key <> all (array[
    'caja-proyeccion-historial','tesoreria-compromisos','tesoreria-informes','cobranza-vencidos',
    'poli-usage','assistant-usage','whatsapp-autoreply','ai-training','aviso-deudas']))
  or ((select is_poliplast_crm_user()) and key = any (array['role-access','daily-maintenance','whatsapp-health','company-days']))
);
