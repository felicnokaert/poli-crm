// Dólar billete vendedor del Banco Nación (mismo lector que el cotizador: api/bna-dollar.js de poliplast-cotizador).
// Lo usa Productos (precio de lista en USD → pesos). Dato público; se guarda 15 minutos en el CDN.
const BNA_URL = 'https://www.bna.com.ar/Personas';

function parseNumber(value) {
  const number = Number(String(value).replace(/\./g, '').replace(',', '.').trim());
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function parseBnaHtml(html) {
  const section = String(html).match(/id=["']billetes["'][\s\S]*?<\/table>/i)?.[0];
  if (!section) return null;
  const quotationDate = section.match(/class=["']fechaCot["'][^>]*>\s*([^<]+)</i)?.[1]?.trim();
  const row = section.match(/<tr>\s*<td[^>]*>\s*Dolar U\.S\.A\s*<\/td>\s*<td[^>]*>\s*([^<]+)<\/td>\s*<td[^>]*>\s*([^<]+)<\/td>/i);
  const rate = row ? parseNumber(row[2]) : null;
  const buy = row ? parseNumber(row[1]) : null;
  return rate ? { rate, buy, quotationDate: quotationDate || null } : null;
}

/** Dólar BNA para los procesos del servidor (alertas); null si no se pudo leer. */
export async function fetchBnaRate(http = fetch) {
  try {
    const upstream = await http(BNA_URL, { headers: { 'user-agent': 'Poliplast-CRM/1.0' }, signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) return null;
    return parseBnaHtml(await upstream.text())?.rate || null;
  } catch { return null; }
}

// Dólar de un día (4/12, Felipe: «tipo de cambio de cualquier día»). Sale del historial que ya guarda PoliRecibos
// (recibos.tipo_cambio, BNA billete, un renglón por día hábil). Si ese día no está guardado se dice: nunca se inventa.
// Se lee con la clave del servidor porque la tabla solo la ve quien tiene Cobros, y el dólar BNA es un dato público.
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const minus = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) - days * 86400000).toISOString().slice(0, 10);

export async function dollarOnDate(fecha, environment = process.env, http = fetch) {
  if (!ISO.test(String(fecha || '')) || Number.isNaN(Date.parse(`${fecha}T12:00:00Z`))) return { status: 400, body: { error: 'Fecha inválida (AAAA-MM-DD).' } };
  if (!environment.SUPABASE_URL || !environment.SUPABASE_SERVICE_ROLE_KEY) return { status: 503, body: { error: 'Historial del dólar no disponible.' } };
  const key = environment.SUPABASE_SERVICE_ROLE_KEY;
  const url = `${environment.SUPABASE_URL}/rest/v1/tipo_cambio?select=fecha,venta&fecha=lte.${fecha}&fecha=gte.${minus(fecha, 10)}&order=fecha.desc&limit=1`;
  try {
    const upstream = await http(url, { headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'recibos' }, signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
    const rows = await upstream.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    const venta = row ? Number(row.venta) : null;
    const valid = row && Number.isFinite(venta) && venta > 0;
    const found = Boolean(valid && row.fecha === fecha);
    return { status: 200, body: { fecha, found, rate: found ? venta : null, previous: valid && !found ? { fecha: row.fecha, rate: venta } : null, source: 'BNA · Dólar billete vendedor (guardado por Cobros)' } };
  } catch (error) {
    return { status: 502, body: { error: `No se pudo leer el historial (${String(error?.message || error).slice(0, 80)}).` } };
  }
}

// Historial de un rango (04/12, Control de tipo de cambio de Facturación): {fecha, compra, venta} de cada día guardado.
// Máximo 120 días. Mismo dato público que dollarOnDate.
export async function dollarRange(desde, hasta, environment = process.env, http = fetch) {
  const ok = (d) => ISO.test(String(d || '')) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`));
  if (!ok(desde) || !ok(hasta) || desde > hasta) return { status: 400, body: { error: 'Rango inválido (desde y hasta AAAA-MM-DD).' } };
  if ((Date.parse(hasta) - Date.parse(desde)) / 86400000 > 120) return { status: 400, body: { error: 'Máximo 120 días.' } };
  if (!environment.SUPABASE_URL || !environment.SUPABASE_SERVICE_ROLE_KEY) return { status: 503, body: { error: 'Historial del dólar no disponible.' } };
  const key = environment.SUPABASE_SERVICE_ROLE_KEY;
  const url = `${environment.SUPABASE_URL}/rest/v1/tipo_cambio?select=fecha,compra,venta&fuente=eq.BNA_BILLETE&fecha=gte.${desde}&fecha=lte.${hasta}&order=fecha.asc&limit=200`;
  try {
    const upstream = await http(url, { headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'recibos' }, signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
    const rows = await upstream.json();
    const list = (Array.isArray(rows) ? rows : []).map((row) => ({ fecha: row.fecha, compra: Number(row.compra) || null, venta: Number(row.venta) || null })).filter((row) => row.venta > 0);
    return { status: 200, body: { desde, hasta, rates: list, source: 'BNA · Dólar billete (guardado por Cobros)' } };
  } catch (error) {
    return { status: 502, body: { error: `No se pudo leer el historial (${String(error?.message || error).slice(0, 80)}).` } };
  }
}

export async function bnaDollarHandler(request, response, http = fetch, environment = process.env) {
  if (request?.query?.desde || request?.query?.hasta) {
    const { status, body } = await dollarRange(String(request.query.desde || ''), String(request.query.hasta || ''), environment, http);
    if (status === 200) response.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');
    return response.status(status).json(body);
  }
  if (request?.query?.fecha) {
    const { status, body } = await dollarOnDate(String(request.query.fecha), environment, http);
    if (status === 200) response.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');
    return response.status(status).json(body);
  }
  try {
    const upstream = await http(BNA_URL, { headers: { 'user-agent': 'Poliplast-CRM/1.0' } });
    if (!upstream.ok) throw new Error(`BNA respondió ${upstream.status}`);
    const parsed = parseBnaHtml(await upstream.text());
    if (!parsed) throw new Error('No se encontró la cotización vendedor billete');
    response.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600');
    return response.status(200).json({ ...parsed, source: 'BNA · Dólar billete vendedor', fetchedAt: new Date().toISOString() });
  } catch (error) {
    return response.status(502).json({ error: error instanceof Error ? error.message : 'No se pudo consultar BNA' });
  }
}

// 04/12: el historial diario del dólar (recibos.tipo_cambio, BNA billete) lo guardaba el cron de PoliRecibos, que dejó de
// andar con la mudanza de base. Lo guarda el CRM en el cron de alertas (cada hora de día). Fecha = la de la cotización
// del BNA (fechaCot «4/12/2026»), así un sábado no guarda el valor del viernes con fecha de sábado. Upsert fecha+fuente.
export function quotationIso(text) {
  const m = String(text || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export async function saveBnaDay(environment = process.env, http = fetch) {
  if (!environment.SUPABASE_URL || !environment.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, reason: 'sin-base' };
  let parsed = null;
  try {
    const upstream = await http(BNA_URL, { headers: { 'user-agent': 'Poliplast-CRM/1.0' }, signal: AbortSignal.timeout(8000) });
    if (upstream.ok) parsed = parseBnaHtml(await upstream.text());
  } catch { parsed = null; }
  const fecha = quotationIso(parsed?.quotationDate);
  if (!parsed?.rate || !parsed?.buy || !fecha) return { ok: false, reason: 'sin-cotizacion' };
  const key = environment.SUPABASE_SERVICE_ROLE_KEY;
  const row = { fecha, fuente: 'BNA_BILLETE', compra: parsed.buy, venta: parsed.rate, manual: false };
  try {
    const res = await http(`${environment.SUPABASE_URL}/rest/v1/tipo_cambio?on_conflict=fecha,fuente`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Content-Profile': 'recibos', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([row]),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? { ok: true, ...row } : { ok: false, reason: `HTTP ${res.status}` };
  } catch (error) {
    return { ok: false, reason: String(error?.message || error).slice(0, 80) };
  }
}
