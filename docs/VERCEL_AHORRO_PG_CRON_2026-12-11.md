# Relojes de pg_cron: propuesta para gastar menos Vercel (11/12)

Felipe pasó a Vercel Pro (US$ 20/mes de uso incluido). Estos cambios son SOLO propuesta: no se aplicaron.
Cada `crm_call_cron` / `net.http_get` a `/api/admin-users?cron=…` es una función de Vercel que corre.
Medido en `crm_system_status` `integration:*` el 11/12 (segundos por corrida).

| Reloj | Hoy | Segundos | Llamadas/día hoy | Propuesta | Llamadas/día después | Ahorro estimado |
|---|---|---|---|---|---|---|
| `ml-ventas-1` a `-6` | cada 2 h de 11 a 23 UTC | 2–5 s | 42 | cada 3 h (11, 14, 17, 20, 23) | 30 | 12 llamadas, ~1 min/día |
| `alertas` | cada hora de 10 a 23 UTC | 13 s | 14 | cada 2 h (10:50 a 22:50) | 7 | 7 llamadas, ~1,5 min/día |
| `ml-mercado` (competencia + tendencias) | cada 4 h (11:45, 15:45, 19:45, 23:45) | 31 s | 4 | 2 por día (11:45 y 19:45) | 2 | ~1 min/día |
| `contabilium-stock` | cada 3 h lun–sáb (y además 6 crons de Vercel por día) | 50 s | 5 + 6 | sin cambio: desde esta tanda, si las 4 empresas se leyeron hace menos de 90 min la vuelta termina al instante | — | las vueltas repetidas pasan de ~50 s a ~1 s |
| `entrenamiento-a` | cada 4 h | 17 s | 6 | sin cambio (lo frena el tope de US$) | — | — |
| `contabilium-reciente` | cada 15 min lun–sáb 10–23 UTC | 18 s | 56 | sin cambio (es lo que mantiene «casi en tiempo real» la facturación) | — | — |
| `fichero` | cada 30 min lun–sáb 9–23 UTC | 8 s | 30 | de 10 a 22 UTC (7 a 19 ART, el horario del depósito) | 26 | 4 llamadas/día |

Los de solo SQL (`mastin-vincular`, `clientes-compras`, `recibos-facturas-desde-crm`, `ml-notifications-cleanup`) no
llaman a Vercel: no se tocan. `tiempo-real` solo llama si hay avisos pendientes: tampoco.

## SQL para aplicar (con OK de Felipe)

```sql
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-1'), schedule := '2 11-23/3 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-2'), schedule := '7 11-23/3 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-3'), schedule := '12 11-23/3 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-4'), schedule := '17 11-23/3 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-5'), schedule := '22 11-23/3 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-6'), schedule := '27 11-23/3 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'alertas'), schedule := '50 10-22/2 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-mercado'), schedule := '45 11,19 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'fichero'), schedule := '*/30 10-22 * * 1-6');
```

Para volver atrás:

```sql
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-1'), schedule := '2 11-23/2 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-2'), schedule := '7 11-23/2 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-3'), schedule := '12 11-23/2 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-4'), schedule := '17 11-23/2 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-5'), schedule := '22 11-23/2 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-ventas-6'), schedule := '27 11-23/2 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'alertas'), schedule := '50 10-23 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'ml-mercado'), schedule := '45 11-23/4 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'fichero'), schedule := '*/30 9-23 * * 1-6');
```

## Para más adelante (no urgente)

- Stock de Contabilium corre por dos relojes (pg_cron cada 3 h y 6 crons de Vercel por día en `vercel.json`). Con la
  regla nueva de 90 min no se pisa ni gasta, pero se podrían sacar `contabilium-stock-1` a `-6` de `vercel.json`
  (no se tocó ahora porque otro chat estaba cambiando `vercel.json`).
- El fichero se lee de Google Sheets cada 30 min aunque nadie fiche (fines de semana, feriados): podría salir enseguida
  si la planilla no cambió (comparar la última fila).
