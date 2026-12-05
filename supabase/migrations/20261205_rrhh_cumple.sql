-- 5/12 (Felipe): fecha de nacimiento en el legajo (cumpleaños). Solo una columna nueva.
alter table public.rrhh_legajos add column if not exists fecha_nacimiento date;
