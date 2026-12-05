-- Mercado financiero (07/12, Felipe: «que Administración y finanzas recomiende qué hacer con la plata quieta»).
-- ESCRITA SIN APLICAR: la aplica Felipe / el orquestador. Se puede correr varias veces.
-- Reloj de la base (pg_cron + crm_call_cron, como los de la mesa chica): lunes a viernes 10:33 ART (13:33 UTC), un minuto
-- después de la vuelta del tesorero de las :32 para no pisarse. Llama a /api/admin-users?cron=mercado-financiero
-- (lib/mercado-financiero.mjs): SOLO lee fuentes públicas (CAFCI, BCRA, Banco Nación, dolarapi.com / argentinadatos)
-- y guarda la foto del día en crm_system_status key 'mercado-financiero'. Nunca invierte ni escribe en un banco.
-- vercel.json ya tiene 80 crons: por eso va en pg_cron (lib/pg-cron-auth.mjs PG_CRON_ALLOWED ya lo admite).
-- Sin tablas nuevas: los compromisos cargados a mano van en crm_system_status key 'tesoreria-compromisos' (lo escribe el
-- servidor con la clave de servicio, action 'tesoreria-inversiones', solo administradores).

do $$
begin
  if exists (select 1 from cron.job where jobname = 'mercado-financiero') then
    perform cron.unschedule('mercado-financiero');
  end if;
end $$;

select cron.schedule('mercado-financiero', '33 13 * * 1-5', $cron$ select public.crm_call_cron('mercado-financiero', 60000) $cron$);

-- Memoria inicial de Administración y finanzas: la regla de Felipe sobre la plata.
insert into public.agent_memory (agente, clave, hecho, fuente, confianza, origen, creado, vence)
values (
  'tesorero', 'tesorero:inversiones-regla',
  'Antes de recomendar qué hacer con la plata sin usar, preguntar siempre qué está comprometido (cuotas de crédito, proveedores, sueldos, impuestos). Preferir liquidez (money market T+0); sin cripto ni acciones individuales; es una sugerencia, se confirma con el banco o el contador. La app no invierte nada.',
  'Felipe, 07/12', 'alta', 'personas', now(), null
)
on conflict (clave) do nothing;
