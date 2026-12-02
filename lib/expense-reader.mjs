// Gastos → «Leer el ticket con IA» (02/12). Se sube la foto o el PDF del ticket o factura del gasto y la IA saca fecha,
// proveedor, CUIT, número, total, IVA y una categoría sugerida. NO guarda nada: la persona revisa y confirma.
// Mismo camino que Compras (lib/purchase-reader.mjs), con su propio permiso (módulo «gastos»).
import { scopeFor, scopeHasModule } from './assistant-scope.mjs';
import { READER_MODEL, fileFromRequest, num, readWithAi, str } from './purchase-reader.mjs';

export const EXPENSE_CATEGORIES = ['envios', 'combustible', 'luz', 'gas', 'agua', 'grupo-electrogeno', 'viaticos', 'comida', 'indumentaria', 'alquiler', 'mantenimiento', 'sueldos', 'impuestos', 'servicios', 'publicidad', 'varios'];

export const EXPENSE_PROMPT = [
  'Leés tickets y facturas de GASTOS de una empresa argentina (Grupo Poliplast): nafta, fletes, luz, gas, comida, alquiler, etc.',
  'Devolvé SOLO un objeto JSON, sin texto alrededor, con esta forma:',
  '{"tipo":"ticket|factura|otro","proveedor":"","cuit":"","numero":"","fecha":"AAAA-MM-DD","moneda":"ARS|USD","total":null,"iva":null,"categoria":"","detalle":""}',
  'Reglas: copiá los datos tal cual figuran; si algo no está o no se lee, dejalo vacío o null (nunca inventes).',
  '«total» es el importe final pagado (con IVA). «iva» es la suma del IVA discriminado (21 %, 10,5 %, 27 %); si no está discriminado, null.',
  '«cuit» es el del EMISOR (quien vende), no el del comprador.',
  `«categoria» es una de: ${EXPENSE_CATEGORIES.join(', ')}. Si no estás seguro, «varios».`,
  '«detalle» es una línea corta de qué se compró (ej. «nafta súper 40 L»).',
  'Moneda: «U$S», «USD» o «dólares» = USD; «$» o pesos = ARS. Números con formato argentino (1.234,56) van como 1234.56.',
].join('\n');

/** Texto de la IA → borrador limpio (o null si no hay JSON). */
export function parseExpense(text = '') {
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return null;
  let raw;
  try { raw = JSON.parse(match[0]); } catch { return null; }
  const date = str(raw.fecha, 10);
  const kind = str(raw.tipo, 20).toLowerCase();
  const category = str(raw.categoria, 40).toLowerCase();
  const total = num(raw.total);
  const iva = num(raw.iva);
  return {
    kind: ['ticket', 'factura'].includes(kind) ? kind : 'otro',
    supplier: str(raw.proveedor, 160),
    cuit: str(raw.cuit, 20).replace(/[^\d]/g, ''),
    number: str(raw.numero, 60),
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
    currency: /usd|u\$s|d[oó]lar/i.test(String(raw.moneda || '')) ? 'USD' : 'ARS',
    total: total != null && total >= 0 ? total : null,
    iva: iva != null && iva >= 0 && (total == null || iva <= total) ? iva : null,
    category: EXPENSE_CATEGORIES.includes(category) ? category : 'varios',
    detail: str(raw.detalle, 200),
  };
}

export async function expenseReadAdmin(request, environment = process.env, http = fetch, { authenticate, scope = scopeFor } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  if (!scopeHasModule(await scope(caller.email, environment, http), 'gastos')) return { status: 403, body: { error: 'Tu usuario no tiene el módulo Gastos.' } };
  const file = fileFromRequest(request);
  if (file.error) return file.error;
  const result = await readWithAi({ environment, http, system: EXPENSE_PROMPT, mime: file.mime, data: file.data, ask: 'Leé este ticket o factura de gasto y devolvé el JSON.', model: environment.EXPENSE_READER_MODEL || environment.PURCHASE_READER_MODEL || READER_MODEL, maxTokens: 2000, tag: 'expense-read' });
  if (result.error) return result.error;
  const reading = parseExpense(result.text);
  if (!reading) return { status: 422, body: { error: 'No se pudo entender el ticket. Probá con una foto más clara o el PDF original.' } };
  return { status: 200, body: { ok: true, reading } };
}
