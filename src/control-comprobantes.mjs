// Controles de comprobantes del «agente contador» (05/12, Felipe: «controlar los LP y los comprobantes»). Lógica pura y
// determinística (sin IA): solo mira la copia de Contabilium y avisa; nunca escribe en Contabilium. Quien corrige es una
// persona en Contabilium. Junta tres controles en un solo resultado (Facturación → Controles, Qué atender hoy y la
// Mesa chica → Administración y finanzas):
//   1. Tipo de cambio (src/control-tc.mjs): comprobantes en dólares y LP contra el dólar BNA del día o su factura.
//   2. Importes inconsistentes: neto mayor que el total, signo al revés, saldo mayor que el total, COT con IVA, factura
//      A/B sin IVA, factura al 10,5 % (confirmar) y alícuotas que no cierran (mirar a mano).
//   3. Punto de venta inesperado: el comprobante sale de un punto de venta que esa empresa no usa (POINTS_OF_SALE).
// Las reglas de IVA son un BORRADOR para validar con el contador (skill contador-poliplast).
import { POINTS_OF_SALE, companyLabel, currencyOf, kindOf, money } from './billing-view.mjs';
import { isDraftComprobante } from './contabilium-draft.mjs';
import { checkExchangeRates } from './control-tc.mjs';

const num = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const shortDate = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : '');

/** Punto de venta = los 4 primeros números del comprobante (0006-00011425 → 0006). '' si no tiene ese formato. */
export function pvOf(numero = '') {
  const match = String(numero || '').trim().match(/^(\d{4,5})-\d+/);
  return match ? match[1].slice(-4).padStart(4, '0') : '';
}

/** Letra de la factura (FCA → A). '' si no es factura. */
const letterOf = (tipo = '') => { const t = String(tipo).toUpperCase(); return /^(FC|NC|ND)[ABCEM]$/.test(t) ? t.slice(-1) : ''; };

/** Alícuota que se deduce de total ÷ neto (el renglón no trae la alícuota). */
export function ivaOf(total, neto) {
  const t = Math.abs(num(total) ?? 0);
  const n = Math.abs(num(neto) ?? 0);
  if (!(n > 0) || !(t > 0)) return { ratio: null, iva: 'sin-dato' };
  const ratio = t / n;
  if (near(ratio, 1.21, 0.006)) return { ratio, iva: '21' };
  if (near(ratio, 1.105, 0.006)) return { ratio, iva: '10.5' };
  if (near(ratio, 1, 0.003)) return { ratio, iva: '0' };
  return { ratio, iva: 'otro' };
}

export const CHECKS = {
  'neto-mayor': { label: 'Neto mayor que el total', grave: true, fix: 'El neto no puede superar al total: revisá los importes del comprobante en Contabilium.' },
  signo: { label: 'Signo al revés', grave: true, fix: 'Las facturas, débitos y COT van en positivo y las notas de crédito en negativo: revisá el comprobante.' },
  'saldo-mayor': { label: 'Saldo mayor que el total', grave: true, fix: 'Le falta cobrar más de lo que se facturó: revisá los cobros imputados en Contabilium.' },
  'cot-con-iva': { label: 'COT con IVA', grave: true, fix: 'Una COT es venta sin factura: ningún producto lleva IVA. Corregila en Contabilium.' },
  'factura-sin-iva': { label: 'Factura A o B sin IVA', grave: true, fix: 'Una factura A o B lleva IVA (salvo producto exento marcado como tal). Revisala en Contabilium.' },
  'factura-10-5': { label: 'Factura al 10,5 %', grave: false, fix: 'Solo si TODOS sus productos son de 10,5 %: confirmalo con administración.' },
  'nd-sin-iva': { label: 'Nota de débito sin IVA', grave: false, fix: 'Puede ser de intereses: confirmalo con administración.' },
  'iva-raro': { label: 'IVA que no cierra', grave: false, fix: 'Total ÷ neto no da 21 % ni 10,5 %: mezcla de alícuotas o percepciones. Mirarlo a mano.' },
  'total-cero': { label: 'Total en cero', grave: false, fix: 'Comprobante sin importe: confirmá que no sea un error de carga.' },
};

/**
 * Importes inconsistentes. rows: {company, id, tipo, numero, fecha, cliente, total, neto, saldo, moneda}.
 * Devuelve una fila por comprobante con problemas: { ..., checks: [{ id, label, grave, fix, detail }], grave }.
 */
