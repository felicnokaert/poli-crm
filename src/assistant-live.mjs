// Poli con el dato EN VIVO (6/12, Felipe: «nos hace falta la inteligencia artificial, que sea mejor que la competencia»).
// Hasta hoy, cuando le preguntaban por cheques, cobros, etiquetas, pedidos, preguntas de ML, presupuestos, deudores o
// ventas del mes, Poli solo mandaba a la pantalla (src/assistant-where.mjs). Ahora, en esos temas, lee un resumen CHICO
// con la sesión de la persona (manda la RLS de la base) y lo suma al contexto. Lógica pura (sin red): qué temas pide la
// pregunta, quién puede leer cada uno, cómo se escribe cada resumen y el orquestador con tiempo límite por lectura.
// Los lectores reales están en src/assistant-live-data.js (se inyectan, así las pruebas no tocan la base).
//
// Permisos, en tres capas: (1) acá no se lee lo que la persona no ve en el menú (canReadLive); (2) cada parte va con su
// módulo y el servidor (lib/assistant-scope.mjs scopedContext) saca las que no le tocan; (3) la base devuelve solo lo
// que su sesión puede leer. Si una lectura falla o tarda más de 3 s, no se agrega nada y queda la derivación de siempre.
// Montos: cada cosa en su moneda; pesos y dólares nunca se suman.
import { whereFor } from './assistant-where.mjs';
import { quienDelCheque } from './cheque-format.mjs';
import { plain } from './knowledge-search.mjs';

export const LIVE_TIMEOUT_MS = 3000;

// Tema de «dónde está» → lectura en vivo.
const FROM_WHERE = {
  cheques: 'cheques', 'cobros-revisar': 'cobros', etiquetas: 'etiquetas', despachar: 'entregas', 'preguntas-ml': 'preguntas-ml',
  embudo: 'presupuestos', deudores: 'deudores', saldos: 'deudores', vendedores: 'ventas', 'mis-ventas': 'ventas',
};
// Formas de preguntar que «dónde está» no toma (o que piden el dato y no la pantalla).
const EXTRA = [
  ['entregas', /\b(trabad\w*|pedidos? (de entregas|sin despachar|para despachar|por despachar))\b/],
  ['presupuestos', /\bpresupuestos?\b.*\b(abiert\w*|pendientes?|tengo|tenemos|hay|sin cerrar)\b|\b(mis|cuantos) presupuestos?\b/],
  ['cobros', /\b(cobros?|pagos?) (sin|por|para) (revisar|confirmar|asignar)\b/],
  ['preguntas-ml', /\bpreguntas?\b.*\b(sin responder|pendientes?|por responder)\b/],
  ['ventas', /\b(quien(es)? (vend\w*|vende) mas|ranking de vendedores|como vengo|cuanto llevo)\b/],
  ['deudores', /\b(ranking de deudores|quien(es)? (nos )?debe\w* mas|mayores deudores)\b/],
];

/** Temas en vivo que pide la pregunta (sin repetir, en el orden en que aparecen). */
export function liveTopicsFor(question = '') {
  const text = plain(question);
  if (!text.trim()) return [];
  const out = new Set();
  for (const topic of whereFor(question, { max: 12 })) if (FROM_WHERE[topic.id]) out.add(FROM_WHERE[topic.id]);
  for (const [id, re] of EXTRA) if (re.test(text)) out.add(id);
  return [...out];
}

// Temas con plata o datos de ventas: expedición y depósito nunca los leen, aunque tengan algo tildado de más.
export const MONEY_TOPICS = new Set(['cheques', 'cobros', 'presupuestos', 'deudores', 'ventas']);
export const SEE_ALL_ROLES = new Set(['admin', 'gerencia', 'jefe_ventas']);

/** ¿Quien pregunta ve todo el equipo (rankings, presupuestos de todos)? Misma regla que Mis ventas y Deudores. */
export const seesTeam = (access = {}) => SEE_ALL_ROLES.has(String(access.role || ''));

