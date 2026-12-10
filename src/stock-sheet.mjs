import { shownCount } from './stock-model.mjs';
// Hoja de stock completa (28/11, Felipe: «sumame las columnas, páginas, ordenarlo y filtrarlo»; «tienen que estar todos los
// productos»; «que sean productos activos, no impuestos, no fletes, no envíos…»). La base es el CATÁLOGO MAESTRO (la limpieza
// que se hizo con Diego: catalog_variants activas), más lo que se contó en la app de conteo aunque no esté en el catálogo.
// Lo de Contabilium que no está en ninguno de los dos va a «Revisar» (puede ser un producto que se pasó o basura: impuesto,
// flete, cheque…). Ventas de 6/12 meses: cuando el CRM guarde los renglones de las ventas (contabilium_items).

export const normCode = (code = '') => String(code).trim().toUpperCase().replace(/\s+/g, '');
const plain = (text = '') => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Nombres que no son productos (cuando hay nombre): impuestos, fletes, envíos, cheques, gastos, servicios…
const NOT_PRODUCT = /\b(mano de obra|aplicacion|aplicado|servicio|instalacion|impuesto|imp\.? interno|flete|envio|envios|cheque|no sirve|gasto|gastos|percepcion|retencion iibb|interes|intereses|recargo|sena|anticipo|redondeo|bonificacion)\b|\(carrozados?\)/;
export const isNotProduct = (name = '') => NOT_PRODUCT.test(plain(name));

// detail de crm_system_status «contabilium-stock» → mapa CODIGO → { vd, mdq, total, companies: [...] }.
export function contabiliumIndex(detail = {}) {
  const out = new Map();
  for (const [company, data] of Object.entries(detail?.companies || {})) {
    for (const [code, item] of Object.entries(data?.items || {})) {
      const key = normCode(code);
      const current = out.get(key) || { vd: null, mdq: null, gen: null, companies: [], name: '' };
      const depots = item?.d || {};
      if (depots.vd != null) current.vd = (current.vd || 0) + Number(depots.vd);
      if (depots.mdq != null) current.mdq = (current.mdq || 0) + Number(depots.mdq);
      if (depots.gen != null) current.gen = (current.gen || 0) + Number(depots.gen);
      if (!current.companies.includes(company)) current.companies.push(company);
      if (!current.name && item?.n) current.name = item.n;
      out.set(key, current);
    }
  }
  for (const value of out.values()) value.total = value.vd == null && value.mdq == null && value.gen == null ? null : (value.vd || 0) + (value.mdq || 0) + (value.gen || 0);
  return out;
}

// Ventas por código (vista contabilium_ventas_por_codigo, cuando exista) → mapa CODIGO → { u6, u12, last, name }.
export function salesIndex(rows = []) {
  const out = new Map();
  for (const row of rows) {
    const key = normCode(row.codigo);
    if (!key) continue;
    out.set(key, { u1: Number(row.unidades_1m) || 0, u3: Number(row.unidades_3m) || 0, u6: Number(row.unidades_6m) || 0, u12: Number(row.unidades_12m) || 0, last: row.ultima_venta || '', name: row.nombre || '' });
  }
  return out;
}

// catalog: [{ sku, name, family, subfamily }] (activas) · products: pivotStock(...) (contados) · cb: contabiliumIndex(...)
// · sales: salesIndex(...) o null si todavía no hay ventas por producto.
// · apps (28/11): { conteo: Set de SKU de la app de conteo, dosif: Set de Dosificado, esQuimico(sku) } o null si no se leyeron.
export function buildSheet({ catalog = [], products = [], cb = new Map(), sales = null, apps = null } = {}) {
  const rows = new Map();
  for (const item of catalog) {
    const key = normCode(item.sku);
    if (!key || rows.has(key)) continue;
    rows.set(key, { sku: item.sku, name: item.name || item.sku, family: item.family || '', subfamily: item.subfamily || '', vd: null, mdq: null, inCatalog: true, counted: false });
  }
  for (const product of products) {
    const key = normCode(product.sku);
    if (!key) continue;
    const row = rows.get(key) || { sku: product.sku, name: product.name, family: '', subfamily: '', inCatalog: false };
    rows.set(key, { ...row, vd: product.vd || null, mdq: product.mdq || null, counted: Boolean(product.vd || product.mdq), countCategory: product.category || '', countStatus: product.status });
  }
  return [...rows.entries()].map(([key, row]) => {
    const item = cb.get(key);
    const ats = [row.vd?.at, row.mdq?.at].filter(Boolean).sort();
    const status = row.counted ? row.countStatus : 'sin-conteo';
    const sale = sales ? sales.get(key) || { u1: 0, u3: 0, u6: 0, u12: 0, last: '' } : null;
    return {
      ventas: sale ? { 1: sale.u1 || 0, 3: sale.u3 || 0, 6: sale.u6, 12: sale.u12 } : null,
      sales6: sale ? sale.u6 : null,
      sales12: sale ? sale.u12 : null,
      lastSale: sale ? sale.last : '',
      ...row,
      family: row.family || (row.inCatalog ? '' : 'Contado, fuera del catálogo'),
      companies: item?.companies || [],
      cbVd: item?.vd ?? null,
      cbMdq: item?.mdq ?? null,
      cbGen: item?.gen ?? null,
      cbTotal: item?.total ?? null,
      lastAt: ats.pop() || '',
      status: status === 'sin-conteo' || !status ? 'sin-conteo' : status,
      inConteo: apps?.conteo ? row.counted || apps.conteo.has(key) : null,
      inDosif: apps?.dosif && apps.esQuimico?.(row.sku) ? apps.dosif.has(key) : null,
    };
  });
}

