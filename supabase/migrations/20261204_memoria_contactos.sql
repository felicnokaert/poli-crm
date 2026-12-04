-- 4/12 (Felipe): MEMORIA de cada cliente y proveedor. Todo lo que se hace con un cliente SUMA solo a su memoria
-- (direcciones de entrega, expresos con su info particular, teléfonos, mails, contactos), sin duplicar, y en la ficha
-- se borra lo que no va (borrado suave con deshacer). Nada de esto se escribe en Contabilium.
-- Además: ficha propia por expreso (sucursales, horarios, contacto, notas) que se edita en un solo lugar.
--
-- SIN APLICAR: la aplica el orquestador con OK de Felipe. Se puede correr varias veces.
-- Sin estas tablas la app funciona como hoy (la memoria no aparece y Entregas completa con el último pedido).
--
-- Permisos:
--   contact_memory: lee y escribe la oficina (is_poliplast_oficina: todo el equipo menos expedicion@). Sin DELETE:
--     borrar = removed_at (deshacer = volver a null).
--   expreso_fichas: lee quien usa Entregas (expedición incluida) o la oficina; escribe solo la oficina.
--   Los disparadores de Entregas, Mostrador y Compras escriben como dueño (security definer): expedición NO escribe
--     en la memoria, solo «lo de Entregas que ya escribe» (el pedido) deja su rastro. Si la memoria falla, el pedido
--     se guarda igual (el error queda como aviso).
-- Las claves (memoria_*) las imita src/contact-memory.mjs: si se cambia una, cambiar la otra.

-- ── Claves ─────────────────────────────────────────────────────────────────────────────────────────────────────────

