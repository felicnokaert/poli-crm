-- 11/12/2026 · Seguridad (revisión completa pedida por Felipe). Solo saca permisos que nadie usa; no toca datos.
-- Rehacer es seguro (revoke/alter idempotentes).

-- 1) Función de disparador: no tiene que poder llamarse desde la API (anon ni usuarios).
revoke execute on function public.comprobante_vendedor_aplicar() from public, anon, authenticated;

-- 2) «¿Este mail es de expedición?»: sin sesión no hace falta preguntarlo (la usan las políticas, que corren con sesión).
revoke execute on function public.is_expedicion_email(text) from public, anon;

-- 3) Disparador de MAS TIN con search_path fijo (aviso del asesor de Supabase).
alter function public.mastin_pedidos_bloqueo() set search_path = public;

-- 4) Vistas: ya respetan los permisos de cada tabla (security_invoker), pero sin sesión no tienen por qué verse.
revoke all on public.cobranza_frenos, public.contabilium_ventas_por_codigo, public.entregas_pedidos_vista,
  public.import_polio8_plan, public.v_costo_sku, public.v_precio_minorista from anon;
