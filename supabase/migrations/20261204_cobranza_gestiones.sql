-- 04/12 Cobranzas con tono que sube (pedido de Felipe): registro de reclamos, respuestas, prórrogas y autorizaciones de
-- salida por cliente (empresa + ficha de Contabilium). ESCRITA SIN APLICAR: la aplica el orquestador con OK de Felipe.
-- Sin esta tabla la app lo dice («Falta activar el registro de reclamos») y sigue mostrando los deudores como antes.
--
-- Lee y escribe el equipo de oficina (is_poliplast_oficina(): todo el equipo menos expedicion@). Expedición nunca ve
-- deudas: la vista cobranza_frenos tampoco la ve. Borrar solo administradores. Se puede correr dos veces.

create table if not exists public.cobranza_gestiones (
  id uuid primary key default gen_random_uuid(),
  company text not null,                       -- POLIPLAST, COMARG, FOAMFACTORY, POLIOCHO…
  cliente_id text not null,                    -- ficha de Contabilium (IDCliente)
  cliente text not null default '',
  cuit text,                                   -- solo números, para cruzar con Entregas y Mostrador
  tipo text not null check (tipo in ('reclamo', 'prorroga', 'autoriza_salida')),
  created_at timestamptz not null default now(),
  created_by text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  created_by_name text,
  -- Reclamo
  canal text check (canal is null or canal in ('whatsapp', 'mail', 'llamada', 'otro')),
  nivel smallint check (nivel is null or nivel between 1 and 4),
  comprobantes jsonb not null default '[]'::jsonb,  -- [{tipo, numero, fecha, pendiente, moneda}]
  respuesta_tipo text check (respuesta_tipo is null or respuesta_tipo in ('promete_fecha', 'pide_prorroga', 'no_responde', 'disputa', 'pago', 'sin_respuesta')),
  respuesta text,
  fecha_prometida date,
  forma_pago text check (forma_pago is null or forma_pago in ('transferencia', 'cheque', 'efectivo', 'otro')),
  cheque_fecha date,                           -- fecha de pago del cheque prometido (tiene que ser ≤ 30 días de la factura)
  -- Prórroga / autorización de salida de mercadería
  hasta date,
  motivo text,
  fidelizado boolean not null default false,
  updated_at timestamptz,
  updated_by text,
  constraint cobranza_gestiones_hasta check (tipo = 'reclamo' or hasta is not null)
);

create index if not exists cobranza_gestiones_cliente on public.cobranza_gestiones (company, cliente_id, created_at desc);
create index if not exists cobranza_gestiones_cuit on public.cobranza_gestiones (cuit) where cuit is not null;

alter table public.cobranza_gestiones enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cobranza_gestiones' and policyname = 'cobranza_gestiones_leer') then
    create policy cobranza_gestiones_leer on public.cobranza_gestiones for select to authenticated
      using ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cobranza_gestiones' and policyname = 'cobranza_gestiones_cargar') then
    create policy cobranza_gestiones_cargar on public.cobranza_gestiones for insert to authenticated
      with check ((select public.is_poliplast_oficina()) and created_by = lower(coalesce((select auth.jwt()) ->> 'email', '')));
  end if;
  -- Anotar la respuesta del cliente después (la puede anotar cualquiera de la oficina; queda updated_by).
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cobranza_gestiones' and policyname = 'cobranza_gestiones_respuesta') then
    create policy cobranza_gestiones_respuesta on public.cobranza_gestiones for update to authenticated
      using ((select public.is_poliplast_oficina()))
      with check ((select public.is_poliplast_oficina()) and updated_by = lower(coalesce((select auth.jwt()) ->> 'email', '')));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cobranza_gestiones' and policyname = 'cobranza_gestiones_borrar') then
    create policy cobranza_gestiones_borrar on public.cobranza_gestiones for delete to authenticated
      using ((select public.is_poliplast_crm_admin()));
  end if;
end $$;

-- Quién no puede cambiar el autor ni el cliente al anotar la respuesta.
create or replace function public.cobranza_gestiones_fijos()
returns trigger language plpgsql set search_path = public as $$
begin
  new.id := old.id; new.company := old.company; new.cliente_id := old.cliente_id; new.tipo := old.tipo;
  new.created_at := old.created_at; new.created_by := old.created_by; new.created_by_name := old.created_by_name;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists cobranza_gestiones_fijos on public.cobranza_gestiones;
create trigger cobranza_gestiones_fijos before update on public.cobranza_gestiones
  for each row execute function public.cobranza_gestiones_fijos();

-- Mercadería frenada (para Entregas y Mostrador, que no calculan saldos): clientes cuyo ÚLTIMO reclamo fue de nivel 4
-- («mercadería frenada hasta pagar»), hecho en los últimos 30 días, sin respuesta «pagó» y sin prórroga ni autorización
-- de salida vigente posterior. Solo avisa: hoy no bloquea nada. security_invoker: respeta la RLS de la tabla (expedición
-- no ve nada).
create or replace view public.cobranza_frenos with (security_invoker = true) as
with ultimo as (
  select distinct on (company, cliente_id) *
  from public.cobranza_gestiones
  where tipo = 'reclamo'
  order by company, cliente_id, created_at desc
), hoy as (select (now() at time zone 'America/Argentina/Buenos_Aires')::date as d)
select u.company, u.cliente_id, u.cliente, u.cuit, u.created_at as frenado_at, u.created_by_name as frenado_por, u.comprobantes
from ultimo u, hoy
where u.nivel = 4
  and coalesce(u.respuesta_tipo, '') <> 'pago'
  and u.created_at > now() - interval '30 days'
  and not exists (
    select 1 from public.cobranza_gestiones g
    where g.company = u.company and g.cliente_id = u.cliente_id
      and g.tipo in ('prorroga', 'autoriza_salida') and g.hasta >= hoy.d
  );

grant select on public.cobranza_frenos to authenticated;
