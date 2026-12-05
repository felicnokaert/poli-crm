// Impuestos de cada costo (07/12, Felipe: «que cada costo diga claro qué impuesto lleva, así el contador ve el costo
// real»). Lógica pura, sin base ni pantalla: la usan Compras (renglones de la orden, «Leer documento del proveedor»,
// «Comparar con la factura», «Recibir mercadería») y Gastos.
//
// Dos números por costo, siempre en SU moneda (nunca se mezclan pesos y dólares sin tipo de cambio):
//   * COSTO REAL: lo que de verdad le cuesta a la empresa = neto + lo que NO se recupera (impuesto interno, derechos,
//     tasa estadística, fletes, despachante, IVA de un comprobante que no da crédito fiscal…).
//   * CRÉDITO FISCAL: lo que se recupera (IVA de factura A, percepciones de IVA, IIBB y Ganancias, IVA de aduana).
// Las retenciones que practicamos al pagar NO son costo ni crédito: se descuentan del pago y se depositan al fisco.
//
// BORRADOR para validar con el contador (skill contador-poliplast): qué percepción es computable y si el IVA de una
// factura B/C o de un ticket es costo depende de la condición de cada empresa del grupo frente al IVA.

export const IVA_RATES = [['21', '21 %'], ['10.5', '10,5 %'], ['27', '27 %'], ['0', 'Sin IVA'], ['exento', 'Exento / no gravado']];
const RATE = { 21: 0.21, '10.5': 0.105, 27: 0.27, 0: 0, exento: 0 };

/** «21», «21 %», 0.21, «10,5», «exento» → clave de IVA_RATES (o '' si no se reconoce). */
export function ivaKey(value) {
  if (value == null || value === '') return '';
  const text = String(value).trim().toLowerCase().replace('%', '').replace(',', '.').trim();
  if (/exent|no grav/.test(text)) return 'exento';
  if (/^sin/.test(text)) return '0';
  let number = Number(text);
  if (!Number.isFinite(number)) return '';
  if (number > 0 && number < 1) number = Math.round(number * 1000) / 10; // 0.21 → 21
  if (number === 21 || number === 10.5 || number === 27) return String(number);
  if (number === 0) return '0';
  return '';
}
export const ivaRate = (key) => RATE[ivaKey(key) || '21'] ?? 0.21;
export const ivaLabel = (key) => (IVA_RATES.find(([id]) => id === (ivaKey(key) || '21')) || IVA_RATES[0])[1];

// Impuestos del comprobante (no del renglón). effect: 'costo' suma al costo real, 'credito' es crédito fiscal,
// 'neutro' no cambia el costo (retención: se descuenta del pago al proveedor).
export const DOC_TAX_KINDS = {
  percepcion_iva: { label: 'Percepción de IVA', effect: 'credito' },
  percepcion_iibb: { label: 'Percepción de IIBB', effect: 'credito' },
  percepcion_ganancias: { label: 'Percepción de Ganancias', effect: 'credito' },
  impuesto_interno: { label: 'Impuesto interno', effect: 'costo' },
  flete: { label: 'Flete o envío del proveedor', effect: 'costo' },
  otro_costo: { label: 'Otro impuesto o cargo no recuperable', effect: 'costo' },
  retencion: { label: 'Retención que practicamos', effect: 'neutro' },
};