// En Contabilium con stock (distinto de 0) y que no está ni en el catálogo ni contado: para que Felipe/Diego decidan.
// Con ventas: también entra lo vendido en 12 meses aunque no tenga stock, y se ordena por ventas (lo que vende primero).
export function reviewList(cb = new Map(), sheet = [], sales = null) {
  const known = new Set(sheet.map((row) => normCode(row.sku)));
  const codes = new Set([...cb.keys(), ...(sales ? sales.keys() : [])]);
  const out = [];
  for (const code of codes) {
    if (known.has(code)) continue;
    const item = cb.get(code) || { vd: null, mdq: null, total: null, companies: [], name: '' };
    const sale = sales?.get(code) || null;
    if (!item.total && !(sale && sale.u12 > 0)) continue;
    const name = sale?.name || item.name || '';
    if (name && isNotProduct(name)) continue;
    out.push({ sku: code, name, companies: item.companies, cbVd: item.vd, cbMdq: item.mdq, cbGen: item.gen ?? null, cbTotal: item.total, sales12: sale ? sale.u12 : null, lastSale: sale?.last || '' });
  }
  return out.sort((a, b) => (b.sales12 ?? -1) - (a.sales12 ?? -1) || Math.abs(b.cbTotal || 0) - Math.abs(a.cbTotal || 0));
}

const STATUS_ORDER = { negativo: -1, sin: 0, poco: 1, hay: 2, 'sin-conteo': 3 };
const countValue = (cell) => (cell ? (cell.kgNow ?? shownCount(cell).value) : null);
const SORTERS = {
  name: (row) => plain(row.name),
  family: (row) => plain(`${row.family} ${row.subfamily}`),
  companies: (row) => plain(row.companies.join(' ')),
  vd: (row) => countValue(row.vd),
  mdq: (row) => countValue(row.mdq),
  cbVd: (row) => row.cbVd,
  cbMdq: (row) => row.cbMdq,
  lastAt: (row) => row.lastAt || null,
  sales12: (row) => row.sales12,
  ventas: (row) => row.ventasSel ?? row.sales12,
  lastSale: (row) => row.lastSale || null,
  status: (row) => STATUS_ORDER[row.status] ?? 9,
  // 01/12 (Stock unificado): precios y costo (vienen en row.precio, ver stock-prices.mjs).
  minorista: (row) => row.precio?.minorista?.usd ?? null,
  contabilium: (row) => row.precio?.contabilium?.usd ?? null,
  mayorista: (row) => row.precio?.mayorista?.usd ?? null,
  costo: (row) => row.precio?.cost?.usd ?? null,
  margen: (row) => row.precio?.margen ?? null,
};
export const SORT_KEYS = Object.keys(SORTERS);

/** 30/11 (Felipe): «Ventas» con el período elegido (1, 3, 6 o 12 meses): meses decide «con ventas» y «sin ventas». */
export const ventasEn = (row, meses = 12) => (row.ventas ? row.ventas[meses] ?? null : meses === 12 ? row.sales12 ?? null : null);
// 5/12 (testeo): Contabilium trae ~1.000 SKU con stock negativo (ventas sin ingreso cargado). «Ocultar stock negativo»
// saca de la hoja los que tienen el total de Contabilium (o algún depósito, si no hay total) por debajo de 0.
export function contabiliumNegativo(row = {}) {
  if (row.cbTotal != null) return Number(row.cbTotal) < 0;
  return [row.cbVd, row.cbMdq, row.cbGen].some((value) => value != null && Number(value) < 0);
}

