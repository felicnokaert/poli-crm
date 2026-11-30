# Contabilium cada 5 minutos (30/11)

Aplicado: tabla `crm_cron_tokens` (token propio, sin políticas) y extensiones `pg_net` y `pg_cron` en la base del CRM.

Falta (después de publicar el código): programar el reloj.

```sql
select cron.schedule('contabilium-reciente', '*/5 * * * *', $$
  select net.http_get(
    url := 'https://poli-crm.vercel.app/api/admin-users?cron=contabilium-reciente',
    headers := jsonb_build_object('x-cron-token', (select token from public.crm_cron_tokens where name = 'contabilium-reciente')),
    timeout_milliseconds := 60000);
$$);
```

Para apagarlo: `select cron.unschedule('contabilium-reciente');`