// Costos de importación (landed cost). El FOB es la suma de los productos de la orden (costo c/u × cantidad).
export const IMPORT_KINDS = {
  flete_internacional: { label: 'Flete marítimo o aéreo', effect: 'costo' },
  seguro: { label: 'Seguro', effect: 'costo' },
  derechos: { label: 'Derechos de importación', effect: 'costo' },
  tasa_estadistica: { label: 'Tasa estadística', effect: 'costo' },
  despachante: { label: 'Despachante', effect: 'costo' },
  puerto: { label: 'Gastos de puerto y depósito fiscal', effect: 'costo' },
  flete_interno: { label: 'Flete interno (puerto → depósito)', effect: 'costo' },
  otro_import: { label: 'Otro gasto de importación', effect: 'costo' },
  iva_aduana: { label: 'IVA de aduana', effect: 'credito' },
  iva_adicional: { label: 'IVA adicional / percepción de IVA en aduana', effect: 'credito' },
  percepcion_ganancias_aduana: { label: 'Percepción de Ganancias en aduana', effect: 'credito' },
  percepcion_iibb_aduana: { label: 'Percepción de IIBB en aduana', effect: 'credito' },
};

const round = (value, digits = 4) => { const f = 10 ** digits; return Math.round((Number(value) || 0) * f) / f; };
const money2 = (value) => round(value, 2);
const numOrNull = (value) => {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value).replace(/[^\d,.-]/g, '');
  if (!text) return null;
  if (/,\d{1,4}$/.test(text)) text = text.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{3}$/.test(text) && /\./.test(text.slice(0, -4))) text = text.replace(/\./g, '');
  else text = text.replace(/,/g, '');
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
};
const cur = (value) => (String(value || '').toUpperCase() === 'ARS' ? 'ARS' : 'USD');

/** Neto ↔ total. impInterno = importe por unidad (no lleva IVA en esta cuenta). */
export function netFromTotal(total, iva = '21', impInterno = 0) {
  const value = numOrNull(total);
  if (value == null) return null;
  return round((value - (Number(impInterno) || 0)) / (1 + ivaRate(iva)));
}
export function totalFromNet(neto, iva = '21', impInterno = 0) {
  const value = numOrNull(neto);
  if (value == null) return null;
  return round(value * (1 + ivaRate(iva)) + (Number(impInterno) || 0));
}

/** Impuestos de un renglón → forma limpia { iva, imp_interno, peso_kg } (sin campos vacíos). */
export function normalizeLineTaxes(raw = {}) {
  const out = {};
  const key = ivaKey(raw?.iva);
  if (key) out.iva = key;
  const imp = numOrNull(raw?.imp_interno);
  if (imp != null && imp > 0) out.imp_interno = round(imp);
  const kg = numOrNull(raw?.peso_kg);
  if (kg != null && kg > 0) out.peso_kg = round(kg);
  if (raw?.costo_real_unit != null && Number.isFinite(Number(raw.costo_real_unit))) out.costo_real_unit = round(raw.costo_real_unit);
  if (raw?.neto_ref != null && Number.isFinite(Number(raw.neto_ref))) out.neto_ref = round(raw.neto_ref);
  return out;
}

const cleanList = (list, kinds) => (Array.isArray(list) ? list : []).map((row) => ({
  kind: kinds[row?.kind] ? row.kind : '',
  amount: numOrNull(row?.amount),
  currency: row?.currency ? cur(row.currency) : undefined,
  note: String(row?.note || '').trim().slice(0, 120) || undefined,
})).filter((row) => row.kind && row.amount != null && row.amount !== 0).map((row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined)));

/** Impuestos del comprobante → forma limpia. */
export function normalizeDocTaxes(raw = {}) {
  const imp = raw?.importacion || {};
  const tc = numOrNull(imp.tc);
  return {
    letra: /^[ABCEM]$/i.test(String(raw?.letra || '')) ? String(raw.letra).toUpperCase() : '',
    // ¿El IVA del comprobante se recupera? Factura A (o M) a una empresa Responsable Inscripta: sí. B, C, ticket: no.
    credito_fiscal: raw?.credito_fiscal == null ? !/^[BC]$/i.test(String(raw?.letra || '')) : Boolean(raw.credito_fiscal),
    extras: cleanList(raw?.extras, DOC_TAX_KINDS),
    importacion: {
      activo: Boolean(imp.activo),
      tc: tc != null && tc > 0 ? tc : null,
      prorrateo: imp.prorrateo === 'peso' ? 'peso' : 'valor',
      conceptos: cleanList(imp.conceptos, IMPORT_KINDS),
    },
  };
}