export function filterSheet(rows = [], { query = '', company = '', family = '', subfamily = '', status = '', meses = 12, hideNegative = false } = {}) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (hideNegative && contabiliumNegativo(row)) return false;
    if (company && !row.companies.includes(company)) return false;
    if (family && row.family !== family) return false;
    if (subfamily && row.subfamily !== subfamily) return false;
    if (status === 'falta' && !(row.status === 'sin' || row.status === 'poco' || row.status === 'negativo')) return false;
    if (status === 'obsoleto' && !(ventasEn(row, meses) != null && ventasEn(row, meses) <= 0)) return false;
    if (status === 'vende' && !(ventasEn(row, meses) > 0)) return false;
    if (status === 'falta-conteo' && !(row.inCatalog && row.inConteo === false)) return false;
    if (status === 'falta-dosif' && !(row.inCatalog && row.inDosif === false)) return false;
    if (status && !['falta', 'obsoleto', 'vende', 'falta-conteo', 'falta-dosif'].includes(status) && row.status !== status) return false;
    if (!words.length) return true;
    const text = plain(`${row.sku} ${row.name} ${row.family} ${row.subfamily} ${row.countCategory || ''}`);
    return words.every((word) => text.includes(word));
  });
}

// Orden: vacíos siempre al final, sin importar la dirección.
export function sortSheet(rows = [], key = 'name', dir = 'asc') {
  const get = SORTERS[key] || SORTERS.name;
  const sign = dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = get(a);
    const y = get(b);
    if (x == null && y == null) return plain(a.name).localeCompare(plain(b.name), 'es');
    if (x == null) return 1;
    if (y == null) return -1;
    const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
    return cmp ? cmp * sign : plain(a.name).localeCompare(plain(b.name), 'es');
  });
}

export function paginate(rows = [], page = 1, size = 30) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((current - 1) * size, current * size), page: current, pages, total: rows.length };
}

export function facets(rows = []) {
  const families = new Map();
  const companies = new Set();
  for (const row of rows) {
    if (row.family) {
      const subs = families.get(row.family) || new Set();
      if (row.subfamily) subs.add(row.subfamily);
      families.set(row.family, subs);
    }
    row.companies.forEach((company) => companies.add(company));
  }
  const sortEs = (list) => [...list].sort((a, b) => a.localeCompare(b, 'es'));
  return { families: sortEs(families.keys()), subfamilies: (family) => sortEs(families.get(family) || []), companies: sortEs(companies) };
}

/* 30/11 noche (Felipe): «la carga del remito DESCUENTA el stock real contado del depósito» (Villa Domínico / Mar del Plata).
 * remitos: [{ fecha, deposito, items:[{codigo, cantidad, descripcion}] }] de Entregas. Devuelve Map SKU → { vd: [{fecha, cantidad}], mdq: [...] }.
 * El SKU del renglón sale del código (o, si no coincide, del texto), contra los SKU de la hoja. */
const DEP = (d = '') => (/mar del plata|mdq/i.test(d) ? 'mdq' : /dom[ií]nico|vd/i.test(d) ? 'vd' : '');
export function salidasPorRemito(remitos = [], skus = []) {
  const known = new Map(skus.map((s) => [normCode(s), s]));
  const largos = [...known.keys()].filter((k) => k.length >= 4).sort((a, b) => b.length - a.length);
  const out = new Map();
  for (const r of remitos) {
    const dep = DEP(r.deposito);
    if (!dep) continue;
    for (const it of r.items || []) {
      let key = normCode(it.codigo);
      if (!known.has(key)) { const txt = normCode(`${it.codigo || ''} ${it.descripcion || ''}`); key = largos.find((k) => txt.includes(k)) || ''; }
      if (!key) continue;
      const x = out.get(key) || { vd: [], mdq: [] };
      x[dep].push({ fecha: String(r.fecha || ''), cantidad: Number(it.cantidad) || 0, numero: String(r.numero || '').trim() });
      out.set(key, x);
    }
  }
  return out;
}
/** Lo que salió por remito DESPUÉS del último conteo de ese depósito (mismo día del conteo no cuenta: se contó a la mañana). */
export function salidoDesde(salidas, sku, dep, contadoAt = '') {
  const x = salidas.get(normCode(sku));
  if (!x || !contadoAt) return 0;
  const dia = String(contadoAt).slice(0, 10);
  return x[dep].filter((s) => s.fecha > dia).reduce((a, s) => a + s.cantidad, 0);
}

/** 01/12 (Felipe): los remitos que salieron después del conteo, para explicar el «− N por remitos» (salió en remito #N). */
export function remitosDesde(salidas, sku, dep, contadoAt = '') {
  const x = salidas.get(normCode(sku));
  if (!x || !contadoAt) return [];
  const dia = String(contadoAt).slice(0, 10);
  return x[dep].filter((s) => s.fecha > dia);
}

