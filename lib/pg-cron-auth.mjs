// Relojes de la base (pg_cron + pg_net, 02/12). Vercel gratis solo deja crons por hora y con tope; la base puede llamar
// cada minuto. pg_cron manda el encabezado x-cron-token con el token de crm_cron_tokens (name 'tiempo-real'), que solo
// leen la base y el servidor. Solo habilita los crons de esta lista (todos solo leen de afuera y escriben en nuestra base).
import { safeEqual } from './safe-equal.mjs';

export const PG_CRON_TOKEN_NAME = 'tiempo-real';
export const PG_CRON_ALLOWED = new Set([
  'tiempo-real',
  'contabilium',
  'contabilium-stock-1',
  // 03/12: prueba de cuentas corrientes de clientes y proveedores (solo GET a Contabilium; guarda en crm_system_status).
  'contabilium-cuentas',
  // 04/12 (QA): renglones de toda la historia, de noche (pg_cron 'contabilium-historico'). Faltaba acá: la base lo
  // llamaba cada 5 minutos y el servidor respondía 401, así que el relleno histórico de Gerencia nunca avanzaba.
  'contabilium-historico',
  'shopify',
  'mercadolibre-mercado',
  'alertas',
  'fichero',
  'mercadolibre-ventas-1', 'mercadolibre-ventas-2', 'mercadolibre-ventas-3',
  'mercadolibre-ventas-4', 'mercadolibre-ventas-5', 'mercadolibre-ventas-6',
  // 05/12: Mesa chica (lib/mesa-chica.mjs). Solo leen la base y escriben en agent_items / agent_memory / agent_minutes;
  // llaman a Anthropic con tope diario en dólares. Nunca mandan mensajes ni escriben en Contabilium, ML o Shopify.
  'mesa-chica-lider', 'mesa-chica-ventas', 'mesa-chica-cobranzas', 'mesa-chica-compras', 'mesa-chica-administracion',
  'mesa-chica-marketing', 'mesa-chica-tesorero', 'mesa-chica-rrhh', 'mesa-chica-reunion',
  // 05/12 (tarde): Coach del equipo. 'mesa-chica-administracion' queda en la lista hasta aplicar
  // 20261205_mesa_ceo_coach.sql (ahora contesta «fusionada» sin gastar: Administración corre dentro de Tesorero).
  'mesa-chica-coach',
  // 07/12: Producción (lee también el dosificado de la app de conteo con su clave pública) y Sistemas y procesos
  // (20261207_mesa_produccion_sistemas.sql). Mismas reglas: solo proponen.
  'mesa-chica-produccion', 'mesa-chica-sistemas',
  // 07/12: Imaginación e ideas (20261207_mesa_ideas.sql), 2 veces por día. Solo propone.
  'mesa-chica-ideas',
  // 07/12: mercado financiero (CAFCI, BCRA, dólar BNA/MEP): solo GET a fuentes públicas; guarda en crm_system_status.
  'mercado-financiero',
  // 06/12 (Felipe: «que los agentes sigan entrenando, sin límite ni freno»): entrenamiento también cada 30 minutos
  // desde la base (20261206_entrenamiento_cada_30.sql). Solo llama a Anthropic con el tope en dólares de ai-training y
  // guarda en assistant_knowledge / crm_system_status; nunca manda mensajes ni escribe en sistemas de afuera.
  'entrenamiento-1', 'entrenamiento-2',
]);

/** ¿El pedido viene de pg_cron con el token correcto, para un cron permitido? */
export async function pgCronAuthorized(request, store, name = request?.query?.cron) {
  if (!PG_CRON_ALLOWED.has(String(name || ''))) return false;
  const given = String(request?.headers?.['x-cron-token'] || '');
  if (given.length < 24) return false;
  let rows = [];
  try { rows = await store.select(`crm_cron_tokens?select=token&name=eq.${PG_CRON_TOKEN_NAME}`); } catch { return false; }
  return Boolean(rows?.[0]?.token) && safeEqual(given, rows[0].token);
}

/** El mismo pedido, con la autorización interna que esperan los crons (CRON_SECRET). Nunca sale del servidor. */
export function asCronRequest(request, environment = process.env) {
  return { ...request, headers: { ...(request?.headers || {}), authorization: `Bearer ${environment.CRON_SECRET || ''}` } };
}