/** ¿Conviene mostrar el bloque de importación? Proveedor del exterior, dólares o ya cargado. */
export function looksImported(order = {}, doc = {}) {
  if (doc?.importacion?.activo) return true;
  if (cur(order.currency) === 'USD') return true;
  return /china|import|exterior|shanghai|ningbo|shenzhen|guangzhou|usa|estados unidos|brasil|india|turqu|alemania|espa[nñ]a|italia|corea|taiw/i.test(`${order.origin || ''} ${order.supplier || ''} ${order.carrier || ''}`);
}

/** Convierte un importe a la moneda del documento con el tipo de cambio (pesos por dólar). null si falta el TC. */
export function toDocCurrency(amount, from, to, tc) {
  const value = Number(amount) || 0;
  const a = cur(from); const b = cur(to);
  if (a === b) return value;
  if (!(Number(tc) > 0)) return null;
  return a === 'ARS' ? value / Number(tc) : value * Number(tc);
}

/** Kilos por unidad de un renglón: el cargado, o el que dice el SKU o el nombre («20 KG», «-100G»). */
export function kgOf(item = {}) {
  const own = Number(item?.taxes?.peso_kg);
  if (own > 0) return own;
  const text = `${item.sku || ''} ${item.name || ''}`.toUpperCase().replace(',', '.');
  const kg = text.match(/(\d+(?:\.\d+)?)\s*(KG|KILOS?)\b/);
  if (kg) return Number(kg[1]) || null;
  const g = text.match(/(\d+(?:\.\d+)?)\s*(G|GR|GRS|GRAMOS)\b/);
  if (g) return (Number(g[1]) || 0) / 1000 || null;
  return null;
}

/**
 * Reparte un total entre renglones por valor (cantidad × costo) o por peso (cantidad × kg). Devuelve el importe por
 * renglón (mismo orden) y el criterio usado: si se pidió peso y falta el peso de algún renglón, se reparte por valor y
 * se avisa.
 */
export function prorate(total, items = [], by = 'valor') {
  const qtyOf = (item) => Math.max(0, Number(item.quantity) || 0);
  const value = items.map((item) => qtyOf(item) * Math.max(0, Number(item.unit_cost) || 0));
  let used = by === 'peso' ? 'peso' : 'valor';
  let basis = value;
  if (used === 'peso') {
    const weights = items.map((item) => { const kg = kgOf(item); return kg ? qtyOf(item) * kg : null; });
    if (weights.some((w) => w == null) || !weights.some((w) => w > 0)) used = 'valor';
    else basis = weights;
  }
  const sum = basis.reduce((acc, row) => acc + row, 0);
  if (!(sum > 0)) {
    // Sin valores ni pesos: por cantidad.
    const qty = items.reduce((acc, item) => acc + qtyOf(item), 0);
    return { shares: items.map((item) => (qty ? (total * qtyOf(item)) / qty : 0)), used: qty ? 'cantidad' : 'ninguno', fallback: by !== used };
  }
  return { shares: basis.map((row) => (total * row) / sum), used, fallback: by !== used };
}

/**
 * Resumen de impuestos y costo real de una orden o factura.
 * items: [{ id, sku, name, quantity, unit_cost (neto sin IVA c/u), taxes }]; doc: impuestos del comprobante;
 * currency: moneda del documento. Todo sale en esa moneda.
 */
