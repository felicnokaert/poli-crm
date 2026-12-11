import { alertsAdmin, alertsCron } from '../lib/crm-alerts.mjs';
import { ficheroAdmin, ficheroCron } from '../lib/fichero.mjs';
import { devolucionesCron } from '../lib/devoluciones-aviso.mjs';
import { trelloPlanAdmin, trelloPlanCron } from '../lib/trello-plan.mjs';
import { deleteUser, isAdminEmail } from '../lib/admin-users.mjs';
import { authenticatedCorporateUser } from '../lib/corporate-auth.mjs';
import { recibosAdmin } from '../lib/recibos-api.mjs';
import { cargaHandler } from '../lib/cobros-carga.mjs';
import { purchaseReadAdmin } from '../lib/purchase-reader.mjs';
import { expenseReadAdmin } from '../lib/expense-reader.mjs';
import { stockVisionAdmin } from '../lib/stock-vision.mjs';
import { whatsappAutoAdmin } from '../lib/whatsapp-autoreply.mjs';
import { automationPauseAdmin } from '../lib/automation-pause.mjs';
import { trainingAdmin, trainingCron } from '../lib/ai-training.mjs';
import { examAdmin, examCron } from '../lib/ai-exam.mjs';
import { cleanupWorkspaces } from '../lib/workspace-cleanup-admin.mjs';
import { technicalAdmin } from '../lib/technical-admin.mjs';
import { listClientErrors, logClientError } from '../lib/error-log.mjs';
import { mercadoLibreAccountCron, mercadoLibreAdmin, mercadoLibreAdsCron, mercadoLibreCron, mercadoLibreMarketCron, mercadoLibreClipsCron, mercadoLibreFixCron, mercadoLibreSalesCron } from '../lib/mercadolibre.mjs';
import { agentsAdmin, tesoreroCron } from '../lib/agents.mjs';
import { MESA_CRONS, mesaChicaAdmin } from '../lib/mesa-chica.mjs';
import { runIntegrationCron } from '../lib/integration-crons.mjs';
import { mercadoFinancieroCron } from '../lib/mercado-financiero.mjs';
import { tesoreriaInversionesAdmin } from '../lib/tesoreria-inversiones.mjs';
import { cajaProyeccionAdmin } from '../lib/caja-proyeccion.mjs';
import { tesoreriaInformesAdmin } from '../lib/tesoreria-informes.mjs';
import { contabiliumRecentCron, RECENT_CRON } from '../lib/contabilium-recent.mjs';
import { recordCronRun } from '../lib/cron-status.mjs';
import { contabiliumAdmin, contabiliumCron, contabiliumMlCron, contabiliumStockCron, contabiliumCostsCron } from '../lib/contabilium.mjs';
import { contabiliumCuentasCron } from '../lib/contabilium-cuentas.mjs';
import { contabiliumHistoryCron, contabiliumItemsAdmin, contabiliumItemsCron } from '../lib/contabilium-items.mjs';
import { assistantAi } from '../lib/assistant-ai.mjs';
import { appReportsAdmin } from '../lib/app-reports.mjs';
import { appFirmaAdmin, publicKeyHandler } from '../lib/app-firma.mjs';
import { adminQuestionsAdmin } from '../lib/admin-questions.mjs';
import { avisoDeudasAdmin, avisoDeudasCron } from '../lib/aviso-deudas.mjs';
import { mailDeudaClienteAdmin } from '../lib/mail-deuda-cliente.mjs';
import { pendingNoticesCron } from '../lib/pending-notices-flush.mjs';
import { exploreAdmin } from '../lib/explore-schedule.mjs';
import { asHolidays, companyDaysAdmin, readCompanyDays } from '../lib/company-days.mjs';
import { stockConciliarAdmin } from '../lib/stock-conciliar.mjs';
import { purchaseImportAdmin } from '../lib/purchase-import.mjs';
import { roleAccessAdmin } from '../lib/role-access.mjs';
import { gerenciaConfigAdmin } from '../lib/gerencia-config.mjs';
import { pricingEngineAdmin } from '../lib/pricing-engine.mjs';
import { db as storeFor } from '../lib/mercadolibre.mjs';
import { feriadosHandler } from '../lib/feriados.mjs';
import { bcraAdmin } from '../lib/bcra.mjs';
import { shopifyAdmin, shopifyCron } from '../lib/shopify.mjs';
import { etiquetasHandler } from '../lib/etiquetas.mjs';
import { mlMensajesCron, mlReclamosAdmin, mlReclamosCron } from '../lib/ml-reclamos.mjs';
import { mlQuestionsAdmin } from '../lib/ml-questions.mjs';
import { entregasApiHandler } from '../lib/entregas-api.mjs';
import { mastinAdmin, mastinPublicHandler } from '../lib/mastin-remitos.mjs';
import { seguimientoHandler } from '../lib/seguimiento.mjs';
import { tareasEventoAdmin } from '../lib/tareas-evento.mjs';
import { rrhhRecibosAdmin } from '../lib/rrhh-recibos-mail.mjs';
import { controlAdmin } from '../lib/control-admin.mjs';
import { ficharAdmin } from '../lib/fichar.mjs';
import { bnaDollarHandler } from '../lib/bna-dollar.mjs';
import { gmailAdmin, gmailAutoSendCron, gmailCallback } from '../lib/gmail-service.mjs';
import { realtimeCron } from '../lib/ml-notifications.mjs';
import { asCronRequest, pgCronAuthorized } from '../lib/pg-cron-auth.mjs';
import { brakeFor, FLUSH_EVERY, flushUsage, pendingCalls, trackResponse, usageElapsed, usageStart, vercelUsageAdmin } from '../lib/vercel-usage.mjs';

