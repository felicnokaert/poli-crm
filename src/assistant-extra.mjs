// Más respuestas del asistente sin costo (21/10, Felipe: "si todo lo que tenemos de info no gasta nada,
// usemos todo"): competidores de una familia (Academia → Competencia) y cuándo compró un cliente
// (comprobantes copiados de Contabilium). Todo sale de la base: nada se inventa.
import { plain } from './knowledge-search.mjs';
import { comprobanteAmount } from './customer-base.mjs';
import { AJUSTE_TITULO, COMPENSADO_HASTA_TEXTO, saldoCuenta } from './saldos-corte.mjs';

// ---- Competidores por familia ----
const RIVAL_ASK = /\b(competen\w*|competidor\w*|rivales?|quien(es)? (mas )?vende\w*|contra quien)\b/;
// Cómo nombra la gente cada familia de la ficha de competencia.
const FAMILY_WORDS = {
  poliuretano: ['poliuretano', 'pu', 'espuma', 'espumas', 'aislante', 'proyectado', 'pur'],
  poliurea: ['poliurea'],
  resinplast: ['resinplast', 'resina', 'resinas', 'epoxi', 'epoxy', 'poliester'],
  purmac: ['purmac', 'maquina', 'maquinas', 'equipo', 'equipos', 'proyectora', 'proyectoras'],
  penosil: ['penosil', 'sellador', 'selladores', 'silicona', 'adhesivo', 'adhesivos', 'easyspray'],
  carrozados: ['carrozado', 'carrozados', 'carroceria', 'carrocerias', 'camion', 'camiones', 'termico'],
  planchas: ['plancha', 'planchas', 'placa', 'placas', 'panel', 'paneles'],
  quimica: ['quimica', 'quimicos'],
};

export const asksRivals = (query) => RIVAL_ASK.test(plain(query));

export function rivalsFor(competitors = [], query) {
  if (!asksRivals(query)) return null;
  const words = plain(query).split(/[^a-z0-9]+/).filter(Boolean);
  const families = Object.entries(FAMILY_WORDS).filter(([, synonyms]) => synonyms.some((word) => words.includes(word))).map(([family]) => family);
  const list = competitors.filter((rival) => rival?.kind !== 'cliente')
    .filter((rival) => !families.length || (rival.families || []).some((family) => families.includes(plain(family))))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
  return { families, list };
}

// ---- Cuándo compró un cliente ----
const BUY_ASK = /\b(compr\w*|factur\w*|cotiz\w*|ultima compra|nos debe|le debe|debe|adeuda|deuda|saldo)\b/;
const BUY_FILLER = new Set(['cuando', 'compro', 'compraron', 'compra', 'compras', 'comprado', 'ultima', 'ultimo', 'vez', 'cliente', 'facturas', 'factura', 'facturamos', 'facturado', 'cotizacion', 'cotizaciones', 'cotizamos', 'nos', 'que', 'les', 'del', 'los', 'las', 'por', 'fue', 'hace', 'cuanto', 'cuantas', 'veces', 'empresa', 'saldo', 'debe', 'historial', 'para', 'con', 'una', 'sus', 'este', 'esta',
  // 06/12: palabras de la pregunta que no son el nombre del cliente («cuánto le debe Thorne», «qué clientes dejaron de comprar»).
  'deben', 'adeuda', 'deuda', 'clientes', 'dejaron', 'dejo', 'mes', 'semana', 'ano', 'tiene', 'tenemos', 'pendiente', 'todavia', 'aun', 'ultimos', 'meses', 'dias', 'dame', 'decime', 'pasame', 'sabes']);
// Preguntas de cómo usar la app («dónde cargo un comprobante de pago», «cómo cargo una orden de compra») o de toda la
// cartera («qué clientes dejaron de comprar»): no nombran a un cliente, no se buscan comprobantes.
const NOT_A_CLIENT = /^\s*(como|donde|en donde) (cargo|cargar|subo|subir|hago|hacer|veo|ver|registro|registrar|anoto|anotar|se carga|se hace|se ve|marco|marcar|apruebo|aprobar)\b|\b(que|cuales|cuantos) clientes\b|\bdejaron de comprar\b|\borden(es)? de compra\b/;

