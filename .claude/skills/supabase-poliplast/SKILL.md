---
name: supabase-poliplast
description: Reglas para trabajar con la base de datos de Poliplast App en Supabase (proyecto «Poliplast App», ref nghwmtccpovrdtzvllwe, organización Poliplast, plan Pro). Usala SIEMPRE que vayas a crear o cambiar tablas, políticas RLS, funciones, migraciones, buckets de Storage, consultas pesadas desde la app, o a mover datos de Recibos/Conteo, aunque el pedido no diga «Supabase». También cuando algo está lento o alguien ve datos que no debería.
---

# Supabase en Poliplast App

Una sola base para todo: el CRM en el esquema `public`, y Recibos y Conteo en sus esquemas `recibos` y `conteo` (mudanza de diciembre 2026). La usan comerciales, administración y el depósito al mismo tiempo, así que un error acá se nota en toda la empresa.

## Antes de tocar
- Mirá la estructura actual (`list_tables`, `pg_policies`) antes de crear algo: muchas tablas ya existen (`ml_*`, `shopify_*`, `contabilium_*`, `entregas_*`, `purchase_*`).
- DDL siempre con migración (`apply_migration`) y el mismo SQL guardado en `supabase/migrations/AAAAMMDD_nombre.sql`. Que se pueda correr dos veces (`if not exists`, políticas dentro de `do $$ … pg_policies …`).
- `DELETE`, `DROP`, `TRUNCATE` o cambiar datos reales: con OK de Felipe. Preferí desactivar o marcar antes que borrar.
- Sentencias cortas y en ASCII en `execute_sql`: los textos largos o con acentos dan timeout.

## Seguridad (RLS)
- Toda tabla nueva lleva RLS y políticas explícitas.
- Envolvé las funciones de permiso para que se evalúen una vez por consulta y no por fila: `(select is_poliplast_crm_user())`, `(select auth.uid())`. Sin eso, una página de 1000 filas pasó de 30 ms a 700 ms.
- Para comparar contra un arreglo: `channel = any ((select user_allowed_channels())::text[])`. Sin el cast, Postgres lo toma como subconsulta y falla.
- Las vistas nuevas van con `security_invoker = true`.
- Ocultar un menú no protege nada: si un dato es delicado (costos, facturación, compras), la política de la tabla tiene que frenarlo.
- `expedicion@` es una cuenta compartida del depósito: nunca le des lectura de facturación, costos ni compras, y nunca entregues su sesión al navegador de otra app.
- Las claves (`service_role`, contraseñas) nunca van al chat ni al repositorio.

## Velocidad
- Desde el navegador no bajes tablas enteras: pedí totales calculados en la base (funciones `rpc` o vistas), filtrá por fecha y paginá en paralelo. PostgREST devuelve como máximo 1000 filas por pedido.
- Al leer Supabase en el navegador usá `try/await`, no `.catch()` sobre el builder.
- Índice para cada filtro u orden frecuente (por ejemplo `synced_at`, `fecha`, `company`).

## Esquemas recibos y conteo
- Sus funciones fijan `search_path` a su esquema para no leer por error una tabla del CRM con el mismo nombre.
- Para que la app los vea, el esquema tiene que estar expuesto en la API y el cliente creado con `db: { schema: 'recibos' }` (o `conteo`).
- Los triggers de Conteo que escriben en la planilla de Google se activan recién cuando la app de conteo usa esta base; si no, se duplican las entradas.

## Costos
El plan Pro incluye un proyecto chico. Cada proyecto extra suma unos 10 USD por mes. No crees ni transfieras proyectos: todo va adentro de «Poliplast App» como esquema.
