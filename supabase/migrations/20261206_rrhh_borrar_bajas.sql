-- 6/12 (Felipe: «todos los de la captura, borralos, y ya»): se borraron los 11 legajos dados de baja (con sus
-- vacaciones, saldos y licencias, que caen en cascada). APLICADA el 6/12. Respaldo completo en
-- public.rrhh_borrados_20261206 (tabla, fila jsonb; RLS sin políticas = solo el servidor). Para volver uno atrás:
-- insert into rrhh_legajos select * from jsonb_populate_record(null::rrhh_legajos, fila) from rrhh_borrados_20261206 where tabla='rrhh_legajos' and fila->>'id'='<id>';
create table if not exists public.rrhh_borrados_20261206 (tabla text not null, fila jsonb not null, borrado_at timestamptz default now());
alter table public.rrhh_borrados_20261206 enable row level security;
-- (los insert de respaldo y el delete se corrieron una sola vez; ver la descripción arriba)
