-- 03/12 Cobros dentro de la app (Felipe: «todo lo de PoliRecibos implementado en la app»). ESCRITA, SIN APLICAR: aplicarla con OK de Felipe.
-- Sin esta migración la pantalla funciona igual; solo no puede GUARDAR:
--   * el criterio de diferencia de cambio de cada cliente (se usa el normal: dólar del día que se acredita, tolerancia USD 3);
--   * qué comprobantes de MASTIN ya se liquidaron en una orden de pago (la orden se arma y se copia igual).
-- Se puede correr dos veces.

-- Criterio por cliente para la diferencia de cambio de cheques y e-cheqs largos.
alter table recibos.clientes add column if not exists criterio_cambio text;
alter table recibos.clientes add column if not exists tolerancia_usd numeric(12,2);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'clientes_criterio_cambio_check' and conrelid = 'recibos.clientes'::regclass) then
    alter table recibos.clientes add constraint clientes_criterio_cambio_check check (criterio_cambio is null or criterio_cambio in ('acreditacion','factura','pago'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'clientes_tolerancia_usd_check' and conrelid = 'recibos.clientes'::regclass) then
    alter table recibos.clientes add constraint clientes_tolerancia_usd_check check (tolerancia_usd is null or (tolerancia_usd >= 0 and tolerancia_usd <= 100));
  end if;
end $$;

-- Liquidaciones a terceros (orden de pago de MASTIN con los comprobantes que entraron a sus cuentas).
create table if not exists recibos.liquidaciones_terceros (
  id uuid primary key default gen_random_uuid(),
  tercero text not null check (tercero in ('MASTIN','SERCOB')),
  numero text,
  fecha date not null default (now() at time zone 'America/Argentina/Buenos_Aires')::date,
  total numeric(16,2) not null default 0,
  cantidad integer not null default 0,
  nota text,
  creado_por uuid,
  created_at timestamptz not null default now()
);
alter table recibos.liquidaciones_terceros enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'recibos' and tablename = 'liquidaciones_terceros' and policyname = 'auth_all_liquidaciones_terceros') then
    create policy auth_all_liquidaciones_terceros on recibos.liquidaciones_terceros for all to authenticated
      using ((select public.recibos_puede())) with check ((select public.recibos_puede()));
  end if;
end $$;
grant select, insert, update, delete on recibos.liquidaciones_terceros to authenticated;

alter table recibos.pagos add column if not exists tercero_liquidacion_id uuid references recibos.liquidaciones_terceros(id) on delete set null;
create index if not exists pagos_tercero_liquidacion_idx on recibos.pagos (tercero_liquidacion_id) where tercero_liquidacion_id is not null;
