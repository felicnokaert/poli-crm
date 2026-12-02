-- 02/12 (Felipe: Diego «ve si el error fue del preparador o del vendedor»; SIN APLICAR hasta que lo apruebe): causa nueva
-- «error_venta» (pedido o remito cargado mal por el vendedor). Solo amplía la lista permitida; no borra ni cambia datos.
alter table public.ml_reclamos drop constraint if exists ml_reclamos_motivo_real_check;
alter table public.ml_reclamos add constraint ml_reclamos_motivo_real_check check (motivo_real is null or motivo_real in (
  'titulo_confuso', 'sku_mal_cargado', 'error_venta', 'mal_preparado', 'embalaje', 'transporte', 'falla_producto', 'arrepentido', 'otro',
  'producto_equivocado', 'variante_equivocada', 'cantidad', 'faltante', 'error_cliente'));
