-- Mesa chica: Imaginación e ideas (07/12, Felipe: «necesito en mi mesa un ingeniero de imaginación e ideas, que siempre
-- esté al día con las tendencias y sepa qué podemos implementar, automatizar, mejorar»).
-- ESCRITA SIN APLICAR: la aplica Felipe / el orquestador. Se puede correr varias veces.
--  - Reloj nuevo, 2 veces por día de lunes a sábado (10:52 y 16:52 ART) para ahorrar crédito: minuto 52, libre
--    (los otros: lider 2, ventas 7, cobranzas 12, compras 17, coach 22, marketing 27, tesorero 32, rrhh 37,
--    produccion 42, sistemas 47; la reunión es 23:50 UTC).
--  - Memoria inicial: no navega la web; lo que no sale de nuestros datos va marcado «tendencia general, verificar».
-- Sin la migración no se rompe nada: el área se puede correr a mano desde la Mesa chica («Correr ahora»).

do $$
begin
  if exists (select 1 from cron.job where jobname = 'mesa-chica-ideas') then
    perform cron.unschedule('mesa-chica-ideas');
  end if;
end $$;

select cron.schedule('mesa-chica-ideas', '52 13,19 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-ideas', 60000) $cron$);

insert into public.agent_memory (agente, clave, hecho, fuente, confianza, origen, creado, vence)
values (
  'ideas', 'ideas:sin-web',
  'El área no navega la web: las tendencias salen de Mercado Libre (búsquedas y preguntas) y de la mesa; lo general se marca «tendencia general, verificar». Cada idea trae un experimento de 1 semana, su costo y cómo se mide.',
  'Felipe, 07/12', 'alta', 'personas', now(), null
)
on conflict (clave) do nothing;
