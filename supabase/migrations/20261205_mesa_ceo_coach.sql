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