// Una sola función para las tareas de administrador (el plan de Vercel limita la cantidad de funciones):
// borrar un usuario, revisar/limpiar espacios con datos de Felipe copiados (action: 'cleanup') o
// Base técnica: borrar en tanda y permitir más tipos de archivo (action: 'technical'); Mercado Libre
// (action: 'mercadolibre', solo lectura de publicaciones y preguntas respondidas); Contabilium
// (action: 'contabilium', prueba de conexión y copia de comprobantes). Los GET ?cron=mercadolibre y
// ?cron=contabilium son las actualizaciones diarias. action 'assistant': la IA del asistente (todo el
// equipo, no solo administradores).
// Actualizaciones diarias (vercel.json → crons): cada una deja constancia de cómo terminó (lib/integration-crons.mjs)
// y Más → Datos → Conexiones ("Actualizaciones automáticas") lo muestra.
const CRONS = {
  // 3/12: Mesa de agentes. Tesorero + Contador: control de cierre de mes sobre Contabilium (solo lee y avisa).
  'agentes-tesorero': tesoreroCron,
  // 5/12: Mesa chica. Cada área corre cada 2 h (lun-sáb 8 a 20 ART, pg_cron) con sus 10 especialistas; reunión a la noche.
  ...MESA_CRONS,
  // Examen semanal del asistente (26/11): lunes, dos tandas que se suman en la misma semana.
  'examen-1': examCron,
  'examen-2': examCron,
  mercadolibre: mercadoLibreCron,
  'mercadolibre-1': mercadoLibreAccountCron(0),
  'mercadolibre-2': mercadoLibreAccountCron(1),
  'mercadolibre-3': mercadoLibreAccountCron(2),
  'mercadolibre-4': mercadoLibreAccountCron(3),
  'mercadolibre-5': mercadoLibreAccountCron(4),
  'mercadolibre-6': mercadoLibreAccountCron(5),
  'mercadolibre-mercado': mercadoLibreMarketCron,
  // 02/12: reclamos de ML vinculados con el envío y quién lo preparó (Etiquetas → Reclamos)
  'ml-reclamos': mlReclamosCron,
  // 02/12: quejas que llegan por mensajes de post-venta (sin reclamo de ML)
  'ml-reclamos-mensajes': mlMensajesCron,
  // 10/12: arreglos nocturnos de publicaciones (descripciones y fotos desde el mismo SKU), apagados hasta que un administrador los prenda.
  'mercadolibre-arreglos': mercadoLibreFixCron,
  'mercadolibre-clips-1': mercadoLibreClipsCron,
  'mercadolibre-clips-2': mercadoLibreClipsCron,
  'mercadolibre-clips-3': mercadoLibreClipsCron,
  'mercadolibre-clips-4': mercadoLibreClipsCron,
  'mercadolibre-clips-5': mercadoLibreClipsCron,
  'mercadolibre-clips-6': mercadoLibreClipsCron,
  'mercadolibre-clips-7': mercadoLibreClipsCron,
  'mercadolibre-clips-8': mercadoLibreClipsCron,
  'mercadolibre-clips-9': mercadoLibreClipsCron,
  'mercadolibre-clips-10': mercadoLibreClipsCron,
  'mercadolibre-ventas-1': mercadoLibreSalesCron(0),
  'mercadolibre-ventas-2': mercadoLibreSalesCron(1),
  'mercadolibre-ventas-3': mercadoLibreSalesCron(2),
  'mercadolibre-ventas-4': mercadoLibreSalesCron(3),
  'mercadolibre-ventas-5': mercadoLibreSalesCron(4),
  'mercadolibre-ventas-6': mercadoLibreSalesCron(5),
  'mercadolibre-publicidad': mercadoLibreAdsCron,
  contabilium: contabiliumCron,
  // 27/11: renglones de los comprobantes (ranking de productos), varias pasadas de madrugada hasta ponerse al día.
  // 28/11: facturas de Mercado Libre de los últimos 12 meses (una vuelta; después las nuevas las trae «contabilium»).
  'contabilium-ml-1': contabiliumMlCron,
  'contabilium-ml-2': contabiliumMlCron,
  'contabilium-ml-3': contabiliumMlCron,
  'contabilium-ml-4': contabiliumMlCron,
  'contabilium-renglones-1': contabiliumItemsCron,
  'contabilium-renglones-2': contabiliumItemsCron,
  'contabilium-renglones-3': contabiliumItemsCron,
  'contabilium-renglones-4': contabiliumItemsCron,
  // 03/12: renglones de TODA la historia (pg_cron 'contabilium-historico', de noche; interruptor en crm_system_status).
  'contabilium-historico': contabiliumHistoryCron,
  // 27/11: stock por depósito de Contabilium (Villa Domínico y Mar del Plata), 3 veces por día.
  // 03/12: cuentas corrientes de clientes y proveedores, solo lectura (&empresa=POLIPLAST para una sola).
  'contabilium-cuentas': contabiliumCuentasCron,
  'contabilium-stock-1': contabiliumStockCron,
  'contabilium-stock-2': contabiliumStockCron,
  'contabilium-stock-3': contabiliumStockCron,
  'contabilium-stock-4': contabiliumStockCron,
  'contabilium-stock-5': contabiliumStockCron,
  'contabilium-stock-6': contabiliumStockCron,
  // 29/11: costos por SKU (CostoInterno) → product_costs, dos pasadas de madrugada.
  'contabilium-costos-1': contabiliumCostsCron,
  'contabilium-costos-2': contabiliumCostsCron,
  shopify: shopifyCron,
  // 30/11: devoluciones de ML «A revisar» (base de conteo) → mail a Yuliani y Brenda, 3 veces por día hábil.
  'devoluciones-1': devolucionesCron,
  'devoluciones-2': devolucionesCron,
  'devoluciones-3': devolucionesCron,
  alertas: alertsCron,
  // 07/12: fondos money market (CAFCI), tasas del BCRA y dólar BNA/MEP, solo lectura (pg_cron lun-vie 10:33 ART).
  'mercado-financiero': mercadoFinancieroCron,
  // 3/12: Fichero (hoja Fichajes → equipo_fichajes), lo llama pg_cron cada 5 minutos.
  fichero: ficheroCron,
  // 02/12: casi tiempo real. pg_cron de la base lo llama cada minuto SOLO si hay avisos de Mercado Libre pendientes
  // (ml_notifications) o Shopify avisó cambios de catálogo/stock (lib/ml-notifications.mjs).
  'tiempo-real': realtimeCron,
  'trello-plan': trelloPlanCron,
  'gmail-envios': gmailAutoSendCron,
  // 04/12: aviso quincenal a comerciales con sus clientes que deben (días 1 y 16; solo si está prendido).
  'aviso-deudas': avisoDeudasCron,
  // 5/12: avisos que quedaron en espera por un día no hábil (pedidos de Shopify, mails de Logística, recibos). 08:00 ART.
  'avisos-pendientes': pendingNoticesCron,
  // 21/11: entrenamiento intensivo del asistente (hasta el 25/11), una tanda por horario.
  'entrenamiento-1': trainingCron,
  'entrenamiento-2': trainingCron,
  'entrenamiento-3': trainingCron,
  'entrenamiento-4': trainingCron,
  'entrenamiento-5': trainingCron,
  'entrenamiento-6': trainingCron,
  'entrenamiento-7': trainingCron,
  'entrenamiento-8': trainingCron,
  'entrenamiento-9': trainingCron,
  'entrenamiento-10': trainingCron,
  'entrenamiento-11': trainingCron,
  'entrenamiento-12': trainingCron,
  'entrenamiento-13': trainingCron,
  'entrenamiento-14': trainingCron,
  'entrenamiento-15': trainingCron,
  'entrenamiento-16': trainingCron,
};

