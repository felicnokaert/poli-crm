-- 03/12 (Felipe: «Karen tiene licencia por maternidad + vacaciones, así que tenés que sumar licencias en RRHH»).
-- Licencias del personal: maternidad, nacimiento, matrimonio, fallecimiento, examen, enfermedad, ART, excedencia, sin goce.
-- ESCRITA SIN APLICAR: aplicarla con OK de Felipe y DESPUÉS de 20261203_rrhh.sql (usa rrhh_legajos y puede_ver_rrhh()).
-- BORRADOR A VALIDAR CON EL CONTADOR: los días que sugiere la app salen de la LCT (arts. 158, 177, 183 y 208) y la
-- Ley 24.557 (src/rrhh-licencias.mjs); el convenio del plástico (CCT 797/22) puede dar más. Acá no se fija ningún tope:
-- los días se guardan como se cargan.
-- Misma regla que rrhh_vacaciones: la ven y la escriben solo Felipe y los lectores de RRHH (puede_ver_rrhh()).
-- Sin políticas de borrado: una licencia se cancela o se rechaza. Se puede correr dos veces.

create table if not exists public.rrhh_licencias (
  id uuid primary key default gen_random_uuid(),
  legajo_id text not null references public.rrhh_legajos(id) on delete cascade,
  tipo text not null check (tipo in ('maternidad', 'nacimiento', 'matrimonio', 'fallecimiento', 'fallecimiento_hermano', 'examen',
    'enfermedad', 'accidente', 'excedencia', 'sin_goce', 'otra')),
  desde date not null,
  hasta date,                                  -- null = todavía sin fecha de fin (enfermedad, ART, sin goce)
  dias numeric,                                -- días corridos cargados (la app los sugiere; se pueden cambiar)
  con_goce boolean not null default true,      -- maternidad: la paga ANSES; ART: empleador 10 días y después la ART
  estado text not null default 'pedida' check (estado in ('pedida', 'aprobada', 'rechazada', 'cancelada')),
  detalle jsonb not null default '{}'::jsonb,  -- {fpp, dias_pre, cargas, meses}: datos con los que se calculó
  nota text,
  certificado text,                            -- dónde está el certificado (ruta o link); el lugar privado para archivos todavía NO existe
  created_at timestamptz not null default now(),
  created_by text,
  resuelto_por text,
  resuelto_at timestamptz,
  check (hasta is null or hasta >= desde)
);
create index if not exists rrhh_licencias_legajo on public.rrhh_licencias (legajo_id, desde desc);
create index if not exists rrhh_licencias_fechas on public.rrhh_licencias (desde, hasta);

alter table public.rrhh_licencias enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rrhh_licencias' and policyname = 'rrhh_licencias_rrhh_lee') then
    create policy rrhh_licencias_rrhh_lee on public.rrhh_licencias for select to authenticated using ((select public.puede_ver_rrhh()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rrhh_licencias' and policyname = 'rrhh_licencias_rrhh_alta') then
    create policy rrhh_licencias_rrhh_alta on public.rrhh_licencias for insert to authenticated with check ((select public.puede_ver_rrhh()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rrhh_licencias' and policyname = 'rrhh_licencias_rrhh_cambia') then
    create policy rrhh_licencias_rrhh_cambia on public.rrhh_licencias for update to authenticated using ((select public.puede_ver_rrhh())) with check ((select public.puede_ver_rrhh()));
  end if;
end $$;

revoke all on public.rrhh_licencias from anon;
revoke delete, truncate on public.rrhh_licencias from authenticated;
