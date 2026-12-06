-- 06/12 (Felipe): Expresos en dos grupos. «De la empresa» = los que usamos nosotros para despachar (Via Cargo, OCA,
-- Diagonal, Lancioni…); «De clientes» = los que usan los clientes (Brecia, etc.): un solo registro por expreso con su
-- ficha completa; lo particular de cada cliente (sucursal, contacto, nota) sigue en contact_memory (tipo expreso).
-- APLICADA el 6/12. El código anda sin esto: sin la columna, todos los de entregas_expresos son «de la empresa» y los que
-- solo aparecen en la memoria de clientes son «de clientes».
--
-- Por defecto es_empresa = true: los que se dan de alta en Entregas → Ajustes → Expresos son los nuestros. Los expresos
-- que se cargan desde el CRM como «de clientes» se crean con es_empresa = false y activo = false, así Entregas (que
-- solo ofrece los activos) no los muestra en el despacho, pero tienen su ficha (expreso_fichas) como cualquier otro.

alter table public.entregas_expresos add column if not exists es_empresa boolean not null default true;
comment on column public.entregas_expresos.es_empresa is 'true = expreso que usa la empresa para despachar; false = expreso que solo usan clientes (ficha en el CRM, no se ofrece en Entregas)';

-- Lo que ya existe es de la empresa (ya lo usa Entregas): el default lo deja en true.

-- Alta y cambios desde el CRM (oficina). El permiso de Entregas (admin sobre todo) no cambia.
do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'entregas_expresos' and policyname = 'entregas_expresos_oficina_alta') then
    -- La oficina da de alta solo expresos «de clientes» (inactivos para Entregas); los de la empresa los carga el admin.
    create policy entregas_expresos_oficina_alta on public.entregas_expresos for insert to authenticated
      with check ((select public.is_poliplast_oficina()) and es_empresa = false and activo = false);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'entregas_expresos' and policyname = 'entregas_expresos_oficina_editar') then
    -- La oficina edita solo los «de clientes» (y puede pasarlos a «de la empresa»); editar los de la empresa sigue siendo del admin de Entregas.
    create policy entregas_expresos_oficina_editar on public.entregas_expresos for update to authenticated
      using ((select public.is_poliplast_oficina()) and es_empresa = false)
      with check ((select public.is_poliplast_oficina()));
  end if;
end $$;
