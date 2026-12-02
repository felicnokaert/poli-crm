// Motor de precios (27/11, idea de Juan: «Diego carga costos y con los parámetros de la empresa —orden de remarcación,
// cantidades— ponés CUIT, cantidad y te arroja el precio»). Lógica pura, la usan la pantalla y el servidor.
// Orden: costo → × (1 + margen de la familia/marca) → × ajuste por tipo de cliente → × tramo por cantidad
// → × forma de pago → redondeo. Todo en USD NETO (sin IVA); el IVA se suma al final para mostrar el importe final.
// 02/12: la base es el precio de lista (ver abajo); costo + margen solo si el producto no tiene lista.
// Los valores de fábrica son DE EJEMPLO («a confirmar con Juan»): se cambian en Precios y condiciones → Motor de precios.

export const CLIENT_TYPES = [
  { id: 'consumidor', label: 'Consumidor final' },
  { id: 'aplicador', label: 'Aplicador / usa el producto' },
  { id: 'revendedor', label: 'Revendedor' },
  { id: 'distribuidor', label: 'Distribuidor' },
];

// 02/12 (Gerencia v3, Felipe: «el precio base es el PRECIO DE VENTA del sistema, no costo + margen»): el cálculo arranca
// del precio de LISTA vigente del cotizador (USD sin IVA) y le aplica el ajuste de su familia, subfamilia o producto,
// el tipo de cliente, la cantidad, la forma de pago y el redondeo. Solo si el producto NO tiene precio de lista se cae al
// camino viejo: costo × (1 + margen). Las reglas se eligen con selectores (familia / subfamilia / SKU), ya no por texto.
// rules: [{ level: 'familia'|'subfamilia'|'sku'|'texto', key, listPercent, margin }]
//   listPercent: % sobre el precio de lista (negativo = descuento) · margin: % sobre el costo si no hay lista.
//   'texto' es lo viejo («si la familia, marca o producto dice…»): se conserva hasta que se migre (migrateMargins).
export const RULE_LEVELS = [['familia', 'Familia'], ['subfamilia', 'Subfamilia'], ['sku', 'Producto (SKU)'], ['texto', 'Texto (viejo)']];
export const KNOWN_FAMILIES = ['PURMAC', 'RESINPLAST', 'Baldes', 'PENOSIL', 'EPP', 'CARROZADOS', 'POLIURETANOS', 'Almohadas', 'POLIUREA', 'Otros', 'Pisos', 'Importados'];

export const DEFAULT_PARAMS = {
  example: true, // se apaga cuando alguien guarda parámetros propios
  defaultMargin: 60, // sobre el costo, solo si el producto no tiene precio de lista
  defaultListPercent: 0, // sobre el precio de lista
  // Los mismos márgenes de antes («poliuretano», «resinplast», «penosil», «purmac»), ya como familias del catálogo.
  rules: [
    { level: 'familia', key: 'POLIURETANOS', listPercent: 0, margin: 45 },
    { level: 'familia', key: 'RESINPLAST', listPercent: 0, margin: 70 },
    { level: 'familia', key: 'PENOSIL', listPercent: 0, margin: 40 },
    { level: 'familia', key: 'PURMAC', listPercent: 0, margin: 35 },
  ],
  clientAdjust: { consumidor: 0, aplicador: -5, revendedor: -12, distribuidor: -20 },
  tiers: [ // desde N unidades, % de descuento
    { from: 1, percent: 0 },
    { from: 10, percent: 3 },
    { from: 50, percent: 6 },
    { from: 200, percent: 10 },
  ],
  rounding: 0.5, // múltiplo en USD al que se redondea hacia arriba (0 = sin redondeo)
  vat: 21,
};

const num = (value) => {
  const parsed = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};
const plain = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const normSku = (sku) => String(sku || '').trim().toUpperCase().replace(/\s+/g, '');
export const normCuit = (cuit) => String(cuit || '').replace(/\D/g, '');
export const subfamilyKey = (family, subfamily) => `${String(family || '').trim()}|${String(subfamily || '').trim()}`;

/** Reglas viejas por texto → familia del catálogo cuando el texto la nombra («poliuretano» → POLIURETANOS).
 *  Devuelve { rules, changes: [{ from, to }] }; lo que no coincide con ninguna familia queda como 'texto'. */