export function costSummary(items = [], doc = {}, { currency = 'USD' } = {}) {
  const d = normalizeDocTaxes(doc);
  const money = cur(currency);
  const warnings = [];
  const imported = d.importacion.activo;
  const lines = items.map((item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const neto = Number(item.unit_cost) || 0;
    const t = normalizeLineTaxes(item.taxes || {});
    // Importación: el IVA va en el bloque de aduana, no en el renglón del proveedor del exterior.
    const iva = imported ? '0' : (t.iva || '21');
    const ivaUnit = neto * ivaRate(iva);
    const imp = t.imp_interno || 0;
    return { id: item.id, sku: item.sku || '', name: item.name || '', qty, neto, iva, ivaUnit, impInterno: imp, extraCost: 0, extraCredit: 0, importCost: 0, importCredit: 0, hasCost: item.unit_cost != null && item.unit_cost !== '' };
  });
  // Impuestos del comprobante: los que son costo se reparten por valor; los créditos también (para ver el crédito c/u).
  let percepciones = 0; let retenciones = 0; let extraCost = 0;
  for (const row of d.extras) {
    const effect = DOC_TAX_KINDS[row.kind]?.effect;
    const amount = toDocCurrency(row.amount, row.currency || money, money, d.importacion.tc);
    if (amount == null) { warnings.push(`${DOC_TAX_KINDS[row.kind].label}: está en otra moneda y falta el tipo de cambio.`); continue; }
    if (effect === 'neutro') { retenciones += amount; continue; }
    const { shares } = prorate(amount, items, 'valor');
    shares.forEach((share, index) => {
      const per = lines[index].qty ? share / lines[index].qty : 0;
      if (effect === 'costo') lines[index].extraCost += per; else lines[index].extraCredit += per;
    });
    if (effect === 'costo') extraCost += amount; else percepciones += amount;
  }
  let importCost = 0; let importCredit = 0; let prorrateo = d.importacion.prorrateo;
  if (imported) {
    for (const row of d.importacion.conceptos) {
      const effect = IMPORT_KINDS[row.kind]?.effect;
      const amount = toDocCurrency(row.amount, row.currency || money, money, d.importacion.tc);
      if (amount == null) { warnings.push(`${IMPORT_KINDS[row.kind].label}: está en ${row.currency === 'ARS' ? 'pesos' : 'dólares'} y la orden en ${money === 'ARS' ? 'pesos' : 'dólares'}: falta el tipo de cambio.`); continue; }
      const result = effect === 'costo' ? prorate(amount, items, d.importacion.prorrateo) : prorate(amount, items, 'valor');
      if (effect === 'costo') { prorrateo = result.used; if (result.fallback && d.importacion.prorrateo === 'peso') warnings.push('Falta el peso de algún producto: los costos de importación se repartieron por valor.'); }
      result.shares.forEach((share, index) => {
        const per = lines[index].qty ? share / lines[index].qty : 0;
        if (effect === 'costo') lines[index].importCost += per; else lines[index].importCredit += per;
      });
      if (effect === 'costo') importCost += amount; else importCredit += amount;
    }
  }
  const out = lines.map((line) => {
    const ivaCost = d.credito_fiscal ? 0 : line.ivaUnit;
    const costoRealUnit = line.neto + line.impInterno + ivaCost + line.extraCost + line.importCost;
    const creditoUnit = (d.credito_fiscal ? line.ivaUnit : 0) + line.extraCredit + line.importCredit;
    return { ...line, ivaUnit: round(line.ivaUnit), extraCost: round(line.extraCost), importCost: round(line.importCost), costoRealUnit: round(costoRealUnit), creditoUnit: round(creditoUnit), totalUnit: round(line.neto + line.ivaUnit + line.impInterno) };
  });
  const sum = (fn) => out.reduce((acc, line) => acc + fn(line) * line.qty, 0);
  const neto = sum((l) => l.neto); const iva = sum((l) => l.ivaUnit); const impInterno = sum((l) => l.impInterno);
  const totalDocumento = neto + iva + impInterno + percepciones + extraCost;
  if (lines.some((line) => !line.hasCost)) warnings.push('Hay productos sin costo: no suman al total.');
  if ((d.letra === 'B' || d.letra === 'C') && d.credito_fiscal) warnings.push(`Factura ${d.letra}: normalmente el IVA no se discrimina ni da crédito fiscal. Confirmalo con el contador.`);
  if (imported && !d.importacion.tc && d.importacion.conceptos.some((row) => (row.currency || money) !== money)) warnings.push('Falta el tipo de cambio de la importación.');
  return {
    currency: money,
    lines: out,
    totals: {
      neto: money2(neto), iva: money2(iva), impInterno: money2(impInterno), percepciones: money2(percepciones), otrosCostos: money2(extraCost),
      retenciones: money2(retenciones), fob: imported ? money2(neto) : 0, importCost: money2(importCost), importCredit: money2(importCredit),
      costoReal: money2(sum((l) => l.costoRealUnit)), creditoFiscal: money2(sum((l) => l.creditoUnit)),
      totalDocumento: money2(totalDocumento), aPagarProveedor: money2(totalDocumento - retenciones),
    },
    creditoFiscal: d.credito_fiscal, imported, prorrateo, warnings,
  };
}

