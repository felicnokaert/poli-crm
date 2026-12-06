-- 06/12 (Felipe: «que los agentes sigan entrenando, no hay límite ni freno»): además de los 16 relojes de Vercel
-- (cada ~90 min), la base dispara el entrenamiento cada 30 minutos (a :00 y :30, sin pisar los de Vercel a :10/:20/:40/:50).
-- entrenamiento-1 = Recibos primero, entrenamiento-2 = Expertos primero (cronNumber par/impar). Topes en dólares en
-- crm_system_status 'ai-training' (no se tocan acá). Se puede correr dos veces.
do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname in ('entrenamiento-a', 'entrenamiento-b');
end $$;
select cron.schedule('entrenamiento-a', '0 * * * *',  $cron$ select public.crm_call_cron('entrenamiento-1', 60000) $cron$);
select cron.schedule('entrenamiento-b', '30 * * * *', $cron$ select public.crm_call_cron('entrenamiento-2', 60000) $cron$);
