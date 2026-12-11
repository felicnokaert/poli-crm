-- 11/12 (ESCRITA SIN APLICAR): «Cuentas conectadas». whatsapp_channels guarda también las páginas de Facebook y las
-- cuentas de Instagram de cada empresa (phone_number_id = el id que manda Meta en el webhook), así que suma:
--   company  = empresa que se muestra en Por revisar (Grupo Poliplast, RAPYP, Resinplast…)
--   platform = whatsapp | instagram | facebook
-- Las dos son opcionales: sin ellas (o mientras no se aplique esto) la app las deduce del nombre (src/inbox-sources.mjs).
-- No cambia políticas: siguen las de 20261013120000_whatsapp_channels_table.sql (solo administradores escriben).
alter table public.whatsapp_channels add column if not exists company text;
alter table public.whatsapp_channels add column if not exists platform text not null default 'whatsapp';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'whatsapp_channels_platform_check') then
    alter table public.whatsapp_channels
      add constraint whatsapp_channels_platform_check check (platform in ('whatsapp', 'instagram', 'facebook'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'whatsapp_channels_company_check') then
    alter table public.whatsapp_channels
      add constraint whatsapp_channels_company_check check (company is null or length(btrim(company)) between 1 and 60);
  end if;
end $$;

update public.whatsapp_channels set company = 'Grupo Poliplast' where channel_key = 'general' and company is null;
update public.whatsapp_channels set company = 'Penosil' where channel_key = 'penosil' and company is null;
update public.whatsapp_channels set company = 'Grupo Poliplast · Juan' where channel_key = 'juan' and company is null;