export function migrateMargins(margins = [], families = KNOWN_FAMILIES) {
  const changes = [];
  const rules = (Array.isArray(margins) ? margins : []).map((row) => {
    const match = String(row?.match || '').trim();
    const word = plain(match);
    const family = word ? families.find((name) => { const f = plain(name); return f === word || f.startsWith(word) || word.startsWith(f); }) : null;
    if (family) changes.push({ from: match, to: `Familia ${family}` });
    return family ? { level: 'familia', key: family, listPercent: 0, margin: row.margin } : { level: 'texto', key: match, listPercent: 0, margin: row.margin };
  });
  return { rules, changes };
}

function cleanRule(row, clamp) {
  const level = RULE_LEVELS.some(([id]) => id === row?.level) ? row.level : 'texto';
  const raw = String(row?.key ?? row?.match ?? '').trim().slice(0, 120);
  const key = level === 'sku' ? normSku(raw) : raw;
  if (!key) return null;
  return { level, key, listPercent: clamp(row?.listPercent, -80, 200, 0), margin: clamp(row?.margin, -50, 500, 0) };
}

// Junta lo guardado con los valores de fábrica y limpia lo raro (porcentajes fuera de rango, tramos desordenados).
// Si lo guardado es del formato viejo (margins por texto), se migra con migrateMargins.
export function cleanParams(input = {}) {
  const saved = input || {};
  const base = { ...DEFAULT_PARAMS, ...saved };
  const clamp = (value, min, max, fallback) => { const n = num(value); return n === null ? fallback : Math.min(max, Math.max(min, n)); };
  const source = Array.isArray(saved.rules) ? saved.rules : Array.isArray(saved.margins) ? migrateMargins(saved.margins).rules : base.rules;
  const seen = new Set();
  const rules = (source || []).map((row) => cleanRule(row, clamp)).filter(Boolean)
    .filter((row) => { const id = `${row.level}:${plain(row.key)}`; if (seen.has(id)) return false; seen.add(id); return true; });
  const clientAdjust = {};
  for (const type of CLIENT_TYPES) clientAdjust[type.id] = clamp(base.clientAdjust?.[type.id], -60, 100, DEFAULT_PARAMS.clientAdjust[type.id]);
  const tiers = (Array.isArray(base.tiers) ? base.tiers : [])
    .map((row) => ({ from: Math.max(1, Math.round(clamp(row?.from, 1, 1e6, 1))), percent: clamp(row?.percent, 0, 80, 0) }))
    .sort((a, b) => a.from - b.from)
    .filter((row, index, all) => index === 0 || row.from !== all[index - 1].from);
  return {
    example: saved.example === undefined ? true : Boolean(saved.example),
    defaultMargin: clamp(base.defaultMargin, -50, 500, DEFAULT_PARAMS.defaultMargin),
    defaultListPercent: clamp(base.defaultListPercent, -80, 200, 0),
    rules,
    clientAdjust,
    tiers: tiers.length ? tiers : [{ from: 1, percent: 0 }],
    rounding: clamp(base.rounding, 0, 1000, 0),
    vat: clamp(base.vat, 0, 50, 21),
  };
}

const LEVEL_NAME = { familia: 'familia', subfamilia: 'subfamilia', sku: 'producto', texto: 'texto' };
/** La regla que manda para un producto: SKU, después subfamilia, después familia y por último lo viejo por texto. */
export function ruleFor(params, product = {}) {
  const rules = params?.rules || [];
  const sku = normSku(product.sku);
  const fam = plain(product.family);
  const sub = plain(subfamilyKey(product.family, product.subfamily));
  const text = plain([product.family, product.subfamily, product.brand, product.name].filter(Boolean).join(' '));
  return (sku && rules.find((row) => row.level === 'sku' && row.key === sku))
    || (product.subfamily && rules.find((row) => row.level === 'subfamilia' && plain(row.key) === sub))
    || (fam && rules.find((row) => row.level === 'familia' && plain(row.key) === fam))
    || rules.find((row) => row.level === 'texto' && text.includes(plain(row.key)))
    || null;
}
const ruleWhy = (rule) => (rule ? `${LEVEL_NAME[rule.level]} «${rule.key.replace('|', ' · ')}»` : '');

/** Margen sobre el costo (solo si no hay precio de lista). */
export function marginFor(params, product = {}) {
  const hit = ruleFor(params, product);
  return hit ? { margin: hit.margin, why: ruleWhy(hit) } : { margin: params.defaultMargin, why: 'margen general' };
}

/** Ajuste sobre el precio de lista. */
export function listAdjustFor(params, product = {}) {
  const hit = ruleFor(params, product);
  return hit ? { percent: hit.listPercent, why: ruleWhy(hit) } : { percent: params.defaultListPercent || 0, why: 'ajuste general' };
}

