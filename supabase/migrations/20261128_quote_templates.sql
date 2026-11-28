-- Plantillas del cotizador compartidas por todo el equipo (28/11, OK de Felipe).
-- Una plantilla = nombre + productos con cantidades (sin precios: se toman del día al cargarla).
-- Lee todo el equipo; cada uno crea las suyas; borra o cambia quien la creó o un administrador.
create table if not exists public.quote_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  items jsonb not null default '[]'::jsonb,
  created_by uuid not null default auth.uid(),
  created_by_email text not null default coalesce(auth.jwt() ->> 'email', ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.quote_templates enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'quote_templates' and policyname = 'quote_templates_read') then
    create policy quote_templates_read on public.quote_templates for select using (public.is_poliplast_crm_user());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'quote_templates' and policyname = 'quote_templates_insert') then
    create policy quote_templates_insert on public.quote_templates for insert with check (public.is_poliplast_crm_user() and created_by = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'quote_templates' and policyname = 'quote_templates_update') then
    create policy quote_templates_update on public.quote_templates for update using (created_by = (select auth.uid()) or public.is_poliplast_crm_admin()) with check (created_by = (select auth.uid()) or public.is_poliplast_crm_admin());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'quote_templates' and policyname = 'quote_templates_delete') then
    create policy quote_templates_delete on public.quote_templates for delete using (created_by = (select auth.uid()) or public.is_poliplast_crm_admin());
  end if;
end $$;
