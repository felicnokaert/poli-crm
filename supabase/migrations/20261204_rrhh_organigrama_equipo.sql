-- RRHH · organigrama (4/12, Felipe): cómo se ve el equipo de cada jefe en el organigrama vertical.
-- null = automático (los que no tienen gente a cargo van en pila), 'fila' = todos al lado, 'columna' = uno debajo del otro.
-- Sin esta columna la app guarda la preferencia solo en el navegador de quien la elige (localStorage).
-- El orden entre compañeros ya se guarda en rrhh_legajos.orden. ESCRITA SIN APLICAR: se aplica con el OK de Felipe.
alter table public.rrhh_legajos add column if not exists org_equipo text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rrhh_legajos_org_equipo_check') then
    alter table public.rrhh_legajos add constraint rrhh_legajos_org_equipo_check check (org_equipo is null or org_equipo in ('fila', 'columna'));
  end if;
end $$;
