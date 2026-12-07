// Motor de precios en el servidor (27/11). Sin tablas nuevas: crm_system_status key pricing-engine,
// detail { params, costs: { SKU: { usd, by, at } } }. Los costos son delicados: solo los ven y cargan los
// administradores y quienes manejan precios (Diego, Juan, David). El resto del equipo pide el precio con op 'quote'
// y recibe el resultado SIN el costo ni el margen.
import { db } from './mercadolibre.mjs';
import { cleanParams, computePrice, costUsd, mergeCosts, normSku } from '../src/pricing-engine.mjs';
import { isExpedicionEmail } from '../src/expedicion-accounts.mjs';
export { costUsd };

export const PRICING_KEY = 'pricing-engine';
export const PRICE_EDITORS = ['diegoraul@grupopoliplast.com.ar', 'juan@grupopoliplast.com.ar', 'david@grupopoliplast.com.ar'];

export async function readPricing(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${PRICING_KEY}`).catch(() => []);
  const detail = rows?.[0]?.detail || {};
  return { params: cleanParams(detail.params), costs: detail.costs && typeof detail.costs === 'object' ? detail.costs : {} };
}

async function writePricing(store, state) {
  await store.upsert('crm_system_status', [{ key: PRICING_KEY, ok: true, last_run_at: new Date().toISOString(), detail: state }]);
  return state;
}

// 01/12 (Felipe: «un solo costo»): el costo sale de product_costs (la misma tabla que Stock → Costos y kits, la
// ganancia de Mercado Libre y Productos), con prioridad compra > Contabilium > a mano. Los costos que el motor guardaba
// en crm_system_status quedan solo como respaldo de lectura para los SKU que todavía no están en product_costs.
const COST_PRIORITY = { compra: 3, contabilium: 2, manual: 1 };
async function costRow(store, sku) {
  const rows = await store.select(`product_costs?select=sku,cost,currency,source,updated_by,updated_at&sku=eq.${encodeURIComponent(sku)}&limit=1`).catch(() => []);
  return rows?.[0] || null;
}

// Lo que ve quien no maneja precios: el precio final y los pasos sin el costo.
export function publicResult(result) {
  if (!result || result.error) return result;
  // 02/12: se saca el paso del costo (secret); el precio de lista no es secreto y queda.
  const steps = result.steps.filter((step) => !step.secret).map((step) => ({ label: step.label, ...(step.base === 'lista' ? { value: step.value } : {}) }));
  return { net: result.net, gross: result.gross, vat: result.vat, quantity: result.quantity, base: result.base, totalNet: result.totalNet, totalGross: result.totalGross, steps, example: result.example };
}

export async function pricingEngineAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const mail = String(caller.email || '').toLowerCase();
  const store = db(environment, http);
  // 30/11: también quien el administrador habilitó en Equipo y cuentas (Cotizador → Precios y condiciones).
  const granted = !isAdmin(mail) && !PRICE_EDITORS.includes(mail) && !isExpedicionEmail(mail)
    ? await store.select(`module_access?select=allowed&email=eq.${encodeURIComponent(mail)}&module=eq.quoter.precios-y-condiciones`).then((rows) => rows?.[0]?.allowed === true).catch(() => false)
    : false;
  const editor = isAdmin(mail) || PRICE_EDITORS.includes(mail) || granted;
  const body = request.body || {};
  const op = body.op || 'get';
  const state = await readPricing(store);
  if (op === 'get') {
    const manual = editor ? await store.select('product_costs?select=sku,cost,currency,updated_by,updated_at&source=eq.manual&limit=5000').catch(() => []) : [];
    const costs = { ...state.costs };
    for (const row of manual || []) costs[normSku(row.sku)] = { usd: Number(row.cost), by: row.updated_by || '', at: row.updated_at || '', currency: row.currency || 'USD' };
    return { status: 200, body: { ok: true, editor, params: state.params, ...(editor ? { costs } : { costCount: Object.keys(state.costs).length }) } };
  }
  if (op === 'quote') {
    const sku = normSku(body.sku);
    const cost = costUsd(await costRow(store, sku), state.costs[sku], Number(body.rate) || 0);
    // 02/12: la base es el precio de lista vigente que manda la pantalla (el mismo del cotizador; no es secreto).
    const listNet = Number(body.listNet) > 0 && Number(body.listNet) < 1e7 ? Number(body.listNet) : null;
    const result = computePrice({ listNet, cost: cost.usd, product: body.product || {}, clientType: body.clientType, quantity: body.quantity, payment: body.payment || null, params: state.params });
    const full = result && !result.error ? { ...result, costSource: cost.source } : result;
    return { status: 200, body: { ok: true, result: editor ? full : publicResult(result) } };
  }
  if (!editor) return { status: 403, body: { error: 'Solo administración, Diego, Juan o David cambian el motor de precios.' } };
  const at = new Date().toISOString();
  if (op === 'save-params') {
    const params = cleanParams({ ...body.params, example: false });
    return { status: 200, body: { ok: true, ...(await writePricing(store, { ...state, params, paramsBy: mail, paramsAt: at })) } };
  }
  if (op === 'save-costs') {
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 3000) : [];
    if (!rows.length) return { status: 400, body: { error: 'No hay costos para guardar.' } };
    // A mano va a product_costs con fuente «manual»: solo donde no hay costo de compra ni de Contabilium (esos mandan).
    const wanted = Object.entries(mergeCosts({}, rows, { who: mail, at }));
    const existing = new Map();
    for (let i = 0; i < wanted.length; i += 100) {
      const list = wanted.slice(i, i + 100).map(([sku]) => `"${sku.replace(/"/g, '')}"`).join(',');
      for (const row of await store.select(`product_costs?select=sku,source&sku=in.(${encodeURIComponent(list)})`).catch(() => []) || []) existing.set(normSku(row.sku), row.source);
    }
    const save = [];
    const skipped = [];
    for (const [sku, value] of wanted) {
      const source = existing.get(sku);
      if (source && (COST_PRIORITY[source] || 0) > COST_PRIORITY.manual) skipped.push({ sku, source });
      else save.push({ sku, cost: value.usd, currency: 'USD', source: 'manual', updated_by: mail, updated_at: at });
    }
    if (save.length) await store.upsert('product_costs', save);
    const removed = rows.filter((row) => row.remove).map((row) => normSku(row.sku));
    const costs = mergeCosts(state.costs, removed.map((sku) => ({ sku, remove: true })), { who: mail, at });
    const next = await writePricing(store, { ...state, costs });
    const manual = await store.select('product_costs?select=sku,cost,currency,updated_by,updated_at&source=eq.manual&limit=5000').catch(() => []);
    for (const row of manual || []) next.costs[normSku(row.sku)] = { usd: Number(row.cost), by: row.updated_by || '', at: row.updated_at || '' };
    return { status: 200, body: { ok: true, ...next, saved: save.length, skipped } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
