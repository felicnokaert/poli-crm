// Datos de los controles del «agente contador» del lado del servidor (05/12). Lo usan las alertas (Qué atender hoy) y
// la Mesa chica (Administración y finanzas). Solo lee la copia de Contabilium y el historial del dólar BNA que guarda
// Cobros (recibos.tipo_cambio). Nunca escribe en Contabilium. La lógica está en src/control-comprobantes.mjs.
import { dollarRange } from './bna-dollar.mjs';
import { runControles } from '../src/control-comprobantes.mjs';

const PAGE = 1000;
const COLUMNS = 'company,id,tipo,numero,fecha,cliente,total,neto,saldo,moneda,tc,asociado';
// Sin las columnas rápidas (migración 20261202 sin aplicar), las mismas desde el JSON.
const SLOW = 'company,id,tipo,numero,fecha,cliente,total,saldo,moneda:raw->>IDMoneda,tc:raw->>TipoDeCambio,asociado:raw->>IdComprobanteAsociado';
const isoMinus = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) - days * 86400000).toISOString().slice(0, 10);

async function readRows(store, columns, desde) {
  const rows = [];
  for (let offset = 0; offset < 15000; offset += PAGE) {
    const page = await store.select(`contabilium_comprobantes?select=${encodeURIComponent(columns)}&fecha=gte.${desde}&order=fecha.desc,id.asc&limit=${PAGE}&offset=${offset}`);
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

/** Comprobantes de `days` días, facturas citadas más viejas y el dólar BNA de cada día. */
export async function loadControlData(store, { environment = process.env, http = fetch, now = Date.now(), days = 60 } = {}) {
  const hasta = new Date(now - 3 * 3600000).toISOString().slice(0, 10); // día argentino
  const desde = isoMinus(hasta, days);
  let rows;
  try { rows = await readRows(store, COLUMNS, desde); } catch { rows = await readRows(store, SLOW, desde); }
  const have = new Set(rows.map((row) => String(row.id)));
  const ids = [...new Set(rows.map((row) => String(row.asociado || '')).filter((id) => id && id !== '0' && !have.has(id)))];
  const related = [];
  for (let i = 0; i < ids.length; i += 150) {
    try { related.push(...await store.select(`contabilium_comprobantes?select=company,id,tipo,numero,fecha,tc,moneda,total&id=in.(${ids.slice(i, i + 150).join(',')})`)); } catch { /* sigue sin esa tanda */ }
  }
  const { status, body } = await dollarRange(isoMinus(desde, 10), hasta, environment, http);
  return { rows, related, rates: status === 200 ? body.rates : [], ratesError: status === 200 ? '' : body?.error || `HTTP ${status}`, desde, hasta };
}

/** Los tres controles listos (tipo de cambio, importes y punto de venta). */
export async function controlesFromStore(store, options = {}) {
  const data = await loadControlData(store, options);
  return { ...runControles(data.rows, { rates: data.rates, related: data.related }), desde: data.desde, hasta: data.hasta, ratesError: data.ratesError };
}