export function tierFor(params, quantity) {
  const qty = Math.max(1, num(quantity) || 1);
  return [...params.tiers].reverse().find((row) => qty >= row.from) || { from: 1, percent: 0 };
}

// payment: fila de payment_policies (discount_percent / surcharge_percent), la misma que usa la cotización.
export function paymentFactor(payment) {
  if (!payment) return { factor: 1, label: 'sin forma de pago' };
  const discount = num(payment.discount_percent) || 0;
  const surcharge = num(payment.surcharge_percent) || 0;
  return { factor: (1 - discount / 100) * (1 + surcharge / 100), label: payment.name || 'forma de pago', discount, surcharge };
}

export function roundUp(value, step) {
  if (!(step > 0)) return Math.round(value * 100 + 1e-6) / 100;
  return Math.ceil(value / step - 1e-9) * step;
}

// Calcula el precio por unidad. listNet = precio de lista vigente (USD sin IVA, del cotizador): es la base. Sin lista,
// costo × margen. Sin ninguno de los dos, { error }. El paso del costo va marcado secret (no lo ve quien no maneja precios).
export function computePrice({ listNet = null, cost, product = {}, clientType = 'consumidor', quantity = 1, payment = null, params: rawParams } = {}) {
  const params = cleanParams(rawParams);
  const list = num(listNet);
  const base = num(cost);
  const steps = [];
  let value;
  if (list > 0) {
    value = list;
    steps.push({ label: 'Precio de lista (USD sin IVA)', factor: null, value, base: 'lista' });
    const { percent, why } = listAdjustFor(params, product);
    if (percent) {
      value *= 1 + percent / 100;
      steps.push({ label: `${percent > 0 ? 'Recargo' : 'Descuento'} ${Math.abs(percent)} % (${why})`, factor: 1 + percent / 100, value });
    }
  } else {
    if (!(base > 0)) return { error: 'Este producto no tiene precio de lista ni costo cargado.' };
    value = base;
    steps.push({ label: 'Costo (USD + IVA) · sin precio de lista', factor: null, value, secret: true, base: 'costo' });
    const { margin, why } = marginFor(params, product);
    value *= 1 + margin / 100;
    steps.push({ label: `Margen ${margin} % (${why})`, factor: 1 + margin / 100, value });
  }
  const type = CLIENT_TYPES.find((row) => row.id === clientType) || CLIENT_TYPES[0];
  const adjust = params.clientAdjust[type.id] || 0;
  value *= 1 + adjust / 100;
  steps.push({ label: `${type.label}: ${adjust > 0 ? '+' : ''}${adjust} %`, factor: 1 + adjust / 100, value });
  const tier = tierFor(params, quantity);
  value *= 1 - tier.percent / 100;
  steps.push({ label: `Cantidad ${Math.max(1, num(quantity) || 1)} (tramo desde ${tier.from}): −${tier.percent} %`, factor: 1 - tier.percent / 100, value });
  const pay = paymentFactor(payment);
  value *= pay.factor;
  steps.push({ label: `Forma de pago: ${pay.label}${pay.discount ? ` −${pay.discount} %` : ''}${pay.surcharge ? ` +${pay.surcharge} %` : ''}`, factor: pay.factor, value });
  const net = roundUp(value, params.rounding);
  if (params.rounding > 0) steps.push({ label: `Redondeo a múltiplos de USD ${params.rounding}`, factor: null, value: net });
  const gross = Math.round(net * (1 + params.vat / 100) * 100) / 100;
  const qty = Math.max(1, num(quantity) || 1);
  return {
    net, gross, vat: params.vat, quantity: qty, base: list > 0 ? 'lista' : 'costo',
    totalNet: Math.round(net * qty * 100) / 100,
    totalGross: Math.round(gross * qty * 100) / 100,
    ...(base > 0 ? { markupOverCost: Math.round((net / base - 1) * 1000) / 10 } : {}),
    steps, example: params.example,
  };
}