/** Costo real c/u de cada renglón para guardar como «foto» en sus impuestos (la usa la base al recibir). */
export function lineSnapshots(items = [], doc = {}, { currency = 'USD' } = {}) {
  const summary = costSummary(items, doc, { currency });
  return new Map(summary.lines.map((line) => [line.id, line.hasCost ? { costo_real_unit: line.costoRealUnit, neto_ref: round(line.neto) } : {}]));
}

/** ¿Hay algo cargado de impuestos? (sin nada, el costo real es el costo c/u de siempre). */
export function hasTaxInfo(items = [], doc = null) {
  const d = doc ? normalizeDocTaxes(doc) : null;
  return Boolean(items.some((item) => Object.keys(normalizeLineTaxes(item.taxes || {})).some((key) => key === 'iva' || key === 'imp_interno'))
    || (d && (d.extras.length || d.importacion.activo || d.letra || doc?.credito_fiscal === false)));
}

/** Detalle corto de impuestos de un renglón para guardar junto al costo del SKU (product_costs.detail). */
export function costDetail(line = {}, summary = {}) {
  return {
    neto: round(line.neto), iva: line.iva, iva_unit: round(line.ivaUnit), imp_interno: round(line.impInterno),
    importacion: round(line.importCost), otros: round(line.extraCost), credito_fiscal: round(line.creditoUnit),
    costo_real: round(line.costoRealUnit), con_credito: Boolean(summary.creditoFiscal),
  };
}

// --- Lo que leyó la IA (lib/purchase-reader.mjs) → impuestos ---

const plain = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function docKindFor(text = '') {
  const t = plain(text);
  if (/retenc/.test(t)) return 'retencion';
  if (/percep/.test(t) && /iva/.test(t)) return 'percepcion_iva';
  if (/iibb|ingresos brutos|arba|agip|\bib\b/.test(t)) return 'percepcion_iibb';
  if (/ganancia/.test(t)) return 'percepcion_ganancias';
  if (/interno/.test(t)) return 'impuesto_interno';
  if (/flete|envio|transporte/.test(t)) return 'flete';
  return 'otro_costo';
}
const IMPORT_READ = {
  flete: 'flete_internacional', flete_internacional: 'flete_internacional', seguro: 'seguro', derechos: 'derechos',
  tasa_estadistica: 'tasa_estadistica', despachante: 'despachante', gastos_puerto: 'puerto', puerto: 'puerto',
  flete_interno: 'flete_interno', iva_aduana: 'iva_aduana', iva_adicional: 'iva_adicional',
  percepcion_ganancias: 'percepcion_ganancias_aduana', percepcion_iibb: 'percepcion_iibb_aduana', otros: 'otro_import',
};