export function checkAmounts(rows = []) {
  const out = [];
  for (const row of rows) {
    if (!row || isDraftComprobante(row)) continue;
    const kind = kindOf(row.tipo);
    if (kind === 'otros') continue; // LP y otros: los mira el control de tipo de cambio
    const total = num(row.total);
    const neto = num(row.neto);
    const saldo = num(row.saldo);
    if (total === null) continue;
    const checks = [];
    const add = (id, detail = '') => checks.push({ id, ...CHECKS[id], detail });
    const credit = kind === 'creditos';
    if (Math.abs(total) < 0.005) add('total-cero');
    if ((credit && total > 0.5) || (!credit && total < -0.5)) add('signo', `total ${money(total, currencyOf(row.moneda))}`);
    if (neto !== null && Math.abs(neto) > Math.abs(total) + 0.01 && Math.abs(total) > 0.005) add('neto-mayor', `neto ${money(neto, currencyOf(row.moneda))} contra total ${money(total, currencyOf(row.moneda))}`);
    if (saldo !== null && Math.abs(saldo) > Math.abs(total) + 1 && Math.abs(total) > 0.005) add('saldo-mayor', `saldo ${money(saldo, currencyOf(row.moneda))} contra total ${money(total, currencyOf(row.moneda))}`);
    const { ratio, iva } = ivaOf(total, neto);
    if (ratio !== null && !checks.some((check) => check.id === 'neto-mayor')) {
      const pct = `total ÷ neto = ${ratio.toFixed(3)}`;
      const letter = letterOf(row.tipo);
      if (kind === 'cotizaciones' && (iva === '21' || iva === '10.5')) add('cot-con-iva', `IVA ${iva.replace('.', ',')} % (${pct})`);
      else if (kind === 'facturas' && (letter === 'A' || letter === 'B') && iva === '0') add('factura-sin-iva', pct);
      else if (kind === 'facturas' && iva === '10.5') add('factura-10-5', pct);
      else if (kind === 'debitos' && iva === '0') add('nd-sin-iva', pct);
      else if (kind !== 'cotizaciones' && letter !== 'E' && iva === 'otro') add('iva-raro', pct);
    }
    if (!checks.length) continue;
    out.push({
      company: row.company, id: String(row.id ?? ''), tipo: row.tipo || '', numero: row.numero || '', fecha: String(row.fecha || '').slice(0, 10),
      cliente: row.cliente || '', total, moneda: currencyOf(row.moneda), checks, grave: checks.some((check) => check.grave),
    });
  }
  return out.sort((a, b) => (b.grave - a.grave) || b.fecha.localeCompare(a.fecha));
}

/**
 * Punto de venta inesperado: comprobantes cuyo punto de venta no está entre los de su empresa (POINTS_OF_SALE).
 * Se agrupa por empresa + punto de venta (si aparece seguido, probablemente es un punto nuevo: hay que sumarlo a la
 * lista; si aparece una o dos veces, probablemente es un error de carga).
 */
export function checkPointsOfSale(rows = [], known = POINTS_OF_SALE) {
  const groups = new Map();
  for (const row of rows) {
    if (!row || isDraftComprobante(row) || kindOf(row.tipo) === 'otros') continue;
    const list = known[row.company];
    if (!list) continue; // empresa sin lista conocida: no se puede juzgar
    const pv = pvOf(row.numero);
    if (!pv || list.includes(pv)) continue;
    const key = `${row.company}|${pv}`;
    const group = groups.get(key) || { company: row.company, pv, count: 0, examples: [], last: '' };
    group.count += 1;
    const fecha = String(row.fecha || '').slice(0, 10);
    if (fecha > group.last) group.last = fecha;
    if (group.examples.length < 5) group.examples.push({ tipo: row.tipo || '', numero: row.numero || '', fecha, cliente: row.cliente || '' });
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => ({
    ...group,
    known: known[group.company] || [],
    likely: group.count <= 3 ? 'error' : 'nuevo',
    fix: group.count <= 3
      ? `Punto de venta ${group.pv} no es de ${companyLabel(group.company)}: puede ser un error de carga. Revisalo en Contabilium.`
      : `${companyLabel(group.company)} usa el punto de venta ${group.pv} (${group.count} comprobantes): si es nuevo, hay que sumarlo a la lista de la app.`,
  })).sort((a, b) => a.count - b.count || b.last.localeCompare(a.last));
}

/**
 * Los tres controles juntos. rows: comprobantes del período (todas las clases, con neto y saldo). related: facturas
 * citadas más viejas (para el tipo de cambio). rates: historial del dólar BNA (recibos.tipo_cambio).
 */
export function runControles(rows = [], { rates = [], related = [] } = {}) {
  const tc = checkExchangeRates(rows, { rates, related });
  const amounts = checkAmounts(rows);
  const pvs = checkPointsOfSale(rows);
  return {
    tc, amounts, pvs,
    summary: {
      revisados: rows.length,
      tc: tc.flagged.length,
      lp: tc.summary.lpFlagged,
      tcImpactArs: tc.summary.impactArs,
      importesGraves: amounts.filter((row) => row.grave).length,
      importesRevisar: amounts.filter((row) => !row.grave).length,
      pvErrores: pvs.filter((group) => group.likely === 'error').reduce((sum, group) => sum + group.count, 0),
      pvNuevos: pvs.filter((group) => group.likely === 'nuevo').length,
    },
  };
}