create or replace function public.memoria_plano(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select lower(translate(coalesce(t, ''), 'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑÇáàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuuncaaaaeeeeiiiioooouuuunc'))
$$;

create or replace function public.memoria_nombre(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(string_agg(w, ' ' order by w collate "C"), '')
  from (
    select distinct w
    from regexp_split_to_table(btrim(regexp_replace(replace(public.memoria_plano(t), '.', ''), '[^a-z0-9]+', ' ', 'g')), ' ') as w
    where length(w) > 1
      and w <> all (array['sa','srl','sas','saci','sacif','sociedad','anonima','responsabilidad','limitada','cia','hnos','hermanos','hijos','de','del','la','el','los','las'])
  ) s
$$;

create or replace function public.memoria_tel(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case when length(d) >= 8 then right(d, 10) else '' end
  from (select regexp_replace(regexp_replace(coalesce(t, ''), '\D', '', 'g'), '^00', '') as d) x
$$;

create or replace function public.memoria_mail(t text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case when lower(btrim(coalesce(t, ''))) ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then lower(btrim(t)) else '' end
$$;

create or replace function public.memoria_dir(direccion text, localidad text) returns text
language sql immutable parallel safe set search_path = '' as $$
  with calle as (
    select string_agg(w, ' ' order by i) as c
    from (
      select case x.w when 'avenida' then 'av' when 'avda' then 'av' when 'calle' then '' when 'nro' then '' when 'numero' then '' else x.w end as w, x.i
      from unnest(regexp_split_to_array(btrim(regexp_replace(replace(public.memoria_plano(direccion), '.', ''), '[^a-z0-9]+', ' ', 'g')), ' ')) with ordinality as x(w, i)
    ) m
    where w <> '' and (length(w) > 1 or w ~ '\d')
  ), loc as (
    select btrim(regexp_replace(replace(public.memoria_plano(localidad), '.', ''), '[^a-z0-9]+', ' ', 'g')) as l
  )
  select case when coalesce(calle.c, '') = '' then '' else calle.c || '|' || loc.l end from calle, loc
$$;

create or replace function public.memoria_entidad(cuit text, nombre text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case
    when length(regexp_replace(coalesce(cuit, ''), '\D', '', 'g')) = 11 then 'cuit:' || regexp_replace(cuit, '\D', '', 'g')
    when public.memoria_nombre(nombre) <> '' then 'nombre:' || public.memoria_nombre(nombre)
    else '' end
$$;

create or replace function public.memoria_valor(kind text, v jsonb) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case kind
    when 'telefono' then public.memoria_tel(v ->> 'telefono')
    when 'mail' then public.memoria_mail(v ->> 'mail')
    when 'direccion' then public.memoria_dir(v ->> 'direccion', v ->> 'localidad')
    when 'contacto' then public.memoria_nombre(v ->> 'nombre')
    when 'expreso' then case
      when coalesce(v ->> 'expreso_id', '') <> '' then 'id:' || (v ->> 'expreso_id')
      when public.memoria_nombre(v ->> 'nombre') <> '' then 'nombre:' || public.memoria_nombre(v ->> 'nombre')
      else '' end
    else '' end
$$;

-- ── Tablas ─────────────────────────────────────────────────────────────────────────────────────────────────────────

create table if not exists public.contact_memory (
  id uuid primary key default gen_random_uuid(),
  entity_kind text not null default 'cliente' check (entity_kind in ('cliente', 'proveedor')),
  entity_key text not null,              -- 'cuit:30712345678' o 'nombre:acme quilmes'
  name_key text not null default '',     -- memoria_nombre(entity_name): para encontrarla también por nombre
  entity_name text not null default '',
  kind text not null check (kind in ('direccion', 'expreso', 'telefono', 'mail', 'contacto')),
  value_key text not null,
  value jsonb not null default '{}'::jsonb,
  source text not null default '',       -- de dónde vino la primera vez ('entregas #123', 'mostrador N° 4', 'nota', 'manual'…)
  last_source text not null default '',
  uses integer not null default 1,
  first_seen timestamptz not null default now(),
  last_used timestamptz not null default now(),
  removed_at timestamptz,
  removed_by text,
  created_by text default lower(coalesce(auth.jwt() ->> 'email', '')),
  updated_at timestamptz not null default now(),
  constraint contact_memory_unica unique (entity_kind, entity_key, kind, value_key),
  constraint contact_memory_clave check (entity_key <> '' and value_key <> '')
);
create index if not exists contact_memory_nombre on public.contact_memory (entity_kind, name_key);

alter table public.contact_memory enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'contact_memory' and policyname = 'contact_memory_leer') then
    create policy contact_memory_leer on public.contact_memory for select to authenticated using ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'contact_memory' and policyname = 'contact_memory_alta') then
    create policy contact_memory_alta on public.contact_memory for insert to authenticated with check ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'contact_memory' and policyname = 'contact_memory_editar') then
    create policy contact_memory_editar on public.contact_memory for update to authenticated
      using ((select public.is_poliplast_oficina())) with check ((select public.is_poliplast_oficina()));
  end if;
end $$;

create table if not exists public.expreso_fichas (
  expreso_id uuid primary key references public.entregas_expresos(id) on delete cascade,
  telefono text not null default '',
  contacto text not null default '',
  mail text not null default '',
  web text not null default '',
  horario text not null default '',
  sucursales jsonb not null default '[]'::jsonb,  -- [{ nombre, direccion, horario, telefono }]
  notas text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text default lower(coalesce(auth.jwt() ->> 'email', ''))
);
alter table public.expreso_fichas enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'expreso_fichas' and policyname = 'expreso_fichas_leer') then
    create policy expreso_fichas_leer on public.expreso_fichas for select to authenticated
      using (((select public.entregas_mi_rol()) is not null) or (select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'expreso_fichas' and policyname = 'expreso_fichas_alta') then
    create policy expreso_fichas_alta on public.expreso_fichas for insert to authenticated with check ((select public.is_poliplast_oficina()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'expreso_fichas' and policyname = 'expreso_fichas_editar') then
    create policy expreso_fichas_editar on public.expreso_fichas for update to authenticated
      using ((select public.is_poliplast_oficina())) with check ((select public.is_poliplast_oficina()));
  end if;
end $$;

-- ── Sumar a la memoria ─────────────────────────────────────────────────────────────────────────────────────────────
-- p_entries: [{ "kind": "telefono", "value": { "telefono": "11 5262-7555" } }, …]
-- p_manual: cargado a mano en la ficha → revive lo borrado. Lo automático NO revive lo que alguien borró.
-- p_bump: cuenta como un uso nuevo (pedido, nota). false = solo agrega lo que falta (ficha, corrección de un pedido).
-- SECURITY INVOKER: respeta RLS (expedición no puede); los disparadores la llaman como dueño.
create or replace function public.contact_memory_sumar(
  p_entity_kind text, p_cuit text, p_name text, p_entries jsonb,
  p_source text default '', p_manual boolean default false, p_bump boolean default true
) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_entity text := public.memoria_entidad(p_cuit, p_name);
  v_name_key text := public.memoria_nombre(p_name);
  v_count integer := 0;
  e jsonb;
  v_kind text;
  v_value jsonb;
  v_key text;
begin
  if v_entity = '' or jsonb_typeof(coalesce(p_entries, 'null'::jsonb)) <> 'array' then return 0; end if;
  for e in select * from jsonb_array_elements(p_entries) loop
    v_kind := e ->> 'kind';
    v_value := jsonb_strip_nulls(coalesce(e -> 'value', '{}'::jsonb));
    if v_kind not in ('direccion', 'expreso', 'telefono', 'mail', 'contacto') then continue; end if;
    v_key := public.memoria_valor(v_kind, v_value);
    if coalesce(v_key, '') = '' then continue; end if;
    insert into public.contact_memory as m (entity_kind, entity_key, name_key, entity_name, kind, value_key, value, source, last_source)
    values (coalesce(nullif(p_entity_kind, ''), 'cliente'), v_entity, v_name_key, coalesce(p_name, ''), v_kind, v_key, v_value, coalesce(p_source, ''), coalesce(p_source, ''))
    on conflict (entity_kind, entity_key, kind, value_key) do update set
      -- lo nuevo completa o actualiza los datos (un campo vacío no pisa uno lleno)
      value = case when p_bump or p_manual then m.value || excluded.value else excluded.value || m.value end,
      uses = m.uses + case when p_bump then 1 else 0 end,
      last_used = case when p_bump or p_manual then now() else m.last_used end,
      last_source = case when p_bump or p_manual then excluded.last_source else m.last_source end,
      name_key = case when m.name_key = '' then excluded.name_key else m.name_key end,
      entity_name = case when m.entity_name = '' then excluded.entity_name else m.entity_name end,
      removed_at = case when p_manual then null else m.removed_at end,
      removed_by = case when p_manual then null else m.removed_by end,
      updated_at = now()
    where p_manual or m.removed_at is null;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.contact_memory_sumar(text, text, text, jsonb, text, boolean, boolean) from public, anon;
grant execute on function public.contact_memory_sumar(text, text, text, jsonb, text, boolean, boolean) to authenticated;

-- ── Disparadores: lo que pasa en Entregas, Mostrador y Compras suma solo ───────────────────────────────────────────

create or replace function public.memoria_desde_entregas() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_entries jsonb := '[]'::jsonb;
  v_expreso text;
begin
  if new.estado = 'cancelado' then return new; end if;
  if coalesce(new.direccion, '') <> '' then
    v_entries := v_entries || jsonb_build_array(jsonb_build_object('kind', 'direccion', 'value', jsonb_build_object(
      'direccion', new.direccion, 'localidad', coalesce(new.localidad, ''), 'provincia', coalesce(new.provincia, ''), 'cp', coalesce(new.cp, ''))));
  end if;
  if coalesce(new.telefono, '') <> '' then
    v_entries := v_entries || jsonb_build_array(jsonb_build_object('kind', 'telefono', 'value', jsonb_build_object('telefono', new.telefono)));
  end if;
  if coalesce(new.contacto, '') <> '' then
    v_entries := v_entries || jsonb_build_array(jsonb_build_object('kind', 'contacto', 'value', jsonb_build_object('nombre', new.contacto, 'rol', 'Recibe')));
  end if;
  if new.expreso_id is not null then
    select nombre into v_expreso from public.entregas_expresos where id = new.expreso_id;
    if v_expreso is not null and public.memoria_plano(v_expreso) <> 'otro' then
      v_entries := v_entries || jsonb_build_array(jsonb_build_object('kind', 'expreso', 'value', jsonb_build_object('expreso_id', new.expreso_id, 'nombre', v_expreso)));
    end if;
  end if;
  if jsonb_array_length(v_entries) > 0 then
    perform public.contact_memory_sumar('cliente', new.cuit, new.cliente, v_entries, 'entregas #' || coalesce(new.codigo::text, ''), false, tg_op = 'INSERT');
  end if;
  return new;
exception when others then
  raise warning 'memoria_desde_entregas: %', sqlerrm;
  return new;
end $$;
revoke all on function public.memoria_desde_entregas() from public, anon, authenticated;

drop trigger if exists entregas_pedidos_memoria on public.entregas_pedidos;
create trigger entregas_pedidos_memoria
  after insert or update of direccion, localidad, provincia, cp, telefono, contacto, expreso_id, cuit, cliente
  on public.entregas_pedidos for each row execute function public.memoria_desde_entregas();

create or replace function public.memoria_desde_mostrador() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.telefono, '') <> '' and coalesce(new.estado, '') <> 'cancelado' then
    perform public.contact_memory_sumar('cliente', new.cuit, new.cliente,
      jsonb_build_array(jsonb_build_object('kind', 'telefono', 'value', jsonb_build_object('telefono', new.telefono))),
      'mostrador N° ' || coalesce(new.numero::text, ''), false, tg_op = 'INSERT');
  end if;
  return new;
exception when others then
  raise warning 'memoria_desde_mostrador: %', sqlerrm;
  return new;
end $$;
revoke all on function public.memoria_desde_mostrador() from public, anon, authenticated;

do $$ begin
  if to_regclass('public.mostrador_pedidos') is not null then
    drop trigger if exists mostrador_pedidos_memoria on public.mostrador_pedidos;
    create trigger mostrador_pedidos_memoria after insert or update of telefono, cliente, cuit
      on public.mostrador_pedidos for each row execute function public.memoria_desde_mostrador();
  end if;
end $$;

-- Compras: el expreso con el que manda cada proveedor (purchase_orders.carrier) queda en su memoria.
create or replace function public.memoria_desde_compras() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_bump boolean := tg_op = 'INSERT';
begin
  if tg_op = 'UPDATE' then v_bump := new.carrier is distinct from old.carrier; end if;
  if coalesce(new.is_test, false) or btrim(coalesce(new.carrier, '')) = '' or btrim(coalesce(new.supplier, '')) = '' then return new; end if;
  perform public.contact_memory_sumar('proveedor', null, new.supplier,
    jsonb_build_array(jsonb_build_object('kind', 'expreso', 'value', jsonb_build_object('nombre', btrim(new.carrier)))),
    'compra ' || coalesce(new.number, ''), false, v_bump);
  return new;
exception when others then
  raise warning 'memoria_desde_compras: %', sqlerrm;
  return new;
end $$;
revoke all on function public.memoria_desde_compras() from public, anon, authenticated;

drop trigger if exists purchase_orders_memoria on public.purchase_orders;
create trigger purchase_orders_memoria after insert or update of carrier, supplier
  on public.purchase_orders for each row execute function public.memoria_desde_compras();