/** ¿Se puede leer este tema para esta persona? access = { role, allows(module) } (allows = lo que la app muestra en el menú). */
export function canReadLive(topic, access = {}) {
  const role = String(access.role || '');
  const allows = typeof access.allows === 'function' ? access.allows : () => false;
  if (MONEY_TOPICS.has(topic) && (role === 'expedicion' || role === 'deposito')) return false;
  switch (topic) {
    case 'cheques': return Boolean(allows('recibos')) || role === 'admin' || role === 'gerencia';
    case 'cobros': return Boolean(allows('recibos'));
    case 'etiquetas': return Boolean(allows('etiquetas'));
    case 'entregas': return Boolean(allows('entregas'));
    case 'preguntas-ml': return Boolean(allows('mercadolibre'));
    case 'presupuestos': return Boolean(allows('sales')) || seesTeam(access);
    case 'deudores': return Boolean(allows('sales')) || seesTeam(access) || Boolean(allows('facturacion'));
    case 'ventas': return Boolean(allows('sales')) || seesTeam(access);
    default: return false;
  }
}

// Módulo de cada parte (lo usa el servidor para volver a filtrar). Lo de todo el equipo pide Gerencia → Ventas o
// RADAR → Venta directa (Gerencia y Jefe de ventas de fábrica); lo propio, el módulo Ventas.
export const LIVE_MODULES = {
  cheques: ['recibos', 'gerencia.administracion'],
  cobros: 'recibos',
  etiquetas: 'etiquetas',
  entregas: 'entregas',
  'preguntas-ml': 'mercadolibre',
  own: 'sales',
  team: ['gerencia.ventas', 'radar.directa'],
  deudoresTeam: ['facturacion', 'gerencia.ventas', 'radar.directa'],
};

/** Una promesa con tiempo límite: si tarda más (o falla), devuelve null. */
export function withTimeout(promise, ms = LIVE_TIMEOUT_MS) {
  let timer;
  const limit = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([Promise.resolve(promise).catch(() => null), limit]).finally(() => clearTimeout(timer));
}

