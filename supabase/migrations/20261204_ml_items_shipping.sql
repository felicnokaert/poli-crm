-- 04/12 (Preguntas de Mercado Libre → «Sugerir»): lo que cada publicación dice del envío, para que la respuesta sugerida
-- no prometa envío gratis a otra zona. jsonb { mode, free_shipping, logistic_type, local_pick_up, tags }, sin datos del
-- comprador. Lo llena la sincronización de publicaciones (itemRow en lib/mercadolibre.mjs).
-- SIN APLICAR: la aplica el orquestador con OK de Felipe. Sin la columna la sincronización la saca y guarda igual el
-- resto (upsertItemsSafe), y la sugerencia usa logistic_type (ya existe) y la regla «el costo lo ves con tu código postal».
-- Se puede correr varias veces. Las políticas de ml_items no cambian (lee el equipo, escribe el servidor).

alter table public.ml_items add column if not exists shipping jsonb;
