// Control de cierre de mes del Tesorero + Contador (skill contador-poliplast, Felipe 2/12): revisa los comprobantes de
// Contabilium del mes y avisa lo que hay que mirar ANTES del día 1, así se factura enseguida. Solo lee: nunca corrige.
// Borrador: estas reglas las tiene que validar el contador de la empresa.
// IVA del comprobante = total ÷ neto (contabilium_comprobantes.total y .neto ya vienen con los nombres corregidos).

const near = (value, target, tolerance) => Math.abs(value - target) <= tolerance;

export function ivaOf(total, neto) {
  const t = Number(total);
  const n = Number(neto);
  if (!Number.isFinite(t) || !Number.isFinite(n) || n === 0) return 'sin-dato';
  const ratio = t / n;
  if (near(ratio, 1.21, 0.006)) return '21';
  if (near(ratio, 1.105, 0.006)) return '10.5';
  if (near(ratio, 1, 0.005)) return '0';
  return 'otro';
}

const money = (value) => Number(Math.abs(Number(value) || 0)).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const comprobanteLabel = (row) => `${row.company} · ${row.tipo} ${row.numero}`;
const who = (row) => (row.cliente ? ` · ${String(row.cliente).slice(0, 60)}` : '');

// Revisa un comprobante. Devuelve los hallazgos (puede haber 0).
export function checkComprobante(row) {
  const tipo = String(row.tipo || '').toUpperCase();
  const iva = ivaOf(row.total, row.neto);
  const label = comprobanteLabel(row);
  const base = { comprobante: label, fecha: row.fecha, total: Number(row.total) || 0, cliente: row.cliente || '', company: row.company, tipo, numero: row.numero };
  const found = [];
  const add = (check, prioridad, grupo, titulo, detalle) => found.push({ clave: `tesorero:${check}:${row.company}:${tipo}:${row.numero}`, check, prioridad, grupo, titulo, detalle, datos: { ...base, iva } });
  const isFactura = /^FC[ABC]$/.test(tipo);
  const isNC = /^NC[ABC]$/.test(tipo);
  const isND = /^ND[ABC]$/.test(tipo);
  if (tipo === 'COT' && (iva === '21' || iva === '10.5')) {
    add('cot-iva', 'alta', 'cot-iva', `COT con IVA ${iva === '21' ? '21' : '10,5'} %: ${label}`, `Una COT es venta sin factura: ningún producto lleva IVA. Total $ ${money(row.total)}${who(row)}. Corregir en Contabilium.`);
  } else if (tipo === 'NCT' && (iva === '21' || iva === '10.5')) {
    add('nct-iva', 'alta', 'nct-iva', `NCT con IVA: ${label}`, `La nota de crédito de una COT va sin IVA. Total $ ${money(row.total)}${who(row)}.`);
  } else if (isFactura && iva === '0') {
    add('factura-sin-iva', 'alta', 'factura-sin-iva', `Factura sin IVA: ${label}`, `Una factura A/B lleva IVA salvo un producto exento. Total $ ${money(row.total)}${who(row)}.`);
  } else if (isNC && iva === '0') {
    add('nc-sin-iva', 'alta', 'nc-sin-iva', `Nota de crédito sin IVA: ${label}`, `Tiene que llevar la misma alícuota que la factura que corrige (si corrige una COT, es NCT). Total $ ${money(row.total)}${who(row)}.`);
  } else if (isFactura && iva === '10.5') {
    const products = (row.products || []).filter(Boolean).slice(0, 6);
    add('factura-105', 'media', 'factura-105', `Factura al 10,5 %: ${label}`, `Solo vale si TODOS los productos son de 10,5 %. ${products.length ? `Productos: ${products.join(' · ')}.` : 'Sin renglones copiados todavía.'}${who(row)}`);
  } else if (isND && iva === '0') {
    add('nd-sin-iva', 'media', 'nd-sin-iva', `ND sin IVA: ${label}`, `Puede ser por intereses: confirmar. Total $ ${money(row.total)}${who(row)}.`);
  } else if (iva === 'otro' && tipo !== 'COT' && tipo !== 'NCT') {
    add('mezcla', 'media', 'mezcla', `IVA que no cierra: ${label}`, `Total ÷ neto no da 21 %, 10,5 % ni 0 %: mezcla de alícuotas o percepciones. Mirar a mano.${who(row)}`);
  }
  // NC con saldo = plata a favor del cliente sin aplicar (el «saldo negativo» de la cuenta). Avisar, no esconder.
  if ((isNC || tipo === 'NCT') && Number(row.saldo) > 0.009) {
    add('nc-sin-aplicar', 'baja', 'nc-sin-aplicar', `NC sin aplicar: ${label}`, `Saldo a favor del cliente $ ${money(row.saldo)}${who(row)}. Aplicarla a una factura o devolverla.`);
  }
  return found;
}

export const CHECK_LABELS = {
  'cot-iva': 'COT con IVA',
  'nct-iva': 'NCT con IVA',
  'factura-sin-iva': 'Facturas sin IVA',
  'nc-sin-iva': 'Notas de crédito sin IVA',
  'factura-105': 'Facturas al 10,5 % para confirmar',
  'nd-sin-iva': 'ND sin IVA (¿intereses?)',
  mezcla: 'IVA que no cierra (mirar a mano)',
  'nc-sin-aplicar': 'Notas de crédito sin aplicar',
};

// Corre los controles sobre todos los comprobantes y arma el resumen («Hoy hizo»).
export function closeReview(rows = []) {
  const findings = rows.flatMap(checkComprobante);
  const byCheck = {};
  for (const finding of findings) byCheck[finding.check] = (byCheck[finding.check] || 0) + 1;
  const errors = findings.filter((finding) => finding.prioridad === 'alta').length;
  const confirm = findings.filter((finding) => finding.prioridad === 'media').length;
  return { reviewed: rows.length, findings, byCheck, errors, confirm, info: findings.length - errors - confirm };
}

// «¿Se puede facturar el día 1?» en una línea.
export function closeVerdict(review) {
  if (!review.reviewed) return 'No hay comprobantes copiados: puede faltar sincronizar Contabilium.';
  if (review.errors) return `Antes del día 1 hay que corregir ${review.errors} ${review.errors === 1 ? 'comprobante' : 'comprobantes'}.`;
  if (review.confirm) return `Sin errores; quedan ${review.confirm} para confirmar.`;
  return 'Sin errores ni dudas (que no haya alertas no prueba que esté todo bien).';
}

// Meses a revisar: el actual y, los primeros 7 días, también el anterior (el cierre).
export function monthsToReview(today) {
  const [year, month, day] = String(today).split('-').map(Number);
  const current = `${year}-${String(month).padStart(2, '0')}`;
  if (day > 7) return [current];
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return [`${prevYear}-${String(prevMonth).padStart(2, '0')}`, current];
}
