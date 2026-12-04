// Compras → «Subir orden o factura del proveedor» (30/11, Felipe: «podemos tener la inteligencia necesaria de subirle
// una orden de compra a mano, como hacemos con los remitos, al igual que una compra o factura de proveedor»).
// Contabilium no deja leer compras ni órdenes de compra por API (404), así que se sube el PDF o la foto y la IA saca
// proveedor, número, fecha, moneda y renglones. NO guarda nada: devuelve un borrador que la persona revisa en la app.
import { scopeFor, scopeHasModule } from './assistant-scope.mjs';

export const API = 'https://api.anthropic.com/v1/messages';
export const READER_MODEL = 'claude-sonnet-5-5';
export const MAX_BYTES = 3 * 1024 * 1024; // Vercel corta los pedidos de más de 4,5 MB (el base64 suma un tercio)
export const MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export const READER_PROMPT = [
  'Leés documentos de compra de una empresa argentina (Grupo Poliplast). Lo que manda un PROVEEDOR es un presupuesto (con sus condiciones), una factura o un remito.',
  'La orden de compra la emite Grupo Poliplast (no el proveedor): marcá «orden_compra» solo si el documento dice que lo emite Poliplast.',
  'Devolvé SOLO un objeto JSON, sin texto alrededor, con esta forma:',
  '{"tipo":"presupuesto|factura|remito|orden_compra|otro","proveedor":"","cuit":"","numero":"","fecha":"AAAA-MM-DD","moneda":"USD|ARS","items":[{"sku":"","nombre":"","cantidad":0,"unidad":"","costo_unitario":null}],"total":null,"condiciones":"","notas":""}',
  'Reglas: copiá los datos tal cual figuran; si algo no está o no se lee, dejalo vacío o null (nunca inventes).',
  '«sku» es el código del artículo si figura. «costo_unitario» es el precio unitario SIN IVA; si solo hay precio con IVA, ponelo y aclaralo en notas.',
  'Moneda: «U$S», «USD» o «dólares» = USD; «$» o pesos = ARS. Números con formato argentino (1.234,56) van como 1234.56.',
  '«condiciones»: lo que pone el proveedor sobre forma y plazo de pago, plazo de entrega, validez de la oferta y flete, en pocas palabras.',
  'Si hay bonificación por renglón, el costo_unitario ya va con la bonificación aplicada. Ignorá renglones de flete, percepciones e impuestos (anotalos en notas).',
].join('\n');

export function canUseCompras(scope) {
  return scopeHasModule(scope, 'compras');
}

export function fileBlock(mime, data) {
  if (mime === 'application/pdf') return { type: 'document', source: { type: 'base64', media_type: mime, data } };
  return { type: 'image', source: { type: 'base64', media_type: mime, data } };
}

export const num = (value) => {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value).replace(/[^\d,.-]/g, '');
  if (/,\d{1,4}$/.test(text)) text = text.replace(/\./g, '').replace(',', '.');
  else text = text.replace(/,/g, '');
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
};
export const str = (value, max = 200) => String(value ?? '').trim().slice(0, max);

/** Texto de la IA → borrador limpio (o null si no hay JSON). */
export function parseReading(text = '') {
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return null;
  let raw;
  try { raw = JSON.parse(match[0]); } catch { return null; }
  const currency = /ars|\$(?!s)|peso/i.test(String(raw.moneda || '')) && !/usd|u\$s|d[oó]lar/i.test(String(raw.moneda || '')) ? 'ARS' : 'USD';
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 200).map((item) => ({
    sku: str(item?.sku, 60),
    name: str(item?.nombre ?? item?.name, 200),
    quantity: num(item?.cantidad ?? item?.quantity),
    unit: str(item?.unidad ?? item?.unit, 20),
    unit_cost: num(item?.costo_unitario ?? item?.unit_cost),
  })).filter((item) => item.name || item.sku);
  const date = str(raw.fecha, 10);
  return {
    kind: str(raw.tipo, 20) || 'otro',
    supplier: str(raw.proveedor, 160),
    cuit: str(raw.cuit, 20).replace(/[^\d]/g, ''),
    number: str(raw.numero, 60),
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
    currency,
    items,
    total: num(raw.total),
    terms: str(raw.condiciones, 400),
    notes: str(raw.notas, 600),
  };
}

