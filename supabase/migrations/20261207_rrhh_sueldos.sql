-- 07/12 (Felipe): RRHH → Sueldos. Los sueldos se estiman solos (escala del CCT 797/22 por categoría: remunerativo y no
-- remunerativo, paritarias acumuladas por mes, antigüedad, ajuste por el último recibo y cargas del empleador) y la
-- proyección de caja de Tesorería resta el TOTAL por empresa el primer día hábil de cada mes.
-- ESCRITA SIN APLICAR: aplicarla con OK de Felipe.
-- Datos MUY sensibles: los lee y escribe solo quien puede_ver_rrhh() (Felipe y los lectores de RRHH). El servidor
-- (clave de servicio, lib/rrhh-sueldos.mjs) los lee para pasar a la proyección SOLO totales por empresa; nunca por persona.
-- Sin políticas de borrado (se cambian los montos; una persona que se va queda en baja en su legajo).
-- Se puede correr dos veces (if not exists, políticas dentro de do-blocks).

-- Configuración (una fila 'principal'): escala [{categoria, remunerativo, noRemunerativo}], escalaDesde 'AAAA-MM',
-- paritarias [{mes 'AAAA-MM', pct, aplica ambos|remunerativo|no_remunerativo, nota}], cargasPct, aportesPct,
-- antiguedadPct (por año, sobre lo remunerativo) y sac (aguinaldo sí/no). La valida src/rrhh-sueldos.mjs cleanConfig.
create table if not exists public.rrhh_sueldos_config (
  id text primary key default 'principal',
  datos jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Datos de sueldo de cada persona: categoría del convenio, sueldo a mano si está fuera de convenio, y el último
-- bruto / neto cobrado (para ajustar lo estimado) con su período.
create table if not exists public.rrhh_sueldo_legajo (
  legajo_id text primary key references public.rrhh_legajos(id) on delete cascade,
  categoria text,
  remunerativo_manual numeric check (remunerativo_manual is null or remunerativo_manual >= 0),
  no_remunerativo_manual numeric check (no_remunerativo_manual is null or no_remunerativo_manual >= 0),
  ultimo_bruto numeric check (ultimo_bruto is null or ultimo_bruto >= 0),
  ultimo_neto numeric check (ultimo_neto is null or ultimo_neto >= 0),
  ultimo_periodo text check (ultimo_periodo is null or ultimo_periodo = '' or ultimo_periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  nota text,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.rrhh_sueldos_config enable row level security;
alter table public.rrhh_sueldo_legajo enable row level security;

do $$
declare t text;
begin
  foreach t in array array['rrhh_sueldos_config', 'rrhh_sueldo_legajo'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_rrhh_lee') then
      execute format('create policy %I on public.%I for select to authenticated using ((select public.puede_ver_rrhh()))', t || '_rrhh_lee', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_rrhh_alta') then
      execute format('create policy %I on public.%I for insert to authenticated with check ((select public.puede_ver_rrhh()))', t || '_rrhh_alta', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = t || '_rrhh_cambia') then
      execute format('create policy %I on public.%I for update to authenticated using ((select public.puede_ver_rrhh())) with check ((select public.puede_ver_rrhh()))', t || '_rrhh_cambia', t);
    end if;
  end loop;
end $$;

revoke all on public.rrhh_sueldos_config, public.rrhh_sueldo_legajo from anon;
revoke delete, truncate on public.rrhh_sueldos_config, public.rrhh_sueldo_legajo from authenticated;