// ---------- formato ----------
const n0 = (n) => Math.round(Number(n) || 0).toLocaleString('es-AR');
const n2 = (n) => (Number(n) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtMoney = (value, currency = 'ARS') => (currency === 'USD' ? `US$ ${n2(value)}` : `$ ${n0(value)}`);
const dmy = (iso = '') => (/^\d{4}-\d{2}-\d{2}/.test(String(iso)) ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : '');
const cut = (text, max = 40) => { const t = String(text || '').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };
const DAY = 86400000;
const daysBetween = (from, to) => Math.max(0, Math.round((Date.parse(`${String(to).slice(0, 10)}T12:00:00Z`) - Date.parse(`${String(from).slice(0, 10)}T12:00:00Z`)) / DAY));
const byCurrency = (rows, get = (row) => row) => {
  const out = {};
  for (const row of rows) { const { currency, amount } = get(row); const c = currency === 'USD' ? 'USD' : 'ARS'; out[c] = (out[c] || 0) + (Number(amount) || 0); }
  return out;
};
const currencyLine = (totals = {}) => ['ARS', 'USD'].filter((c) => totals[c]).map((c) => fmtMoney(totals[c], c)).join(' y ') || '$ 0';
const HEAD = (label) => `EN VIVO (${label}, leído recién con tu usuario; usá estos números y nombrá la pantalla si quiere el detalle):`;

/** Fin de semana (domingo) de un día AAAA-MM-DD. */
export function weekEnd(today) {
  const d = new Date(`${today}T12:00:00Z`);
  const dow = d.getUTCDay();
  return new Date(d.getTime() + ((7 - dow) % 7) * DAY).toISOString().slice(0, 10);
}

/** Cheques/e-cheq en cartera por FECHA DE COBRO (fecha_pago): vencidos, hoy y esta semana, por moneda.
 *  rows: [{ importe, fecha_pago, es_electronico, banco, librador_nombre, moneda }] (solo en cartera). */
export function chequesText(rows = [], today) {
  const end = weekEnd(today);
  const list = rows.filter((row) => row && row.fecha_pago);
  const late = list.filter((row) => row.fecha_pago < today);
  const hoy = list.filter((row) => row.fecha_pago === today);
  const week = list.filter((row) => row.fecha_pago > today && row.fecha_pago <= end);
  const sum = (part) => currencyLine(byCurrency(part, (row) => ({ currency: row.moneda, amount: row.importe })));
  const lines = [HEAD('Cobros → Cheques')];
  lines.push(`- Cheques y e-cheqs en cartera que se cobran HOY (${dmy(today)}): ${hoy.length}${hoy.length ? ` · ${sum(hoy)}` : ''}.`);
  lines.push(`- Del resto de esta semana (hasta el domingo ${dmy(end)}): ${week.length}${week.length ? ` · ${sum(week)}` : ''}.`);
  if (late.length) lines.push(`- Ya pasó su fecha de cobro y siguen en cartera (depositarlos o revisar): ${late.length} · ${sum(late)}.`);
  const next = [...hoy, ...week].sort((a, b) => String(a.fecha_pago).localeCompare(String(b.fecha_pago))).slice(0, 3);
  if (next.length) lines.push(`- Próximos: ${next.map((row) => `${dmy(row.fecha_pago)} ${row.es_electronico ? 'e-cheq' : 'cheque'} ${fmtMoney(row.importe, row.moneda)}${(() => { const q = quienDelCheque(row.pago || {}, row.librador_nombre); const n = q.cliente || q.librador; return n ? ` de ${cut(n, 30)}` : ''; })()}`).join('; ')}.`);
  lines.push('(La fecha es la de COBRO del cheque. Pesos y dólares van por separado.)');
  return lines.join('\n');
}

/** Cobros por revisar: cantidad y los 3 más viejos. data = { count, oldest: [{ created_at, importe, moneda, cliente_texto, tipo }] }. */
export function cobrosText({ count = 0, oldest = [] } = {}, today) {
  const lines = [HEAD('Cobros → Por revisar')];
  lines.push(`- Comprobantes de pago por revisar (sin confirmar): ${count}.`);
  if (oldest.length) lines.push(`- Los más viejos: ${oldest.slice(0, 3).map((row) => `${fmtMoney(row.importe, row.moneda)}${row.cliente_texto ? ` de ${cut(row.cliente_texto, 30)}` : ''} (subido hace ${daysBetween(row.created_at, today)} días)`).join('; ')}.`);
  return lines.join('\n');
}

/** Etiquetas de Mercado Libre pendientes de preparar. data = { total, cortes: [{ hora, envios, unidades }], ultimo, atrasadas, proximo, sinCorteHoy, cuentas: {nick: n} }. */
export function etiquetasText(data = {}) {
  const lines = [HEAD('Etiquetas → Pendientes')];
  lines.push(`- Etiquetas que faltan preparar (sin Full ni canceladas): ${data.total || 0}.`);
  if (data.sinCorteHoy) lines.push('- Hoy no hay cortes (fin de semana, feriado o día sin corte): todo va al primer corte del próximo día hábil.');
  for (const corte of data.cortes || []) if (corte.envios) lines.push(`- Corte de las ${String(corte.hora).padStart(2, '0')}:00: ${corte.envios} etiquetas (${corte.unidades} unidades).`);
  if (data.ultimo?.envios) lines.push(`- Último tramo de hoy (después del último corte): ${data.ultimo.envios} etiquetas.`);
  if (data.atrasadas) lines.push(`- Atrasadas (de un corte que ya pasó): ${data.atrasadas}.`);
  if (data.proximo) lines.push(`- Para el próximo día con corte: ${data.proximo}.`);
  const cuentas = Object.entries(data.cuentas || {}).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (cuentas.length) lines.push(`- Por cuenta: ${cuentas.map(([name, count]) => `${name} ${count}`).join(', ')}.`);
  return lines.join('\n');
}

/** Pedidos de Entregas. data = { paraHoy: [{estado}], porEstado: {estado: n}, trabados: [{ codigo, cliente, tipo, dias }] }. */
export function entregasText(data = {}) {
  const lines = [HEAD('Entregas → Expedición hoy')];
  const estados = Object.entries(data.porEstado || {}).filter(([, count]) => count).map(([estado, count]) => `${count} ${estado}`);
  lines.push(`- Pedidos pendientes de salir: ${data.pendientes || 0}${estados.length ? ` (${estados.join(', ')})` : ''}.`);
  if (data.despachadosHoy) lines.push(`- Despachados hoy: ${data.despachadosHoy}.`);
  const stuck = data.trabados || [];
  lines.push(`- Trabados: ${stuck.length}${stuck.length ? ` — ${stuck.slice(0, 3).map((p) => `${p.codigo ? `#${p.codigo} ` : ''}${cut(p.cliente, 28)} (${p.tipo === 'impreso' ? 'impreso y no salió' : 'despachado sin entregar'} hace ${p.dias} días hábiles)`).join('; ')}` : ''}.`);
  return lines.join('\n');
}

/** Preguntas de ML sin responder. rows: [{ seller_id, asked_at }]; nick: { seller_id: apodo }. */
export function preguntasText(rows = [], nick = {}, now = Date.now()) {
  const lines = [HEAD('Mercado Libre → Preguntas')];
  lines.push(`- Preguntas sin responder: ${rows.length}.`);
  const counts = {};
  for (const row of rows) { const name = nick[String(row.seller_id)] || `cuenta ${row.seller_id}`; counts[name] = (counts[name] || 0) + 1; }
  const parts = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (parts.length) lines.push(`- Por cuenta: ${parts.map(([name, count]) => `${name} ${count}`).join(', ')}.`);
  const oldest = [...rows].filter((row) => row.asked_at).sort((a, b) => String(a.asked_at).localeCompare(String(b.asked_at)))[0];
  if (oldest) {
    const hours = Math.max(0, Math.round((Number(now) - Date.parse(oldest.asked_at)) / 3600000));
    lines.push(`- La más vieja: hace ${hours >= 48 ? `${Math.round(hours / 24)} días` : `${hours} horas`} (${nick[String(oldest.seller_id)] || `cuenta ${oldest.seller_id}`}).`);
  }
  return lines.join('\n');
}

const QUOTE_STATUS = { borrador: 'borrador', enviada: 'enviado', aceptada: 'aceptado' };
/** Presupuestos abiertos (borrador, enviado, aceptado). rows: [{ quote_number, client_name, status, created_at, owner_id }]. team: nombres por owner_id (solo para quien ve a todo el equipo). */
export function presupuestosText(rows = [], { today, team = null } = {}) {
  const lines = [HEAD(team ? 'Ventas → Embudo, todo el equipo' : 'Ventas → Embudo, tus presupuestos')];
  const status = {};
  for (const row of rows) status[row.status] = (status[row.status] || 0) + 1;
  lines.push(`- Presupuestos abiertos${team ? ' del equipo' : ' tuyos'}: ${rows.length}${rows.length ? ` (${Object.entries(status).map(([s, c]) => `${c} ${QUOTE_STATUS[s] || s}`).join(', ')})` : ''}.`);
  if (team && rows.length) {
    const owners = {};
    for (const row of rows) { const name = team[String(row.owner_id)] || 'sin dueño'; owners[name] = (owners[name] || 0) + 1; }
    lines.push(`- Por comercial: ${Object.entries(owners).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => `${name} ${count}`).join(', ')}.`);
  }
  const old = [...rows].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).slice(0, 3);
  if (old.length) lines.push(`- Los más viejos: ${old.map((row) => `${row.quote_number ? `N° ${row.quote_number} ` : ''}${cut(row.client_name, 28) || 'sin cliente'} (${QUOTE_STATUS[row.status] || row.status}, hace ${daysBetween(row.created_at, today)} días${team ? `, ${team[String(row.owner_id)] || 'sin dueño'}` : ''})`).join('; ')}.`);
  return lines.join('\n');
}

const debeLine = (debe = {}) => ['ARS', 'USD'].filter((c) => Number(debe[c]) > 0.5).map((c) => fmtMoney(debe[c], c)).join(' y ') || '$ 0';
/** Deudores. list: filas de sellerDebtors (debe {ARS, USD}, usdEq, days, cliente). mine = solo los de la persona. */
export function deudoresText(list = [], { mine = false, totals = null } = {}) {
  const lines = [HEAD(mine ? 'Ventas → Deudores, tus clientes' : 'Facturación → Saldos, ranking de deudores')];
  lines.push(`- Clientes que deben${mine ? ' (tuyos)' : ''}: ${list.length}${totals?.debe ? ` · total ${debeLine(totals.debe)}` : ''}.`);
  const top = list.slice(0, 5);
  if (top.length) lines.push(`- ${mine ? 'Los que más te deben' : 'Los que más deben'}: ${top.map((row, index) => `${index + 1}) ${cut(row.cliente, 32)} ${debeLine(row.debe)} (lo más viejo, ${row.days} días)`).join('; ')}.`);
  lines.push('(Saldos de Contabilium con el corte al 01/01/2026, sin Mercado Libre. Pesos y dólares por separado; el orden es por el equivalente en dólares al dólar de cada comprobante.)');
  return lines.join('\n');
}

/** Ventas del mes (dólares sin IVA, misma cuenta que Mis ventas / Gerencia). ranking: [{ name, usd }]; mine: { usd } o null. */
export function ventasText({ ranking = null, mine = null, label = 'este mes' } = {}) {
  const lines = [HEAD(ranking ? 'Gerencia → Ventas, por vendedor' : 'Ventas → Mis ventas')];
  if (ranking) {
    const top = ranking.filter((row) => Math.abs(row.usd) >= 0.5).slice(0, 8);
    lines.push(`- Quién vende más ${label} (US$ sin IVA, Contabilium, sin Mercado Libre): ${top.length ? top.map((row, index) => `${index + 1}) ${row.name} ${fmtMoney(row.usd, 'USD')}`).join('; ') : 'todavía no hay ventas cargadas'}.`);
  }
  if (mine) lines.push(`- Lo que vendiste ${label}: ${fmtMoney(mine.usd, 'USD')} sin IVA${mine.clientes ? ` en ${mine.clientes} clientes` : ''}${mine.top ? `; tu mejor cliente: ${cut(mine.top.cliente, 30)} ${fmtMoney(mine.top.usd, 'USD')}` : ''}.`);
  if (!ranking && !mine) return '';
  return lines.join('\n');
}

/**
 * Orquestador: para cada tema que pide la pregunta y la persona puede leer, llama a su lector con tiempo límite y arma
 * la parte del contexto. readers: { cheques(), cobros(), etiquetas(), entregas(), preguntas(), presupuestos({team}),
 * deudores({team}), ventas({team}) } → cada uno devuelve { module, text } o null.
 * Devuelve { parts: [{ module, text, topic }], read: [temas leídos], skipped: [temas sin permiso], failed: [temas que fallaron] }.
 */
export async function loadLiveParts(question, { readers = {}, access = {}, timeoutMs = LIVE_TIMEOUT_MS } = {}) {
  const topics = liveTopicsFor(question);
  const allowed = topics.filter((topic) => canReadLive(topic, access));
  const skipped = topics.filter((topic) => !allowed.includes(topic));
  const team = seesTeam(access);
  const KEY = { 'preguntas-ml': 'preguntas' };
  const results = await Promise.all(allowed.map(async (topic) => {
    const reader = readers[KEY[topic] || topic];
    if (typeof reader !== 'function') return { topic, parts: null };
    const out = await withTimeout(Promise.resolve().then(() => reader({ team })), timeoutMs);
    const list = (Array.isArray(out) ? out : out ? [out] : []).filter((part) => part && typeof part.text === 'string' && part.text.trim());
    return { topic, parts: list.length ? list : null };
  }));
  const parts = []; const read = []; const failed = [];
  for (const { topic, parts: list } of results) {
    if (!list) { failed.push(topic); continue; }
    read.push(topic);
    for (const part of list) parts.push({ module: part.module ?? null, text: part.text, topic });
  }
  return { parts, read, skipped, failed };
}