/** Alerta de «Qué atender hoy» por importes graves y puntos de venta inesperados (la de tipo de cambio es aparte). */
export function controlesAlerts(result) {
  const out = [];
  const graves = (result?.amounts || []).filter((row) => row.grave);
  if (graves.length) {
    const ej = graves.slice(0, 3).map((row) => `${row.tipo} ${row.numero} (${row.checks.filter((check) => check.grave).map((check) => check.label.toLowerCase()).join(', ')})`).join('; ');
    out.push({
      type: 'comprobante-inconsistente', entity_id: 'todos', source: 'contabilium', severity: 'media',
      title: `${graves.length} comprobante${graves.length === 1 ? '' : 's'} con importes que no cierran`,
      detail: `Ej.: ${ej}. Se corrige en Contabilium.`,
      link: { view: 'facturacion', tab: 'Controles' },
    });
  }
  const errores = (result?.pvs || []).filter((group) => group.likely === 'error');
  if (errores.length) {
    const n = errores.reduce((sum, group) => sum + group.count, 0);
    out.push({
      type: 'punto-venta-inesperado', entity_id: 'todos', source: 'contabilium', severity: 'baja',
      title: `${n} comprobante${n === 1 ? '' : 's'} con un punto de venta inesperado`,
      detail: errores.slice(0, 3).map((group) => `${group.pv} en ${companyLabel(group.company)} (${group.examples[0]?.tipo} ${group.examples[0]?.numero})`).join('; '),
      link: { view: 'facturacion', tab: 'Controles' },
    });
  }
  return out;
}

/** Texto para la Mesa chica (Administración y finanzas): corto, con números y ejemplos. */
export function controlesSection(result, { title = 'Controles de comprobantes (60 días, agente contador)' } = {}) {
  if (!result) return `## ${title}\n(no se pudo leer)`;
  const s = result.summary;
  const lines = [
    `Revisados: ${s.revisados} comprobantes. Tipo de cambio distinto: ${s.tc}${s.lp ? ` (${s.lp} LP)` : ''}, diferencia ${Math.round(s.tcImpactArs).toLocaleString('es-AR')} pesos. Importes que no cierran: ${s.importesGraves} graves y ${s.importesRevisar} para confirmar. Punto de venta inesperado: ${s.pvErrores} comprobantes${s.pvNuevos ? ` y ${s.pvNuevos} punto(s) nuevo(s) para sumar a la lista` : ''}.`,
    ...result.tc.flagged.slice(0, 4).map((row) => `- TC: ${row.tipo} ${row.numero} del ${shortDate(row.fecha)} usó ${row.used} y correspondía ${row.expected} (${row.reference}); ${row.impactArs > 0 ? 'de más' : 'de menos'} ${Math.round(Math.abs(row.impactArs)).toLocaleString('es-AR')} pesos.`),
    ...result.amounts.filter((row) => row.grave).slice(0, 4).map((row) => `- Importe: ${row.tipo} ${row.numero} (${companyLabel(row.company)}): ${row.checks.filter((check) => check.grave).map((check) => `${check.label.toLowerCase()}${check.detail ? ` (${check.detail})` : ''}`).join('; ')}.`),
    ...result.pvs.slice(0, 3).map((group) => `- Punto de venta: ${group.fix}`),
    'Nunca se corrige desde la app: lo corrige una persona en Contabilium. Las reglas de IVA son un borrador a validar con el contador.',
  ];
  return `## ${title}\n${lines.join('\n')}`;
}

/** Texto para pasarle a quien corrige (importes y puntos de venta). */
export function copyControles(result, companyName = companyLabel) {
  const lines = [];
  for (const row of (result?.amounts || []).filter((item) => item.grave)) {
    lines.push(`• ${companyName(row.company)} ${row.tipo} ${row.numero} del ${shortDate(row.fecha)} (${row.cliente || 'sin cliente'}, ${money(row.total, row.moneda)}): ${row.checks.map((check) => `${check.label}${check.detail ? ` — ${check.detail}` : ''}`).join('; ')}`);
  }
  for (const group of result?.pvs || []) {
    lines.push(`• Punto de venta ${group.pv} en ${companyName(group.company)} (${group.count}): ${group.examples.map((ex) => `${ex.tipo} ${ex.numero}`).join(', ')}`);
  }
  if (!lines.length) return 'Sin comprobantes con importes o puntos de venta para revisar.';
  return ['Comprobantes para revisar en Contabilium:', ...lines].join('\n');
}

