# Seguridad y estabilidad · revisión del 10-11/12/2026

## Medido
- Supabase (plan Pro, compute Micro: 1 GB, 60 conexiones, hoy ~21 en uso). Base 188 MB.
- Errores de Vercel en 7 días: 9 cortes de 60 s en /api/admin-users (en 50 días), 3 «ml-answer 403», 1 falla del mantenimiento nocturno (4/12). Nada que se vea como caída para los usuarios.
- Crons de la base (7 días): 0 fallas salvo 2 de tiempo-real; el más largo, recibos-facturas-desde-crm, 39 s una vez (prom. 1 s).
- Consultas más pesadas: guardar el espacio de trabajo (workspace_states, prom. 2 s, hasta 7,8 s; el de Felipe pesa 3,7 MB) y listas de comprobantes (0,1 a 1,5 s; con tiempo límite de 8 s por consulta).
- La app NO depende de Contabilium en vivo: lee su propia copia. Si Contabilium se traba a principio de mes, solo se atrasa la copia.
- Vercel en plan gratis (Hobby): 4 h de CPU por mes; al 100 % pausa la app. Medido por la app al 10/12: ~20 min de CPU y 5,5 h de reloj en 10 días con pocos usuarios; con 25 personas se multiplica.

## Seguridad
- Sin tablas abiertas sin sesión. Las únicas políticas «para todos» son de competidores (solo lectura con sesión).
- El esquema conteo no está expuesto por la API (pgrst.db_schemas = public, graphql_public, recibos).
- Las 6 vistas públicas respetan los permisos de cada tabla (security_invoker).
- Rutas del servidor: todas piden sesión corporativa, clave propia (etiquetas, entregas, MAS TIN, tareas) o token de cron.
- Ajustes en 20261211_seguridad_ajustes.sql (sin aplicar): función de disparador y vistas sin acceso anónimo, search_path fijo.

## Necesita a Felipe
1. Vercel Pro (US$ 20/mes): saca el tope de 4 h de CPU que pausa la app y el plan gratis no permite uso comercial.
2. Supabase compute Micro → Small (aprox. US$ 5 más por mes, verificar en el panel): más memoria y CPU estable para 25 personas.
3. Supabase → Authentication → «Leaked password protection» (incluido en Pro).
4. Monitor externo gratis (UptimeRobot o similar) a https://app.grupopoliplast.com.ar/api/health cada 5 min con aviso a felipe@.
5. Borrar tablas de respaldo viejas (clients_backup_20261007, tasks_backup_20261006, workspace_states_backup_20261202, rrhh_borrados_20261206) después del lanzamiento.