export const asksPurchases = (query) => BUY_ASK.test(plain(query));

// Palabras del nombre del cliente: lo que queda sin las palabras de "compra".
export function purchaseNameWords(query) {
  if (!asksPurchases(query) || NOT_A_CLIENT.test(plain(query))) return [];
  return [...new Set(plain(query).split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !BUY_FILLER.has(word) && !/^compr|^factur|^cotiz/.test(word)))].slice(0, 3);
}

// 30/11 (Felipe): la COT de Contabilium es una VENTA sin factura: cuenta como compra.
const INVOICE = /^(FC|COT)/i;
const CREDIT = /^NC/;
const daysAgo = (date, today) => Math.round((Date.parse(today) - Date.parse(date)) / 86400000);
const dmy = (date) => String(date || '').slice(0, 10).split('-').reverse().join('/');
const pesos = (value) => `$ ${Math.round(value).toLocaleString('es-AR')}`;

// Resumen por cliente: última compra, compras y facturado en 24 meses, última cotización y saldo.
export function purchaseSummary(rows = [], { today = new Date().toISOString().slice(0, 10) } = {}) {
  const byClient = new Map();
  for (const row of rows) {
    const name = String(row.cliente || '').trim();
    if (!name) continue;
    if (!byClient.has(name)) byClient.set(name, []);
    byClient.get(name).push(row);
  }
  const since = new Date(Date.parse(today) - 730 * 86400000).toISOString().slice(0, 10);
  return [...byClient.entries()].map(([name, list]) => {
    const sorted = [...list].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
    const invoices = sorted.filter((row) => INVOICE.test(row.tipo || ''));
    const recent = invoices.filter((row) => String(row.fecha) >= since);
    const credits = sorted.filter((row) => CREDIT.test(row.tipo || '') && String(row.fecha) >= since);
    const billed = recent.reduce((sum, row) => sum + comprobanteAmount(row), 0) - credits.reduce((sum, row) => sum + comprobanteAmount(row), 0);
    const quote = null; // las cotizaciones reales están en el cotizador, no en Contabilium
    const balance = invoices.reduce((sum, row) => sum + saldoCuenta(row), 0); // sin lo anterior al 01/01/2026 (src/saldos-corte.mjs)
    const companies = [...new Set(sorted.map((row) => row.company))];
    // 22/10 (Felipe: "que aprenda de los clientes, por lo que compra, su frecuencia"): cada cuántos días
    // compra (mediana entre días de compra), cuándo le tocaría y si viene comprando más o menos que antes.
    const days = [...new Set(invoices.map((row) => String(row.fecha).slice(0, 10)))].sort();
    const gaps = days.slice(1).map((day, index) => daysAgo(days[index], day)).filter((gap) => gap > 0).sort((a, b) => a - b);
    const everyDays = gaps.length >= 2 ? gaps[Math.floor(gaps.length / 2)] : null;
    const lastDay = days[days.length - 1];
    const late = everyDays && lastDay ? daysAgo(lastDay, today) - everyDays : null;
    const yearAgo = new Date(Date.parse(today) - 365 * 86400000).toISOString().slice(0, 10);
    const sumOf = (list) => list.reduce((sum, row) => sum + comprobanteAmount(row), 0);
    const last12 = sumOf(recent.filter((row) => String(row.fecha) >= yearAgo));
    const prev12 = sumOf(recent.filter((row) => String(row.fecha) < yearAgo));
    return { name, companies, last: invoices[0] || null, lastQuote: quote || null, purchases24: recent.length, billed24: billed, invoices: invoices.length, balance, recentRows: sorted.slice(0, 5), everyDays, late, last12, prev12 };
  }).sort((a, b) => String(b.last?.fecha || '').localeCompare(String(a.last?.fecha || '')));
}

