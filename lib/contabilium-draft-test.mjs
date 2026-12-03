// 3/12 (Felipe: «Factura borrador OK»): UNA sola prueba de POST /api/comprobantes/crear para saber si la API guarda la
// factura como BORRADOR (número XXXX-00000000, sin CAE) o la emite. Evidencia previa (docs/PLAN_FACTURA_BORRADOR.md):
// Contabilium guarda borradores (3 en el PV 0011 de POLIPLAST, Cae null) y dos clientes públicos de la API
// (contabilium-mcp y laravel-contabilium) usan crear = borrador y una llamada APARTE para emitir
// (GET /api/comprobantes/emitirFE?id=…) o emitirFECobrada para emitir directo. Este módulo:
// - nunca llama a emitirFE, emitirFECobrada ni obtenerPdf, ni hace PUT/DELETE;
// - corre UNA vez (candado en crm_system_status key contabilium-draft-test); después solo relee el resultado;
// - pide la frase de confirmación exacta y solo un administrador fijo;
// - después de crear, relee el comprobante y dice si quedó borrador o EMITIDO (si emitió: hacer nota de crédito a mano).
export const DRAFT_TEST_KEY = 'contabilium-draft-test';
export const DRAFT_TEST_CONFIRM = 'PRUEBA BORRADOR NO EMITIR';
export const DRAFT_TEST_REF = 'PRUEBA BORRADOR CLAUDE 03/12 - NO EMITIR';
const API = 'https://rest.contabilium.com';
const TIMEOUT = 15000;

// Valores de partida (leídos de contabilium_comprobantes/clientes el 3/12): PV 0011 «FE Resinplast» = id interno
// 112391; Consumidor Final de POLIPLAST = 90432522 (CUIT 0000000000000); pincel P1001 (USD ~1,71 neto).
export const DRAFT_TEST_DEFAULTS = { puntoVenta: 112391, idCliente: 90432522, codigo: 'P1001', precioNeto: 2800, iva: 21 };

export function draftBody({ puntoVenta, idCliente, concepto, precioNeto, iva, fecha }) {
  return {
    IdCliente: idCliente,
    TipoFc: 'FCB',
    Modo: 'E',
    PuntoVenta: puntoVenta,
    TipoConcepto: 3,
    CondicionVenta: 'Efectivo',
    Inventario: 0,
    FechaEmision: `${fecha}T00:00:00`,
    FechaVencimiento: `${fecha}T00:00:00`,
    Observaciones: DRAFT_TEST_REF,
    RefExterna: DRAFT_TEST_REF,
    Items: [{ IdConcepto: concepto.Id || null, Codigo: concepto.Codigo || '', Concepto: concepto.Nombre || 'Prueba', Cantidad: 1, PrecioUnitario: precioNeto, Iva: iva, Bonificacion: 0 }],
  };
}

/** Borrador = sin CAE y número terminado en -00000000. Cualquier otra cosa se trata como EMITIDO. */
export function draftVerdict(detail) {
  const cae = String(detail?.Cae ?? detail?.CAE ?? '').trim();
  const numero = String(detail?.Numero ?? '');
  if (!detail) return { estado: 'no se pudo leer', cae: null, numero: null };
  if (!cae && /-0{8}$/.test(numero)) return { estado: 'borrador', cae: null, numero };
  if (!cae && !numero) return { estado: 'borrador (sin número)', cae: null, numero };
  return { estado: 'EMITIDO', cae: cae || null, numero };
}

const forbidden = /emitirFE|emitirFECobrada|obtenerPdf|autorizar|obtenerCAE/i;

export async function runDraftTest({ credentials, token, http, store, confirm, now = Date.now, overrides = {} }) {
  const previous = (await store.select(`crm_system_status?key=eq.${DRAFT_TEST_KEY}&select=detail`).catch(() => []))[0]?.detail;
  if (previous?.attempted) return { alreadyDone: true, ...previous };
  if (confirm !== DRAFT_TEST_CONFIRM) return { error: `Falta la confirmación exacta: «${DRAFT_TEST_CONFIRM}».` };
  if (!credentials) return { error: 'faltan las claves de POLIPLAST en Vercel' };
  const options = { ...DRAFT_TEST_DEFAULTS, ...overrides };
  const accessToken = await token(credentials, http);
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };
  const call = async (path, init = {}) => {
    if (forbidden.test(path)) throw new Error('Ruta prohibida en la prueba de borrador.');
    if (init.method && !['GET', 'POST'].includes(init.method)) throw new Error('Solo GET y un POST.');
    const response = await http(`${API}${path}`, { ...init, headers: { ...headers, ...(init.headers || {}) }, signal: AbortSignal.timeout(TIMEOUT) });
    const text = await response.text().catch(() => '');
    let json = null; try { json = JSON.parse(text); } catch { /* texto */ }
    return { status: response.status, ok: response.ok, json, text: text.slice(0, 400) };
  };
  // 1. Producto: el concepto por código (lectura).
  const search = await call(`/api/conceptos/search?filtro=${encodeURIComponent(options.codigo)}&page=1&pageSize=10`);
  const concepto = (search.json?.Items || []).find((item) => String(item.Codigo || '').toUpperCase() === options.codigo.toUpperCase());
  if (!concepto) return { error: `No encontré el producto ${options.codigo} en Contabilium (HTTP ${search.status}).` };
  const fecha = new Date(now() - 3 * 3600000).toISOString().slice(0, 10);
  const body = draftBody({ ...options, concepto, fecha });
  // 2. Candado ANTES del POST: aunque se corte la función, no se vuelve a intentar.
  const at = new Date(now()).toISOString();
  await store.upsert('crm_system_status', [{ key: DRAFT_TEST_KEY, ok: false, last_run_at: at, detail: { at, attempted: true, stage: 'enviando', body } }]);
  // 3. La única escritura.
  const created = await call('/api/comprobantes/crear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const id = typeof created.json === 'number' ? created.json : Number(created.json?.Id || created.json?.id || created.json) || null;
  // 4. Releer lo creado.
  let detail = null; let readStatus = 0;
  if (id) { const read = await call(`/api/comprobantes/${id}`); readStatus = read.status; detail = read.json; }
  const verdict = id ? draftVerdict(detail) : { estado: created.ok ? 'creado sin id' : 'rechazado', cae: null, numero: null };
  const result = {
    at, attempted: true, stage: 'terminado', body,
    crear: { status: created.status, respuesta: created.json ?? created.text },
    id, readStatus, verdict,
    leido: detail ? { Numero: detail.Numero, Cae: detail.Cae ?? null, Modo: detail.Modo, TipoFc: detail.TipoFc, PuntoVenta: detail.PuntoVenta, RefExterna: detail.RefExterna, ImporteTotalNeto: detail.ImporteTotalNeto, FechaAlta: detail.FechaAlta } : null,
    aviso: verdict.estado === 'EMITIDO' ? `QUEDÓ EMITIDO (${verdict.numero}, CAE ${verdict.cae}): Felipe tiene que hacer la nota de crédito en Contabilium. No se hizo nada más.` : undefined,
  };
  await store.upsert('crm_system_status', [{ key: DRAFT_TEST_KEY, ok: verdict.estado.startsWith('borrador'), last_run_at: at, detail: result }]);
  return result;
}
