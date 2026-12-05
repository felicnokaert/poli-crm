-- Mesa chica: Producción y Sistemas y procesos (07/12, Felipe: «experto en producción como si fuera Henry Ford» y «una
-- empresa completa»). ESCRITA SIN APLICAR: la aplica Felipe / el orquestador. Se puede correr varias veces.
--  - Relojes nuevos en minutos libres del mismo horario (cada 2 h, lunes a sábado, 8 a 20 ART):
--      mesa-chica-produccion  minuto 42
--      mesa-chica-sistemas    minuto 47
--    (los otros: lider 2, ventas 7, cobranzas 12, compras 17, coach 22, marketing 27, tesorero 32, rrhh 37).
--  - Memoria inicial de Producción: el proceso de carrozados todavía no está descripto (Felipe lo explica más adelante).
-- Sin la migración no se rompe nada: las dos áreas se pueden correr a mano desde la Mesa chica («Correr ahora»).

do $$
begin
  if exists (select 1 from cron.job where jobname = 'mesa-chica-produccion') then
    perform cron.unschedule('mesa-chica-produccion');
  end if;
  if exists (select 1 from cron.job where jobname = 'mesa-chica-sistemas') then
    perform cron.unschedule('mesa-chica-sistemas');
  end if;
end $$;

select cron.schedule('mesa-chica-produccion', '42 11-23/2 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-produccion', 60000) $cron$);
select cron.schedule('mesa-chica-sistemas',   '47 11-23/2 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-sistemas', 60000) $cron$);

insert into public.agent_memory (agente, clave, hecho, fuente, confianza, origen, creado, vence)
values (
  'produccion', 'produccion:carrozados-pendiente',
  'Proceso de carrozados (Imperpur, planchas de poliuretano para cajas): todavía NO está descripto; Felipe lo va a explicar. No suponer cómo es: preguntar.',
  'Felipe, 07/12', 'alta', 'personas', now(), null
)
on conflict (clave) do nothing;
