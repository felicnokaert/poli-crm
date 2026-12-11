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
  '{"tipo":"presupuesto|factura|ticket|remito|orden_compra|otro","clase":"mercaderia|gasto|servicio","rubro":"","letra":"A|B|C|E|M|","proveedor":"","cuit":"","numero":"","fecha":"AAAA-MM-DD","moneda":"USD|ARS","items":[{"sku":"","nombre":"","cantidad":0,"unidad":"","costo_unitario":null,"iva":"21|10.5|27|0|exento|","impuesto_interno":null}],"neto_total":null,"iva_total":null,"iva_alicuotas":[{"alicuota":"21|10.5|27","neto":null,"iva":null}],"percepciones":[{"tipo":"","importe":null}],"retenciones":[{"tipo":"","importe":null}],"otros_costos":[{"concepto":"","importe":null}],"importacion":{"flete":null,"seguro":null,"derechos":null,"tasa_estadistica":null,"despachante":null,"gastos_puerto":null,"flete_interno":null,"iva_aduana":null,"iva_adicional":null,"percepcion_ganancias":null,"percepcion_iibb":null,"tipo_cambio":null},"total":null,"tipo_cambio":null,"orden_compra":"","remito":"","condiciones":"","notas":""}',
  'Reglas: copiá los datos tal cual figuran; si algo no está o no se lee, dejalo vacío o null (nunca inventes).',
  '«sku» es el código del artículo si figura. «costo_unitario» es el precio unitario SIN IVA; si solo hay precio con IVA, ponelo y aclaralo en notas.',
  'Moneda: «U$S», «USD» o «dólares» = USD; «$» o pesos = ARS. Números con formato argentino (1.234,56) van como 1234.56.',
  // 11/12 (Felipe y Diego): moneda y tipo de cambio. Ej. UNIPLAST: factura en pesos que dice «TC $1650.0 del día 9/12/26».
  '«tipo_cambio»: si el comprobante dice un tipo de cambio o cotización del dólar (TC, T.C., cotización, dólar BNA), poné ese número (1650.0 → 1650); si no, null. «orden_compra»: el número de NUESTRA orden de compra que nombra el comprobante (O/C, OC, Orden de compra), solo el número. «remito»: el número de remito que nombra, si figura.',
  '«condiciones»: lo que pone el proveedor sobre forma y plazo de pago, plazo de entrega, validez de la oferta y flete, en pocas palabras.',
  'Si hay bonificación por renglón, el costo_unitario ya va con la bonificación aplicada.',
  'IMPUESTOS (para el costo real): «letra» es la letra de la factura (A, B, C, E o M) si figura. Por renglón, «iva» es la alícuota de ese producto (21, 10.5, 27, 0 o exento) solo si figura o es la única del comprobante; «impuesto_interno» es el importe POR UNIDAD si está discriminado. «neto_total» e «iva_total» son los del pie del comprobante.',
  'Percepciones (IVA, IIBB de cada provincia, Ganancias) van en «percepciones» con su tipo tal cual (ej. «Percepción IIBB ARBA»). Retenciones en «retenciones». Flete, envío y otros cargos que NO son productos van en «otros_costos» (no como items).',
  // 06/12 (Felipe: «subir nuestros comprobantes de compra y que en la foto misma detecte qué es»).
  'CLASIFICACIÓN (comprobantes de compra de Poliplast: facturas, tickets, remitos): «clase» es «mercaderia» si se compraron productos para vender o fabricar (químicos, resinas, baldes, envases, insumos de producción), «gasto» si es un gasto de la empresa (nafta, comida, ropa de trabajo, librería, repuestos de mantenimiento, fletes) y «servicio» si se paga un servicio (luz, gas, agua, internet, teléfono, alquiler, honorarios, mantenimiento contratado). «rubro» es uno de: combustible, indumentaria, servicios, mantenimiento, fletes, libreria, comida, otros (vacío si es mercadería). Un ticket de estación de servicio es gasto de combustible.',
  '«iva_alicuotas»: el IVA discriminado por alícuota tal como figura en el pie (neto gravado e IVA de cada alícuota: 21, 10.5, 27). Si no está discriminado (ticket, factura B o C), dejalo vacío.',
  'IMPORTACIÓN: si es una importación (despacho de aduana, liquidación del despachante, factura comercial del exterior, FOB/CIF), completá «importacion» con los importes que figuren (flete internacional, seguro, derechos de importación, tasa estadística, honorarios del despachante, gastos de puerto o depósito fiscal, flete interno, IVA de aduana, IVA adicional, percepciones de Ganancias e IIBB) y el tipo de cambio del despacho. Si no es importación, dejalo todo en null. Nunca inventes un importe ni una alícuota.',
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
    // 07/12: impuestos del renglón (solo si la IA los vio).
    taxes: lineTaxesOf(item),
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
    // 11/12: tipo de cambio que dice el comprobante y la orden de compra / remito que nombra.
    exchangeRate: (() => { const value = num(raw.tipo_cambio ?? raw.importacion?.tipo_cambio); return value != null && value > 1 ? value : null; })(),
    orderRef: str(raw.orden_compra, 40),
    remito: str(raw.remito, 40),
    notes: str(raw.notas, 600),
    // 07/12 (costo real): letra, totales, percepciones, retenciones, otros cargos e importación.
    letter: /^[ABCEM]$/i.test(str(raw.letra, 2)) ? str(raw.letra, 2).toUpperCase() : '',
    taxes: {
      neto: num(raw.neto_total),
      iva: num(raw.iva_total),
      percepciones: amountsOf(raw.percepciones, 'tipo'),
      retenciones: amountsOf(raw.retenciones, 'tipo'),
      otros: amountsOf(raw.otros_costos, 'concepto'),
    },
    import: importOf(raw.importacion),
    // 06/12: comprobantes de compra (Compras → «Subir comprobante de compra»).
    clase: CLASES.has(str(raw.clase, 20).toLowerCase()) ? str(raw.clase, 20).toLowerCase() : '',
    rubro: RUBROS.has(plainWord(raw.rubro)) ? plainWord(raw.rubro) : '',
    ivaRates: ivaRatesOf(raw.iva_alicuotas),
  };
}

