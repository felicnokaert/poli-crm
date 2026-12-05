-- 7/12 (Felipe: «quiero que los agentes estén activos todo el tiempo para tener ideas y mejoras constantes»).
-- Todas las áreas de la mesa chica corren cada 2 horas de 8 a 22 (hora argentina) TODOS los días (antes lunes a sábado
-- de 8 a 20); Imaginación e ideas también cada 2 horas (antes 2 veces por día); la reunión del CEO es todas las noches.
-- El tope diario en dólares sigue mandando (crm_system_status 'mesa-chica'.detail.dailyBudget). Se puede correr dos veces.
do $$
declare r record;
begin
  for r in select * from (values
    ('mesa-chica-lider', '2'), ('mesa-chica-ventas', '7'), ('mesa-chica-cobranzas', '12'), ('mesa-chica-compras', '17'),
    ('mesa-chica-coach', '22'), ('mesa-chica-marketing', '27'), ('mesa-chica-tesorero', '32'), ('mesa-chica-rrhh', '37'),
    ('mesa-chica-produccion', '42'), ('mesa-chica-sistemas', '47'), ('mesa-chica-ideas', '52')) as t(name, minute)
  loop
    if exists (select 1 from cron.job where jobname = r.name) then perform cron.unschedule(r.name); end if;
    perform cron.schedule(r.name, r.minute || ' 1,11-23/2 * * *', format('select public.crm_call_cron(%L, 60000)', r.name));
  end loop;
  if exists (select 1 from cron.job where jobname = 'mesa-chica-reunion') then perform cron.unschedule('mesa-chica-reunion'); end if;
  perform cron.schedule('mesa-chica-reunion', '50 23 * * *', $q$select public.crm_call_cron('mesa-chica-reunion', 60000)$q$);
end $$;
