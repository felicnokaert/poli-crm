-- 7/12 (Felipe): el fichero adentro de la app (Depósito → Fichar). Cada persona se registra de nuevo: nombre, PIN
-- (scrypt + sal) y la cara como 128 números (nunca fotos), con consentimiento. La tabla la lee y escribe SOLO el
-- servidor (lib/fichar.mjs): RLS activa y ninguna política, así ninguna cuenta la puede leer desde el navegador.
-- Las fichadas van a equipo_fichajes (la misma que copia la planilla) con origen 'app'.

create table if not exists public.fichero_personas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  nombre_clave text not null,
  usuario_id text not null,
  pin_hash text not null,
  pin_salt text not null,
  rostro jsonb not null,
  consentimiento_at timestamptz not null,
  deposito text not null default '',
  activo boolean not null default true,
  intentos integer not null default 0,
  bloqueado_hasta timestamptz,
  ultima_marca_at timestamptz,
  registrado_por text not null default '',
  baja_at timestamptz,
  baja_por text,
  created_at timestamptz not null default now()
);

create unique index if not exists fichero_personas_activa_usuario on public.fichero_personas (usuario_id) where activo;
create unique index if not exists fichero_personas_activa_nombre on public.fichero_personas (nombre_clave) where activo;

alter table public.fichero_personas enable row level security;
revoke all on public.fichero_personas from anon, authenticated;

alter table public.equipo_fichajes add column if not exists origen text not null default 'planilla';