export default async function handler(request, response) {
  // 9/12: consumo de Vercel (lib/vercel-usage.mjs). Los crons escriben su medición una vez por corrida; los pedidos de
  // la pantalla se suman en memoria y se escriben de a 50.
  const usage = usageStart();
  const isCron = request.method === 'GET' && (request.query?.cron === RECENT_CRON || Boolean(CRONS[request.query?.cron]));
  if (!isCron) {
    if (pendingCalls() >= FLUSH_EVERY) await flushUsage(storeFor(process.env, fetch));
    trackResponse(request, response, usage);
  }
  // Vuelta de Google al conectar Gmail: /api/gmail-callback se reescribe a /api/admin-users?gmail=callback (vercel.json).
  if (request.method === 'GET' && request.query?.gmail === 'callback') return gmailCallback(request, response);
  // Control de etiquetas (19/11): /api/etiquetas/<ruta> se reescribe a ?etiquetas=<ruta> (vercel.json). Solo consulta, con clave X-Api-Key.
  if (request.query?.etiquetas) return etiquetasHandler(request, response);
  // Entregas para expedición sin login (20/11): /api/entregas/<ruta> → ?entregas=<ruta>. Clave ENTREGAS_API_KEY en X-Api-Key.
  if (request.query?.entregas) return entregasApiHandler(request, response);
  // MAS TIN (7/12): link de Abigail sin usuario: /api/mastin/<ruta> → ?mastin=<ruta>. Clave en X-Mastin-Key.
  if (request.query?.mastin) return mastinPublicHandler(request, response);
  // 11/12: link de seguimiento del pedido para el cliente (/api/seguimiento/ver público; /link con la sesión).
  if (request.query?.seguimiento) return seguimientoHandler(request, response, process.env, fetch, { authenticate: authenticatedCorporateUser });
  // Cobros (03/12): carga pública de comprobantes por enlace (/subir?t=… → /api/cobros-carga → ?carga=1). Valida el token.
  if (request.query?.carga) return cargaHandler(request, response);
  if (request.query?.dolar) return bnaDollarHandler(request, response);
  // Feriados nacionales + días cerrados de la empresa (lib/company-days.mjs), para el calendario y Entregas.
  if (request.query?.feriados) return feriadosHandler(request, response, fetch, async (year) => asHolidays(await readCompanyDays(storeFor(process.env, fetch)), year));
  if (request.query?.['app-firma-publica']) return publicKeyHandler(request, response);
  // 30/11: Contabilium cada 5 minutos (pg_cron de la base con su propio token; ver lib/contabilium-recent.mjs).
  if (request.query?.cron === RECENT_CRON) {
    const started = new Date().toISOString();
    const result = await contabiliumRecentCron(request, process.env, fetch);
    if (result.status === 200 && !result.body?.skipped) {
      const problems = (result.body?.results || []).filter((row) => row.error).map((row) => `${row.company}: ${row.error}`);
      await recordCronRun(process.env, { key: `integration:${RECENT_CRON}`, ok: result.body.ok !== false, detail: { started, finished: new Date().toISOString(), problems, results: result.body.results } }, new Date().toISOString(), fetch).catch(() => null);
    }
    if (result?.status !== 401) await flushUsage(storeFor(process.env, fetch), { [`cron:${RECENT_CRON}`]: usageElapsed(usage) });
    return response.status(result?.status || 500).json(result?.body ?? { error: 'La acción no devolvió respuesta.' });
  }
  const cron = request.method === 'GET' ? CRONS[request.query?.cron] : null;
  if (cron) {
    // 02/12: pg_cron de la base (cada pocos minutos) entra con x-cron-token; los crons de Vercel, con CRON_SECRET.
    const viaPg = request.headers?.['x-cron-token'] ? await pgCronAuthorized(request, storeFor(process.env, fetch)) : false;
    const authorized = viaPg ? asCronRequest(request) : request;
    const name = request.query.cron;
    const store = storeFor(process.env, fetch);
    // 9/12: pasado el 85 % del CPU gratis del mes, lo que no es urgente no corre hasta el día 1 (contesta 200).
    const brake = await brakeFor(store, name);
    const result = brake
      ? await runIntegrationCron(name, async () => ({ status: 200, body: { ok: true, skipped: brake.text, braked: true } }), authorized)
      : await runIntegrationCron(name, (req) => cron(req), authorized);
    if (result?.status !== 401) await flushUsage(store, { [`cron:${name}`]: usageElapsed(usage) });
    return response.status(result?.status || 500).json(result?.body ?? { error: 'La acción no devolvió respuesta.' });
  }
  if (request.method !== 'POST') return response.status(405).json({ error: 'Método no permitido.' });
  const action = request.body?.action;
  const result = action === 'cleanup' ? await cleanupWorkspaces(request)
    : action === 'technical' ? await technicalAdmin(request)
    : action === 'logError' ? await logClientError(request)
    : action === 'listErrors' ? await listClientErrors(request)
    : action === 'mercadolibre' ? await mercadoLibreAdmin(request)
    : action === 'contabilium' ? await contabiliumAdmin(request)
    : action === 'contabilium-items' ? await contabiliumItemsAdmin(request)
    : action === 'shopify' ? await shopifyAdmin(request)
    : action === 'alerts' ? await alertsAdmin(request)
    // 3/12: Equipo → Fichero (solo Felipe y lectores de RRHH).
    : action === 'fichero' ? await ficheroAdmin(request)
    : action === 'trello-plan' ? await trelloPlanAdmin(request)
    : action === 'pricing-engine' ? await pricingEngineAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'recibos' ? await recibosAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser })
    : action === 'purchase-read' ? await purchaseReadAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser })
    : action === 'expense-read' ? await expenseReadAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser })
    // 6/12: Stock / Conteo → «Contar con foto» (la IA cuenta piezas iguales; nunca escribe el stock), lib/stock-vision.mjs.
    : action === 'stock-foto' ? await stockVisionAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser })
    : action === 'role-access' ? await roleAccessAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'gerencia-config' ? await gerenciaConfigAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 04/12: Facturación → Preguntas para administración (lib/admin-questions.mjs).
    : action === 'admin-questions' ? await adminQuestionsAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 04/12: aviso quincenal a comerciales y sus respuestas («¿por qué no pagó?»), lib/aviso-deudas.mjs.
    : action === 'aviso-deudas' ? await avisoDeudasAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 06/12: mail de estado de cuenta al CLIENTE (vista previa y «Mandar», lo manda una persona), lib/mail-deuda-cliente.mjs.
    : action === 'mail-deuda-cliente' ? await mailDeudaClienteAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 7/12: Stock → Conciliar (decisiones, pedir reconteo a Diego y exactitud semanal; nunca escribe en Contabilium).
    : action === 'stock-conciliar' ? await stockConciliarAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 7/12: Compras → Importación (solicitudes de importación, la planilla de Juan; lib/purchase-import.mjs).
    : action === 'compras-importacion' ? await purchaseImportAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 7/12: link de MAS TIN para Abigail (crear, cortar, ver estado; lib/mastin-remitos.mjs).
    // 7/12: Depósito → Fichar propio (PIN, cara y ubicación; lib/fichar.mjs).
    : action === 'fichar' ? await ficharAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'control-admin' ? await controlAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'tareas-evento' ? await tareasEventoAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'rrhh-recibos' ? await rrhhRecibosAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'mastin' ? await mastinAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'company-days' ? await companyDaysAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'whatsapp-auto' ? await whatsappAutoAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'automation-pause' ? await automationPauseAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'app-firma' ? await appFirmaAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'ml-reclamos' ? await mlReclamosAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 4/12: Mercado Libre → Preguntas (ver y responder las preguntas sin responder de las 6 cuentas).
    : action === 'ml-preguntas' ? await mlQuestionsAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser })
    : action === 'app-report' ? await appReportsAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'gmail' ? await gmailAdmin(request)
    : action === 'ai-exam' ? await examAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'agents' ? await agentsAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 07/12: Tesorería → «Qué hacer con la plata» (administradores y Gerencia; nada se invierte desde la app).
    : action === 'tesoreria-inversiones' ? await tesoreriaInversionesAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 07/12: Tesorería → «Proyección de caja a 13 semanas» (administradores y Gerencia; solo lee, guarda la foto semanal).
    // 07/12: Tesorería → Informes de la semana (tenencias y cheques, saldos P8, MAS TIN).
    : action === 'tesoreria-informes' ? await tesoreriaInformesAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'caja-proyeccion' ? await cajaProyeccionAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'mesa-chica' ? await mesaChicaAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    : action === 'training' ? await trainingAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 3/12: semáforo de CUIT (Central de Deudores del BCRA), todo el equipo menos expedición; caché en bcra_deudores.
    : action === 'bcra' ? await bcraAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser })
    // 07/12: Gerencia → Explorar: vistas que cada uno pide recibir por mail los lunes (lib/explore-schedule.mjs).
    : action === 'explorar' ? await exploreAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail })
    // 9/12: Conexiones → «Consumo de Vercel este mes» (calibrar con el % que dice vercel.com → Usage).
    : action === 'vercel-uso' ? await vercelUsageAdmin(request, process.env, fetch, { authenticate: authenticatedCorporateUser, isAdmin: isAdminEmail, store: storeFor(process.env, fetch) })
    : action === 'assistant' ? await assistantAi(request)
    : await deleteUser(request);
  return response.status(result?.status || 500).json(result?.body ?? { error: 'La acción no devolvió respuesta.' });
}
