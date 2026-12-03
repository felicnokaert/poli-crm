-- 03/12 (Diego, por el chat de Poliplast App): «Zonas del depósito» editables. Por depósito (vd = Villa Domínico,
-- mdq = Mar del Plata) la lista de zonas: [{codigo, nombre, descripcion, color, orden, activa, pasillos: ['1'..], niveles}].
-- La ubicación de cada SKU sigue en la base de conteo (etq_config.ubicaciones); acá solo la lista para elegir.
-- La lee todo el equipo del CRM; la escriben administradores y Jefe de depósito (puede_editar_deposito_layout).
-- Semilla: Villa Domínico A, B, C, D, E, P con pasillos 1 a 5; Mar del Plata arranca vacío. No borra nada.
create table if not exists public.deposito_zonas (
  deposito text primary key check (deposito in ('vd', 'mdq')),
  zonas jsonb not null default '[]'::jsonb check (jsonb_typeof(zonas) = 'array'),
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.deposito_zonas enable row level security;

drop policy if exists deposito_zonas_select on public.deposito_zonas;
create policy deposito_zonas_select on public.deposito_zonas for select to authenticated
  using ((select public.is_poliplast_crm_user()));
drop policy if exists deposito_zonas_insert on public.deposito_zonas;
create policy deposito_zonas_insert on public.deposito_zonas for insert to authenticated
  with check ((select public.puede_editar_deposito_layout()));
drop policy if exists deposito_zonas_update on public.deposito_zonas;
create policy deposito_zonas_update on public.deposito_zonas for update to authenticated
  using ((select public.puede_editar_deposito_layout())) with check ((select public.puede_editar_deposito_layout()));
revoke all on public.deposito_zonas from anon;
grant select, insert, update on public.deposito_zonas to authenticated;

insert into public.deposito_zonas (deposito, zonas, updated_by) values
('vd', '[
  {"codigo":"A","nombre":"Zona A","descripcion":"","color":"#2563eb","orden":1,"activa":true,"pasillos":["1","2","3","4","5"],"niveles":0},
  {"codigo":"B","nombre":"Zona B","descripcion":"","color":"#16a34a","orden":2,"activa":true,"pasillos":["1","2","3","4","5"],"niveles":0},
  {"codigo":"C","nombre":"Zona C","descripcion":"","color":"#d97706","orden":3,"activa":true,"pasillos":["1","2","3","4","5"],"niveles":0},
  {"codigo":"D","nombre":"Zona D","descripcion":"","color":"#7c3aed","orden":4,"activa":true,"pasillos":["1","2","3","4","5"],"niveles":0},
  {"codigo":"E","nombre":"Zona E","descripcion":"","color":"#0891b2","orden":5,"activa":true,"pasillos":["1","2","3","4","5"],"niveles":0},
  {"codigo":"P","nombre":"Zona P (losa)","descripcion":"Arriba de la losa","color":"#db2777","orden":6,"activa":true,"pasillos":["1","2","3","4","5"],"niveles":0}
]'::jsonb, 'semilla'),
('mdq', '[]'::jsonb, 'semilla')
on conflict (deposito) do nothing;
