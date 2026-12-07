// Compras → «Importación» (7/12): guarda la lista de solicitudes de importación (la planilla de Juan) sin tabla nueva,
// en crm_system_status key 'compras-importacion' (detail.items). La pantalla la lee por acá (action 'compras-importacion').
// Pueden leer y escribir los administradores y quien tiene el módulo Compras; expedición nunca.
// Lo que se completa solo (foto, descripción, link de ML, cantidad sugerida, estado y fecha de ingreso por la orden de
// compra) se calcula al mostrar (src/purchase-import.mjs): acá solo se guarda lo que escribió la persona.
import { db } from './mercadolibre.mjs';
import { scopeFor, scopeHasModule } from './assistant-scope.mjs';
import { IMPORT_KEY, MAX_REQUESTS, cleanRequest, upsertRequest } from '../src/purchase-import.mjs';
import { isExpedicionEmail } from '../src/expedicion-accounts.mjs';


export async function readImport(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${IMPORT_KEY}`).catch(() => []);
  const items = rows?.[0]?.detail?.items;
  return Array.isArray(items) ? items.filter((item) => item && item.id) : [];
}

async function writeImport(store, items) {
  const list = items.slice(0, MAX_REQUESTS);
  await store.upsert('crm_system_status', [{ key: IMPORT_KEY, ok: true, last_run_at: new Date().toISOString(), detail: { items: list } }]);
  return list;
}

export async function purchaseImportAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin, scope = scopeFor, now = Date.now } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const email = String(caller.email || '').toLowerCase();
  if (isExpedicionEmail(email)) return { status: 403, body: { error: 'Esta cuenta no ve Compras.' } };
  if (!isAdmin(email) && !scopeHasModule(await scope(email, environment, http), 'compras')) return { status: 403, body: { error: 'Tu usuario no tiene el módulo Compras.' } };
  const store = db(environment, http);
  const op = request.body?.op || 'list';
  if (op === 'list') return { status: 200, body: { ok: true, items: await readImport(store) } };
  if (op === 'save' || op === 'bulk') {
    const inputs = op === 'bulk' ? (Array.isArray(request.body?.items) ? request.body.items : []).slice(0, 300) : [request.body?.item || {}];
    if (!inputs.length) return { status: 400, body: { error: 'No llegó ningún producto.' } };
    let items = await readImport(store);
    const saved = [];
    const errors = [];
    inputs.forEach((input, index) => {
      const previous = input?.id ? items.find((item) => item.id === input.id) || null : null;
      if (input?.id && !previous && op === 'save') { errors.push('Esa solicitud ya no existe (alguien la borró).'); return; }
      const { item, error } = cleanRequest(input, { who: email, now: now() + index, previous });
      if (error) { errors.push(op === 'bulk' ? `Fila ${index + 1}: ${error}` : error); return; }
      items = upsertRequest(items, item);
      saved.push(item);
    });
    if (!saved.length) return { status: 400, body: { error: errors[0] || 'Nada para guardar.', errors } };
    const list = await writeImport(store, items);
    return { status: 200, body: { ok: true, items: list, saved, errors } };
  }
  if (op === 'remove') {
    const id = String(request.body?.id || '');
    const items = await readImport(store);
    if (!items.some((item) => item.id === id)) return { status: 404, body: { error: 'Esa solicitud ya no existe.' } };
    const list = await writeImport(store, items.filter((item) => item.id !== id));
    return { status: 200, body: { ok: true, items: list } };
  }
  return { status: 400, body: { error: 'Operación desconocida.' } };
}