const CLASES = new Set(['mercaderia', 'gasto', 'servicio']);
const RUBROS = new Set(['combustible', 'indumentaria', 'servicios', 'mantenimiento', 'fletes', 'libreria', 'comida', 'otros']);
const plainWord = (value) => str(value, 40).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function ivaRatesOf(list) {
  return (Array.isArray(list) ? list : []).slice(0, 6).map((row) => {
    const rate = String(row?.alicuota ?? '').replace(',', '.').replace('%', '').trim();
    return { rate: ['21', '10.5', '27'].includes(String(Number(rate))) ? String(Number(rate)) : '', neto: num(row?.neto), iva: num(row?.iva) };
  }).filter((row) => row.rate && (row.iva != null || row.neto != null));
}

const IVA_OK = new Set(['21', '10.5', '27', '0', 'exento']);
function lineTaxesOf(item = {}) {
  const ivaText = String(item?.iva ?? '').trim().toLowerCase().replace(',', '.').replace('%', '').trim();
  const iva = /exent|no grav/.test(ivaText) ? 'exento' : IVA_OK.has(ivaText) ? ivaText : IVA_OK.has(String(Number(ivaText))) && ivaText !== '' ? String(Number(ivaText)) : '';
  const imp = num(item?.impuesto_interno);
  const out = {};
  if (iva) out.iva = iva;
  if (imp != null && imp > 0) out.imp_interno = imp;
  return out;
}
function amountsOf(list, labelKey) {
  return (Array.isArray(list) ? list : []).slice(0, 20).map((row) => ({ [labelKey]: str(row?.[labelKey] ?? row?.tipo ?? row?.concepto, 80), importe: num(row?.importe ?? row?.amount) })).filter((row) => row.importe != null && row.importe !== 0);
}
const IMPORT_FIELDS = ['flete', 'seguro', 'derechos', 'tasa_estadistica', 'despachante', 'gastos_puerto', 'flete_interno', 'iva_aduana', 'iva_adicional', 'percepcion_ganancias', 'percepcion_iibb', 'tipo_cambio'];
function importOf(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  for (const field of IMPORT_FIELDS) { const value = num(raw[field]); if (value != null && value > 0) out[field] = value; }
  return out;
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
export async function readWithAi({ environment, http, system, mime, data, ask, model, maxTokens = 8000, tag = 'purchase-read', timeoutMs = 50000, effort = 'low' }) {
  if (!environment.ANTHROPIC_API_KEY) return { error: { status: 503, body: { error: 'Falta la clave de la IA en el servidor.' } } };
  const payload = {
    model,
    max_tokens: maxTokens,
    output_config: { effort },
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
    // 11/12: queda en el espejo contabilium_proveedores (si la migración está aplicada) para que todos los vean.
    if (result.rows.length) {
      const { saveSupplierDirectory } = await import('./contabilium-compras.mjs');
      result.mirrored = (await saveSupplierDirectory(environment, http, result.rows)).saved;
    }
    return { status: result.rows.length || !result.errors.length ? 200 : 502, body: { ok: Boolean(result.rows.length), ...result } };
  }
  // 11/12: órdenes de compra y comprobantes de compra de Contabilium (SOLO LECTURA): probar rutas y copiar al espejo.
  if (request.body?.op === 'compras-probe') {
    const { probeCompras } = await import('./contabilium-compras.mjs');
    try { return { status: 200, body: { ok: true, ...(await probeCompras(environment, http, { company: str(request.body?.company, 20) || 'POLIPLAST' })) } }; }
    catch (error) { return { status: 502, body: { error: `Contabilium no respondió: ${String(error?.message || error).slice(0, 160)}` } }; }
  }
  if (request.body?.op === 'compras-sync') {
    const { syncCompras } = await import('./contabilium-compras.mjs');
    try { const result = await syncCompras(environment, http); return { status: 200, body: result }; }
    catch (error) { return { status: 502, body: { error: String(error?.message || error).slice(0, 200) } }; }
  }
  // 11/12: «Traer todo de Contabilium» (proveedores, órdenes y compras de las 4 empresas, por tandas; solo lectura).
  if (request.body?.op === 'compras-traer' || request.body?.op === 'compras-traer-estado') {
    const { traerTodo } = await import('./contabilium-compras.mjs');
    try { return { status: 200, body: await traerTodo(environment, http, { reset: request.body?.reset === true, statusOnly: request.body.op === 'compras-traer-estado' }) }; }
    catch (error) { return { status: 502, body: { error: String(error?.message || error).slice(0, 200) } }; }
  }
  const file = fileFromRequest(request);
  if (file.error) return file.error;
  const result = await readWithAi({ environment, http, system: READER_PROMPT, mime: file.mime, data: file.data, ask: 'Leé este documento del proveedor y devolvé el JSON.', model: environment.PURCHASE_READER_MODEL || READER_MODEL });
  if (result.error) return result.error;
  const reading = parseReading(result.text);
  if (!reading) return { status: 422, body: { error: 'No se pudo entender el documento. Probá con una foto más clara o el PDF original.' } };
  return { status: 200, body: { ok: true, reading, file: str(request.body?.name, 120) } };
}
