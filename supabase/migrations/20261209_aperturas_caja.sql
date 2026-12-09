-- 09/12 (Felipe): «Abrir caja». La caja abre con lo que se contó al cerrar el día anterior (recibos.cierres_caja); al abrir
-- se cuenta y, si no coincide, la app avisa «diferencia con el cierre anterior: posible error de caja o de conteo».
-- Esta tabla guarda cada apertura (una por caja y día; si se vuelve a abrir, se reemplaza). Sin la tabla la app compara
-- igual y avisa que la apertura no quedó guardada.
-- Quién: lo mismo que el cierre. Ven las aperturas quienes ven la caja (recibos.cajas_visibles) y las registran quienes
-- la pueden mover (recibos.cajas_movibles) o tienen Cobros completo (recibos_puede). Sin borrado (queda la historia).

create table if not exists recibos.aperturas_caja (
  id uuid primary key default gen_random_uuid(),
  caja_id uuid not null references recibos.cajas(id),
  fecha date not null,
  contado numeric(14, 2) not null,
  cierre_anterior numeric(14, 2),
  cierre_anterior_fecha date,
  diferencia numeric(14, 2) not null default 0,
  billetes jsonb,
  nota text check (nota is null or length(nota) <= 300),
  abierta_por uuid,
  abierta_por_nombre text check (abierta_por_nombre is null or length(abierta_por_nombre) <= 120),
  created_at timestamptz not null default now(),
  unique (caja_id, fecha)
);

alter table recibos.aperturas_caja enable row level security;
grant select, insert, update on recibos.aperturas_caja to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'aperturas_caja' and policyname = 'aperturas_caja_ver') then
    create policy aperturas_caja_ver on recibos.aperturas_caja for select to authenticated
      using ((select public.recibos_puede()) or caja_id = any ((select recibos.cajas_visibles())::uuid[]));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'aperturas_caja' and policyname = 'aperturas_caja_alta') then
    create policy aperturas_caja_alta on recibos.aperturas_caja for insert to authenticated
      with check ((select public.recibos_puede()) or caja_id = any ((select recibos.cajas_movibles())::uuid[]));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'aperturas_caja' and policyname = 'aperturas_caja_cambio') then
    create policy aperturas_caja_cambio on recibos.aperturas_caja for update to authenticated
      using ((select public.recibos_puede()) or caja_id = any ((select recibos.cajas_movibles())::uuid[]))
      with check ((select public.recibos_puede()) or caja_id = any ((select recibos.cajas_movibles())::uuid[]));
  end if;
end $$;

create index if not exists aperturas_caja_fecha on recibos.aperturas_caja (fecha);
