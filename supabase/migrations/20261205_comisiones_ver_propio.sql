-- 5/12 (testeo de Felipe, aprobado: «que el comercial vea SU propia línea de Comisiones sin ver la de los demás»).
-- ESCRITA SIN APLICAR: aplicarla con OK de Felipe.
--
-- Ventas → Mis ventas → «Mi comisión» lee comision_esquemas / comision_liquidaciones / comision_lineas con la sesión de la
-- persona. La RLS (20261203_comisiones.sql) ya deja que cada uno lea SOLO lo suyo si su esquema tiene ver_propio = true;
-- nunca la de otro. Hoy ver_propio está apagado por defecto, así que a los comerciales les sale «todavía no está
-- habilitada». Esto lo prende para los esquemas por ventas de cuentas de la empresa y cambia el valor por defecto.
-- Gerencia lo puede seguir apagando por persona (Gerencia → Comisiones → Esquemas → «Que la persona vea su propia
-- liquidación»). Se puede correr dos veces. No toca montos ni liquidaciones.

do $$ begin
  if to_regclass('public.comision_esquemas') is null then
    raise notice 'comision_esquemas no existe todavía: aplicar antes 20261203_comisiones.sql';
    return;
  end if;
  alter table public.comision_esquemas alter column ver_propio set default true;
  update public.comision_esquemas
     set ver_propio = true, updated_at = now(), updated_by = 'migracion 20261205 (ver lo propio)'
   where tipo = 'ventas' and not ver_propio and lower(persona) like '%@grupopoliplast.com.ar';
end $$;