export function purchaseLine(summary, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const parts = [];
  if (summary.last) parts.push(`Última compra: ${dmy(summary.last.fecha)} (hace ${daysAgo(summary.last.fecha, today)} días, ${summary.last.tipo} ${pesos(comprobanteAmount(summary.last))})`);
  else parts.push('Sin facturas en lo copiado de Contabilium');
  parts.push(`${summary.purchases24} compra${summary.purchases24 === 1 ? '' : 's'} en 24 meses${summary.purchases24 ? ` por ${pesos(summary.billed24)}` : ''}`);
  if (summary.lastQuote) parts.push(`última cotización ${dmy(summary.lastQuote.fecha)}`);
  if (summary.balance > 0) parts.push(`saldo pendiente ${pesos(summary.balance)}`);
  if (summary.everyDays) {
    const when = summary.late > 15 ? `ya pasaron ${summary.late} días de cuando solía volver: conviene llamarlo` : summary.late >= -15 ? 'le toca comprar por estos días' : `le tocaría en unos ${-summary.late} días`;
    parts.push(`suele comprar cada ~${summary.everyDays} días (${when})`);
  }
  if (summary.prev12 > 0 && summary.last12 >= 0) {
    const change = Math.round(((summary.last12 - summary.prev12) / summary.prev12) * 100);
    if (Math.abs(change) >= 20) parts.push(`últimos 12 meses ${change > 0 ? `+${change}` : change} % contra los 12 anteriores`);
  }
  return parts.join(' · ');
}

// Número de comprobante escrito en la pregunta ("FCA 0006-00011425", "0006 00011425" o "6-11425"): punto de venta + número.
export function invoiceNumbersOf(query) {
  const found = new Set();
  for (const match of String(query || '').matchAll(/\b(\d{1,5})\s*[-–/ ]\s*(\d{3,8})\b/g)) {
    const [point, number] = [match[1], match[2]];
    if (point.length > 5 || number.length < 4) continue;
    found.add(`${point.padStart(4, '0')}-${number.padStart(8, '0')}`);
  }
  return [...found].slice(0, 3);
}

export const invoiceLine = (row) => `${dmy(row.fecha)} · ${row.tipo} ${row.numero} · ${row.company} · ${row.cliente || 'sin cliente'} · ${pesos(Number(row.total) || 0)}${saldoCuenta(row) > 0 ? ` · saldo ${pesos(saldoCuenta(row))}` : Number(row.saldo) > 0 ? ` · saldo en cero por ${AJUSTE_TITULO.toLowerCase()} al ${COMPENSADO_HASTA_TEXTO} (no se debe)` : ''}`;

// Para el contexto de la IA.
export function extraContext({ rivals = null, purchases = [], invoices = [], today } = {}) {
  const lines = [];
  if (rivals?.list?.length) lines.push(`Competidores de ventas directas (fuera de Mercado Libre; cargados en Academia)${rivals.families.length ? ` (familia: ${rivals.families.join(', ')})` : ''}:`, ...rivals.list.slice(0, 25).map((rival) => `- ${rival.name}${rival.families?.length ? ` [${rival.families.join(', ')}]` : ''}${rival.summary ? `: ${String(rival.summary).slice(0, 200)}` : ''}`));
  if (purchases.length) lines.push('Compras según los comprobantes copiados de Contabilium (montos tal como figuran ahí; el historial todavía se está completando):', ...purchases.slice(0, 5).map((summary) => `- ${summary.name} (${summary.companies.join(', ')}): ${purchaseLine(summary, { today })}`));
  if (invoices.length) lines.push('Comprobantes de Contabilium que coinciden con el número escrito:', ...invoices.slice(0, 5).map((row) => `- ${invoiceLine(row)}`));
  return lines.join('\n');
}
