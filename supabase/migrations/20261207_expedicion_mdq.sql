-- 7/12 (Felipe): segunda cuenta de Expedición para Mar del Plata (expedicion2@). Los permisos de la base dejaban afuera
-- a Expedición comparando con UN mail fijo (expedicion@); la cuenta nueva pasaba como «oficina» (facturas, saldos…).
-- Una función reconoce las dos y cada permiso la usa (mismo texto, solo cambia la comparación). Idempotente.
create or replace function public.is_expedicion_email(p_email text)
returns boolean language sql immutable as $$
  select lower(coalesce(p_email, '')) in ('expedicion@grupopoliplast.com.ar', 'expedicion2@grupopoliplast.com.ar');
$$;

do $$
declare
  f record;
  def text;
  nuevo text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prokind = 'f' and n.nspname in ('public', 'recibos') and p.prosrc like '%expedicion@grupopoliplast.com.ar%'
      and p.proname not in ('entregas_cambiar_estado_expedicion', 'is_expedicion_email')
  loop
    def := pg_get_functiondef(f.oid);
    nuevo := def;
    nuevo := replace(nuevo, 'lower(coalesce(auth.jwt() ->> ''email'', '''')) <> ''expedicion@grupopoliplast.com.ar''', 'not public.is_expedicion_email(auth.jwt() ->> ''email'')');
    nuevo := replace(nuevo, 'lower(coalesce(auth.jwt() ->> ''email'', '''')) = ''expedicion@grupopoliplast.com.ar''', 'public.is_expedicion_email(auth.jwt() ->> ''email'')');
    nuevo := replace(nuevo, 'lower(r.email) <> ''expedicion@grupopoliplast.com.ar''', 'not public.is_expedicion_email(r.email)');
    nuevo := replace(nuevo, 'lower(m.email) <> ''expedicion@grupopoliplast.com.ar''', 'not public.is_expedicion_email(m.email)');
    nuevo := replace(nuevo, 'mail = ''expedicion@grupopoliplast.com.ar''', 'public.is_expedicion_email(mail)');
    if nuevo = def then raise exception 'Sin reemplazo en %', f.oid::regprocedure; end if;
    if nuevo like '%''expedicion@grupopoliplast.com.ar''%' then raise exception 'Queda una comparación fija en %', f.oid::regprocedure; end if;
    execute nuevo;
  end loop;
end $$;