/** Qué cambió entre dos juegos de parámetros (para mostrar antes de guardar). */
export function paramsDiff(before, after) {
  const a = cleanParams(before); const b = cleanParams(after);
  const out = [];
  const label = (row) => `${(RULE_LEVELS.find(([id]) => id === row.level) || [])[1] || row.level} ${row.key.replace('|', ' · ')}`;
  const keyOf = (row) => `${row.level}:${plain(row.key)}`;
  const am = new Map(a.rules.map((row) => [keyOf(row), row])); const bm = new Map(b.rules.map((row) => [keyOf(row), row]));
  for (const [key, row] of bm) {
    const old = am.get(key);
    if (!old) out.push(`Nueva regla: ${label(row)} (lista ${row.listPercent} %, margen ${row.margin} %)`);
    else if (old.listPercent !== row.listPercent || old.margin !== row.margin) out.push(`${label(row)}: lista ${old.listPercent} → ${row.listPercent} %, margen ${old.margin} → ${row.margin} %`);
  }
  for (const [key, row] of am) if (!bm.has(key)) out.push(`Se quita: ${label(row)}`);
  for (const [field, name] of [['defaultMargin', 'Margen general'], ['defaultListPercent', 'Ajuste general sobre lista'], ['rounding', 'Redondeo'], ['vat', 'IVA']]) if (a[field] !== b[field]) out.push(`${name}: ${a[field]} → ${b[field]}`);
  for (const type of CLIENT_TYPES) if (a.clientAdjust[type.id] !== b.clientAdjust[type.id]) out.push(`${type.label}: ${a.clientAdjust[type.id]} → ${b.clientAdjust[type.id]} %`);
  if (JSON.stringify(a.tiers) !== JSON.stringify(b.tiers)) out.push('Cambian los descuentos por cantidad');
  return out;
}

// Tipo de cliente a partir de la ficha del CRM (o lo que se encuentre por CUIT). Si no se puede saber, null.
export function clientTypeFrom(client = {}) {
  const manual = String(client.tipoCliente || '');
  if (['aplicador', 'inyeccion', 'fabricante'].includes(manual)) return 'aplicador';
  const text = plain([client.sourceType, client.rubro, client.category, client.segment, client.type, client.name].filter(Boolean).join(' '));
  if (/distribuid/.test(text)) return 'distribuidor';
  if (/revend|ferreter|corralon|pintureria|comercio|mayorista/.test(text)) return 'revendedor';
  if (/aplicador|fabric|taller|industria|inyecc/.test(text)) return 'aplicador';
  if (/consumidor|particular/.test(text)) return 'consumidor';
  return null;
}

export function findClientByCuit(clients = [], cuit) {
  const key = normCuit(cuit);
  if (key.length < 8) return null;
  return clients.find((client) => normCuit(client.cuit) === key) || null;
}

// Costos guardados: { SKU: { usd, by, at } }. Limpia y valida una carga (una o varias filas «SKU;costo» pegadas).
export function parseCostPaste(text = '') {
  const rows = [];
  const errors = [];
  for (const line of String(text).split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean) continue;
    const parts = clean.split(/[;\t|]+|\s{2,}/).map((part) => part.trim()).filter(Boolean);
    const sku = normSku(parts[0]);
    const usd = num(String(parts[parts.length - 1] || '').replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, ''));
    if (!sku || parts.length < 2 || !(usd > 0)) { errors.push(clean); continue; }
    rows.push({ sku, usd: Math.round(usd * 10000) / 10000 });
  }
  return { rows, errors };
}

export function mergeCosts(stored = {}, rows = [], { who = '', at = '' } = {}) {
  const next = { ...(stored || {}) };
  for (const row of rows) {
    const sku = normSku(row.sku);
    if (!sku) continue;
    if (row.remove) { delete next[sku]; continue; }
    const usd = num(row.usd);
    if (usd > 0) next[sku] = { usd, by: who, at };
  }
  return next;
}

// Precio de lista minorista (USD neto) para comparar con lo que da el motor.
export function compareWithList(result, listRow) {
  if (!result?.net || !(listRow?.net > 0)) return null;
  const ratio = result.net / listRow.net;
  return { listNet: listRow.net, diffPercent: Math.round((ratio - 1) * 1000) / 10 };
}

/** Costo en USD para el motor (01/12, un solo costo): la fila de product_costs (ARS → USD con el dólar del día) o, si el
 * SKU todavía no está ahí, el costo viejo que guardaba el motor. Devuelve { usd, source }. */
export function costUsd(row, legacy, rate = 0) {
  if (row && Number(row.cost) > 0) {
    if (String(row.currency || 'USD').toUpperCase() === 'ARS') return rate > 0 ? { usd: Number(row.cost) / rate, source: row.source } : { usd: null, source: row.source, missingRate: true };
    return { usd: Number(row.cost), source: row.source };
  }
  return legacy?.usd > 0 ? { usd: legacy.usd, source: 'motor' } : { usd: null, source: '' };
}