/** Valida el archivo del pedido ({ mime, file en base64 }). Devuelve { mime, data } o { error: { status, body } }. */
export function fileFromRequest(request) {
  const mime = String(request.body?.mime || '').toLowerCase();
  const data = String(request.body?.file || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!MIMES.has(mime)) return { error: { status: 400, body: { error: 'Subí un PDF o una foto (JPG, PNG o WEBP).' } } };
  if (!data) return { error: { status: 400, body: { error: 'Falta el archivo.' } } };
  if (data.length * 0.75 > MAX_BYTES) return { error: { status: 413, body: { error: 'El archivo pesa más de 3 MB: achicalo o sacale una foto.' } } };
  return { mime, data };
}

/** Manda el archivo a la IA con un prompt y devuelve { text } o { error: { status, body } }. Lo usan Compras y Gastos. */
export async function readWithAi({ environment, http, system, mime, data, ask, model, maxTokens = 8000, tag = 'purchase-read', timeoutMs = 50000 }) {
  if (!environment.ANTHROPIC_API_KEY) return { error: { status: 503, body: { error: 'Falta la clave de la IA en el servidor.' } } };
  const payload = {
    model,
    max_tokens: maxTokens,
    output_config: { effort: 'low' },
    system,
    messages: [{ role: 'user', content: [fileBlock(mime, data), { type: 'text', text: ask }] }],
  };
  const headers = { 'Content-Type': 'application/json', 'x-api-key': environment.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', ...(environment.ANTHROPIC_WORKSPACE_ID ? { 'anthropic-workspace-id': environment.ANTHROPIC_WORKSPACE_ID } : {}) };
  let body = null;
  try {
    const response = await http(API, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(timeoutMs) });
    body = await response.json().catch(() => null);
    if (!response.ok) {
      console.error(tag, response.status, body?.error?.type);
      return { error: { status: 502, body: { error: `La IA no pudo leerlo (${response.status}${body?.error?.message ? `: ${body.error.message}` : ''}).` } } };
    }
  } catch (error) {
    return { error: { status: 504, body: { error: `La IA tardó demasiado: ${error?.message || error}` } } };
  }
  if (body?.stop_reason === 'refusal') return { error: { status: 422, body: { error: 'La IA no quiso leer este archivo.' } } };
  // usage y stop_reason: Cobros anota el costo de cada lectura (tope mensual) y reintenta si se cortó.
  return { text: (body?.content || []).filter((block) => block.type === 'text').map((block) => block.text).join('\n'), usage: body?.usage || null, stopReason: body?.stop_reason || '' };
}

export async function purchaseReadAdmin(request, environment = process.env, http = fetch, { authenticate, scope = scopeFor } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!canUseCompras(await scope(caller.email, environment, http))) return { status: 403, body: { error: 'Tu usuario no tiene el módulo Compras.' } };
  // 4/12: lista de proveedores de Contabilium (solo lee) para completar CUIT y contacto en Compras → Proveedores.
  if (request.body?.op === 'proveedores') {
    const { supplierDirectory } = await import('./contabilium-proveedores.mjs');
    const result = await supplierDirectory(environment, http);
    return { status: result.rows.length || !result.errors.length ? 200 : 502, body: { ok: Boolean(result.rows.length), ...result } };
  }
  const file = fileFromRequest(request);
  if (file.error) return file.error;
  const result = await readWithAi({ environment, http, system: READER_PROMPT, mime: file.mime, data: file.data, ask: 'Leé este documento del proveedor y devolvé el JSON.', model: environment.PURCHASE_READER_MODEL || READER_MODEL });
  if (result.error) return result.error;
  const reading = parseReading(result.text);
  if (!reading) return { status: 422, body: { error: 'No se pudo entender el documento. Probá con una foto más clara o el PDF original.' } };
  return { status: 200, body: { ok: true, reading, file: str(request.body?.name, 120) } };
}
