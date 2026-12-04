-- 04/12 (Felipe): legajo con razón social del empleador, domicilio real y localidad. Solo columnas nuevas (no borra nada).
-- La ropa de trabajo (prenda, talle y bordado por pieza) va dentro de talles.equipo (jsonb que ya existe).
alter table public.rrhh_legajos add column if not exists razon_social text;
alter table public.rrhh_legajos add column if not exists domicilio text;
alter table public.rrhh_legajos add column if not exists localidad text;
