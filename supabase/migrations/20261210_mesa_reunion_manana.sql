-- 10/12 (Felipe: «la reunión del CEO a las 9 y que me llegue todo a mi mail»): la reunión pasa de las 20:50 a las 8:50
-- (11:50 UTC), todos los días; el acta sale por mail a felipe@ desde info@ los días hábiles (lib/mesa-chica.mjs
-- mandarActaMesa). Se puede correr dos veces. Volver atrás: schedule '50 23 * * *'.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'mesa-chica-reunion') then perform cron.unschedule('mesa-chica-reunion'); end if;
  perform cron.schedule('mesa-chica-reunion', '50 11 * * *', $q$select public.crm_call_cron('mesa-chica-reunion', 60000)$q$);
end $$;
