-- Mesa chica con CEO y coach (5/12, Felipe: «la reunión de los expertos desde un agente CEO, un gerente general;
-- tesorería, contadores y administrativos juntos; coach para todos»). ESCRITA SIN APLICAR: la aplica Felipe / el orquestador.
--  - 'administracion' quedó dentro de Administración y finanzas (agente 'tesorero'): se saca su reloj.
--  - Entra el Coach del equipo ('coach') en el mismo horario que tenía Administración (minuto 22).
--  - El CEO sigue siendo 'lider' (no cambia el reloj ni los datos guardados).
-- Sin la migración no se rompe nada: mesa-chica-administracion contesta «fusionada» sin gastar y el coach se corre a mano.
-- Se puede correr dos veces.

do $$
begin
  if exists (select 1 from cron.job where jobname = 'mesa-chica-administracion') then
    perform cron.unschedule('mesa-chica-administracion');
  end if;
  if exists (select 1 from cron.job where jobname = 'mesa-chica-coach') then
    perform cron.unschedule('mesa-chica-coach');
  end if;
end $$;

select cron.schedule('mesa-chica-coach', '22 11-23/2 * * 1-6', $cron$ select public.crm_call_cron('mesa-chica-coach', 60000) $cron$);

-- Filtro diario (5/12, noche): lo que proponen las áreas queda 'en_estudio' (no es la lista de pendientes de la gente);
-- el CEO pasa a 'pendiente' como mucho 5 propuestas y 3 preguntas por noche. Sin tabla nueva: un estado más en
-- agent_items. Mientras esta parte no se aplique, el servidor guarda como 'pendiente' (como antes) y no se pierde nada.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.agent_items'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%estado%'
  loop
    execute format('alter table public.agent_items drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.agent_items add constraint agent_items_estado_check
  check (estado in ('pendiente', 'aprobado', 'descartado', 'respondido', 'resuelto', 'en_estudio'));