/** reading.taxes / reading.import (de parseReading) → impuestos del comprobante. */
export function docTaxesFromReading(reading = {}) {
  const taxes = reading.taxes || {};
  const extras = [
    ...(taxes.percepciones || []).map((row) => ({ kind: docKindFor(`percepcion ${row.tipo || row.kind || ''}`), amount: row.importe ?? row.amount, note: row.tipo })),
    ...(taxes.retenciones || []).map((row) => ({ kind: 'retencion', amount: row.importe ?? row.amount, note: row.tipo })),
    ...(taxes.otros || []).map((row) => ({ kind: docKindFor(row.concepto || row.tipo || ''), amount: row.importe ?? row.amount, note: row.concepto || row.tipo })),
  ];
  const imp = reading.import || {};
  const conceptos = Object.entries(IMPORT_READ).map(([field, kind]) => ({ kind, amount: imp[field] })).filter((row) => numOrNull(row.amount));
  return normalizeDocTaxes({
    letra: reading.letter || '',
    extras,
    importacion: { activo: conceptos.length > 0, tc: imp.tipo_cambio ?? imp.tc, prorrateo: 'valor', conceptos },
  });
}

// --- Gastos ---

/**
 * Impuestos de un gasto → costo real y crédito fiscal, en la moneda del gasto.
 * gasto: { total (con todo), iva, impuestos: { iva (alícuota), credito_fiscal, percepciones: [{kind, amount}], imp_interno } }.
 * Sin «impuestos» se comporta como siempre: total − IVA (el IVA se toma como crédito fiscal).
 */
export function gastoTaxes(gasto = {}) {
  const total = Number(gasto.total) || 0;
  const iva = Number(gasto.iva) || 0;
  const raw = gasto.impuestos && typeof gasto.impuestos === 'object' ? gasto.impuestos : null;
  if (!raw) return { total, iva, percepciones: 0, impInterno: 0, credito: iva, costoReal: total - iva, neto: total - iva, conImpuestos: false };
  const creditoFiscal = raw.credito_fiscal !== false;
  const perc = cleanList(raw.percepciones, DOC_TAX_KINDS).reduce((acc, row) => ({ credito: acc.credito + (DOC_TAX_KINDS[row.kind].effect === 'credito' ? row.amount : 0), costo: acc.costo + (DOC_TAX_KINDS[row.kind].effect === 'costo' ? row.amount : 0) }), { credito: 0, costo: 0 });
  const imp = Number(numOrNull(raw.imp_interno)) || 0;
  const neto = total - iva - perc.credito - perc.costo - imp;
  const credito = creditoFiscal ? iva + perc.credito : 0;
  return { total, iva, percepciones: money2(perc.credito), impInterno: imp, credito: money2(credito), costoReal: money2(total - credito), neto: money2(neto), conImpuestos: true, creditoFiscal };
}

/** Alícuota + total → IVA incluido (para completar el campo IVA del gasto). */
export function ivaFromTotal(total, iva = '21', otros = 0) {
  const value = numOrNull(total);
  if (value == null) return null;
  const base = value - (Number(otros) || 0);
  return money2(base - base / (1 + ivaRate(iva)));
}

/** Formulario del gasto → impuestos para guardar (null si no se cargó nada propio). */
export function gastoImpuestos(form = {}) {
  const key = ivaKey(form.iva_alicuota);
  const percepciones = cleanList([
    { kind: 'percepcion_iva', amount: form.percepcion_iva },
    { kind: 'percepcion_iibb', amount: form.percepcion_iibb },
  ], DOC_TAX_KINDS);
  const imp = numOrNull(form.imp_interno);
  const credito = form.credito_fiscal !== false && form.credito_fiscal !== 'no';
  if (!key && !percepciones.length && !(imp > 0) && credito) return null;
  return { ...(key ? { iva: key } : {}), credito_fiscal: credito, ...(percepciones.length ? { percepciones } : {}), ...(imp > 0 ? { imp_interno: money2(imp) } : {}) };
}