/**
 * 02/12 (Felipe: «que deje el stock en NEGATIVO cuando no alcance, así veo que funciona»): lo contado menos lo que salió
 * por remito después del conteo, SIN frenar en 0. Solo para lo que se cuenta en unidades (en kilos no se resta: el remito
 * viene en unidades). Si algún depósito queda en negativo, el estado de la fila pasa a «negativo».
 */
export function conSalidas(row, salidas, { ml = null, dev = null } = {}) {
  const neto = (cell, dep) => {
    if (!cell || cell.kgNow != null) return null;
    const salio = salidoDesde(salidas, row.sku, dep, cell.at);
    const porMl = ml ? salidoDesde(ml, row.sku, dep, cell.at) : 0;
    const volvio = dev ? salidoDesde(dev, row.sku, dep, cell.at) : 0;
    return salio || porMl || volvio ? shownCount(cell).value - salio - porMl + volvio : null;
  };
  const vdNeto = neto(row.vd, 'vd');
  const mdqNeto = neto(row.mdq, 'mdq');
  const negativo = (vdNeto != null && vdNeto < 0) || (mdqNeto != null && mdqNeto < 0);
  const agotado = [vdNeto ?? (row.vd ? (Number(row.vd.count) > 0 ? 1 : 0) : null), mdqNeto ?? (row.mdq ? (Number(row.mdq.count) > 0 ? 1 : 0) : null)].filter((v) => v != null);
  const status = negativo ? 'negativo' : (vdNeto != null || mdqNeto != null) && agotado.length && agotado.every((v) => v <= 0) ? 'sin' : row.status;
  return { ...row, vdNeto, mdqNeto, status };
}

/**
 * 02/12 (Felipe): Mercado Libre en el stock contado, igual que los remitos (solo la vista, desde el último conteo).
 * RESTAN las etiquetas escaneadas como «preparado» (las Full no se escanean; las canceladas no restan), una vez por
 * envío, desde el depósito del escaneo. Misma forma que salidasPorRemito: Map SKU → { vd:[], mdq:[] }.
 */
export function salidasPorEtiqueta(escaneos = [], skus = []) {
  const known = new Map(skus.map((s) => [normCode(s), s]));
  const out = new Map();
  const vistos = new Set();
  for (const e of escaneos) {
    if (e?.estado !== 'preparado' || e.full || vistos.has(e.envio)) continue;
    vistos.add(e.envio);
    const dep = DEP(e.deposito);
    if (!dep) continue;
    for (const l of Array.isArray(e.lineas) ? e.lineas : []) {
      const key = normCode(l.sku);
      if (!key || !known.has(key)) continue;
      const x = out.get(key) || { vd: [], mdq: [] };
      x[dep].push({ fecha: String(e.creado || '').slice(0, 10), cantidad: Number(l.qty ?? l.cantidad ?? 1) || 0, numero: `ML ${e.envio}` });
      out.set(key, x);
    }
  }
  return out;
}

/** SUMAN las devoluciones de ML recibidas en BUEN estado (lo recibido de cada línea, en el depósito que la recibió). */
export function entradasPorDevolucion(devoluciones = [], skus = []) {
  const known = new Map(skus.map((s) => [normCode(s), s]));
  const out = new Map();
  for (const d of devoluciones) {
    const dep = DEP(d?.deposito);
    if (!dep) continue;
    for (const l of Array.isArray(d.lineas) ? d.lineas : []) {
      const key = normCode(l.sku);
      if (l.estado !== 'buen' || !key || !known.has(key)) continue;
      const x = out.get(key) || { vd: [], mdq: [] };
      x[dep].push({ fecha: String(d.creado || '').slice(0, 10), cantidad: Number(l.recibido) || 0, numero: 'devolución' });
      out.set(key, x);
    }
  }
  return out;
}

/** Un pedido de Entregas que es una venta de Mercado Libre (cliente o nota con «Mercado Libre», o con un número de
 * envío ya escaneado) no resta por remito: ya restó por la etiqueta (sin doble conteo). */
export function esPedidoDeML(pedido = {}, enviosEscaneados = new Set()) {
  const texto = `${pedido.cliente || ''} ${pedido.nota || ''} ${pedido.canal || ''}`.toLowerCase();
  if (/mercado\s*libre|mercadolibre|\bmeli\b/.test(texto)) return true;
  for (const n of String(`${pedido.nota || ''} ${pedido.n_remito || ''}`).match(/\b\d{10,12}\b/g) || []) if (enviosEscaneados.has(n)) return true;
  return false;
}
