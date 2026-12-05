// Gerencia → Explorar (07/12, Felipe: «mejor que Power BI»). El gerente arma su propia vista SIN código: una medida,
// una dimensión (y una segunda opcional), filtros, el período y con qué compararlo; el gráfico se elige solo (línea si es
// tiempo, barras si no, apiladas con segunda dimensión) y se puede cambiar. Lógica pura (sin red): la usan la pantalla
// (src/GerenciaExplorar.jsx), el servidor que manda la vista por mail los lunes (lib/explore-schedule.mjs) y el modo
// 'explorar' del asistente (Poli devuelve SOLO la especificación en JSON y acá se valida).
// Mismas reglas que el resto de Gerencia: dólares sin IVA, cada comprobante a SU dólar, sin impuesto interno, envíos,
// fletes ni intereses (eso lo resuelve la función de la base gerencia_explorar).

const pad = (n) => String(n).padStart(2, '0');
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// ── Qué se puede medir ───────────────────────────────────────────────────────────────────────────────────────────
// source: de dónde sale (ventas = facturación de Contabilium; deuda = saldos de hoy; cobros = Cobros confirmados).
export const MEASURES = [
  { id: 'usd', label: 'Ventas (USD sin IVA)', short: 'Ventas', source: 'ventas', format: 'usd' },
  { id: 'unidades', label: 'Unidades vendidas', short: 'Unidades', source: 'ventas', format: 'num', lines: true },
  { id: 'clientes', label: 'Clientes que compraron', short: 'Clientes', source: 'ventas', format: 'num', distinct: true },
  { id: 'ticket', label: 'Ticket medio (USD por comprobante)', short: 'Ticket medio', source: 'ventas', format: 'usd', ratio: true },
  { id: 'margen', label: 'Margen (USD, donde hay costo cargado)', short: 'Margen', source: 'ventas', format: 'usd', lines: true },
  { id: 'margenPct', label: 'Margen % (donde hay costo cargado)', short: 'Margen %', source: 'ventas', format: 'pct', lines: true, ratio: true },
  { id: 'deuda', label: 'Deuda de clientes hoy (USD)', short: 'Deuda', source: 'deuda', format: 'usd', snapshot: true },
  { id: 'cobros', label: 'Cobros confirmados (USD)', short: 'Cobros', source: 'cobros', format: 'usd' },
];
export const MEASURE = Object.fromEntries(MEASURES.map((m) => [m.id, m]));

// ── Por qué se abre ──────────────────────────────────────────────────────────────────────────────────────────────
export const DIMENSIONS = [
  { id: 'mes', label: 'Mes', time: true },
  { id: 'semana', label: 'Semana', time: true },
  { id: 'trimestre', label: 'Trimestre', time: true },
  { id: 'anio', label: 'Año', time: true },
  { id: 'vendedor', label: 'Vendedor' },
  { id: 'razon', label: 'Razón social' },
  { id: 'unidad', label: 'Unidad de negocio', lines: true },
  { id: 'familia', label: 'Familia', lines: true },
  { id: 'rubro', label: 'Rubro (Contabilium)', lines: true },
  { id: 'producto', label: 'Producto', lines: true },
  { id: 'cliente', label: 'Cliente' },
  { id: 'provincia', label: 'Provincia', newOnly: true },
  { id: 'canal', label: 'Canal (directa, Shopify, ML)', newOnly: true },
  { id: 'antiguedad', label: 'Antigüedad de la deuda', only: 'deuda' },
];
export const DIMENSION = Object.fromEntries(DIMENSIONS.map((d) => [d.id, d]));
export const TIME_DIMS = new Set(DIMENSIONS.filter((d) => d.time).map((d) => d.id));
// Qué dimensiones tiene cada fuente.
export const SOURCE_DIMS = {
  ventas: DIMENSIONS.filter((d) => d.only !== 'deuda').map((d) => d.id),
  deuda: ['razon', 'cliente', 'vendedor', 'mes', 'trimestre', 'anio', 'antiguedad'],
  cobros: ['mes', 'semana', 'trimestre', 'anio', 'razon', 'cliente'],
};
export const dimsFor = (measure) => SOURCE_DIMS[MEASURE[measure]?.source || 'ventas'];

export const PERIODS = [
  ['mes', 'Este mes'], ['mes-anterior', 'Mes anterior'], ['3m', 'Últimos 3 meses'], ['6m', 'Últimos 6 meses'],
  ['12m', 'Últimos 12 meses'], ['anio', 'Este año'], ['anio-anterior', 'Año anterior'], ['custom', 'Elegir fechas'],
];
export const COMPARES = [['none', 'Sin comparar'], ['anterior', 'Período anterior'], ['anio', 'Mismo período del año pasado']];
export const CHARTS = [['auto', 'Automático'], ['bar', 'Barras'], ['line', 'Línea'], ['table', 'Tabla']];
export const FILTER_KEYS = ['razon', 'vendedor', 'familia', 'unidad', 'canal'];

export const RAZON_LABEL = { POLIOCHO: 'Poliocho', POLIPLAST: 'Poliplast', FOAMFACTORY: 'Foam Factory', COMARG: 'COMARG' };
export const CANAL_LABEL = { directo: 'Directa', shopify: 'Shopify', ml: 'Mercado Libre' };
// Mismos tramos que Gerencia → Saldos (src/client-balances.mjs BALANCE_BUCKETS).
export const ANTIGUEDAD_LABEL = { b30: '0 a 30 días', b60: '31 a 60 días', mas: 'Más de 60 días' };
export const SIN_DATO = 'Sin dato';
export const OTROS = '__otros';

export const DEFAULT_SPEC = Object.freeze({ measure: 'usd', dim: 'mes', dim2: '', period: '6m', from: '', to: '', compare: 'none', chart: 'auto', filters: {} });
// Quien no es vendedor (lo que factura se reparte entre los vendedores del cliente). El servidor usa esta lista; la
// pantalla manda la de la configuración de Gerencia.
export const DEFAULT_NO_VENDEDORES = ['18003', '27102'];

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const cleanList = (value) => (Array.isArray(value) ? [...new Set(value.map((v) => String(v ?? '').trim()).filter(Boolean))].slice(0, 30) : []);

/** Deja una especificación válida (lo que no se entiende vuelve al valor por defecto) y avisa qué se corrigió. */
export function normalizeSpec(raw = {}) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const notes = [];
  const spec = { ...DEFAULT_SPEC, filters: {} };
  if (MEASURE[input.measure]) spec.measure = input.measure; else if (input.measure) notes.push(`No conozco la medida «${input.measure}»: uso Ventas.`);
  const allowed = new Set(dimsFor(spec.measure));
  const firstDim = allowed.has('mes') ? 'mes' : [...allowed][0];
  if (allowed.has(input.dim)) spec.dim = input.dim;
  else { spec.dim = firstDim; if (input.dim) notes.push(`«${DIMENSION[input.dim]?.label || input.dim}» no se puede usar con ${MEASURE[spec.measure].short}: abro por ${DIMENSION[firstDim].label}.`); }
  if (input.dim2 && allowed.has(input.dim2) && input.dim2 !== spec.dim) spec.dim2 = input.dim2;
  else if (input.dim2 && input.dim2 !== spec.dim) notes.push(`La segunda dimensión «${DIMENSION[input.dim2]?.label || input.dim2}» no aplica: la saco.`);
  if (PERIODS.some(([id]) => id === input.period)) spec.period = input.period;
  if (spec.period === 'custom') {
    spec.from = ISO.test(input.from || '') ? input.from : '';
    spec.to = ISO.test(input.to || '') ? input.to : '';
    if (!spec.from || !spec.to || spec.from > spec.to) { notes.push('Fechas incompletas: uso los últimos 6 meses.'); spec.period = '6m'; spec.from = ''; spec.to = ''; }
  }
  if (COMPARES.some(([id]) => id === input.compare)) spec.compare = input.compare;
  if (MEASURE[spec.measure].snapshot) spec.compare = 'none';
  if (CHARTS.some(([id]) => id === input.chart)) spec.chart = input.chart;
  for (const key of FILTER_KEYS) {
    const list = cleanList(input.filters?.[key]);
    if (list.length) spec.filters[key] = key === 'razon' ? [...new Set(list.map((v) => v.toUpperCase().replace(/\s+/g, '')))] : list;
  }
  if (typeof input.name === 'string' && input.name.trim()) spec.name = input.name.trim().slice(0, 80);
  return { spec, notes };
}

// ── Períodos ─────────────────────────────────────────────────────────────────────────────────────────────────────
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthShift = (day, n) => {
  const [y, m] = day.slice(0, 7).split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
};
const fmtDay = (day) => `${Number(day.slice(8, 10))}/${Number(day.slice(5, 7))}/${day.slice(0, 4)}`;

/** Fechas del período elegido ({ from, to, label }). today = 'AAAA-MM-DD' (día argentino). */
export function resolvePeriod(spec, today) {
  const p = spec?.period || '6m';
  let from; let to = today; let label;
  if (p === 'mes') { from = `${today.slice(0, 7)}-01`; label = 'Este mes'; }
  else if (p === 'mes-anterior') { const m = monthShift(today, -1); from = `${m}-01`; to = `${m}-${pad(lastDayOf(...m.split('-').map(Number)))}`; label = 'Mes anterior'; }
  else if (p === '3m' || p === '6m' || p === '12m') { const n = Number(p.replace('m', '')); from = `${monthShift(today, -(n - 1))}-01`; label = `Últimos ${n} meses`; }
  else if (p === 'anio') { from = `${today.slice(0, 4)}-01-01`; label = `Año ${today.slice(0, 4)}`; }
  else if (p === 'anio-anterior') { const y = Number(today.slice(0, 4)) - 1; from = `${y}-01-01`; to = `${y}-12-31`; label = `Año ${y}`; }
  else { from = spec.from; to = spec.to; label = `${fmtDay(from)} al ${fmtDay(to)}`; }
  return { from, to, label };
}

/** Período para comparar: el anterior del mismo largo o el mismo del año pasado. null si no se compara. */
export function comparePeriod(period, mode) {
  if (!period || !mode || mode === 'none') return null;
  if (mode === 'anio') {
    const back = (day) => { const y = Number(day.slice(0, 4)) - 1; const m = Number(day.slice(5, 7)); const d = Math.min(Number(day.slice(8, 10)), lastDayOf(y, m)); return `${y}-${pad(m)}-${pad(d)}`; };
    return { from: back(period.from), to: back(period.to), label: 'Mismo período del año pasado' };
  }
  const length = daysBetween(period.from, period.to);
  const to = addDays(period.from, -1);
  return { from: addDays(to, -length), to, label: 'Período anterior' };
}

// ── Claves de tiempo ─────────────────────────────────────────────────────────────────────────────────────────────
const mondayOf = (day) => { const wd = new Date(`${day}T12:00:00Z`).getUTCDay(); return addDays(day, -((wd + 6) % 7)); };
export function timeKey(dim, day) {
  if (!ISO.test(String(day || '').slice(0, 10))) return '';
  const d = String(day).slice(0, 10);
  if (dim === 'mes') return d.slice(0, 7);
  if (dim === 'semana') return mondayOf(d);
  if (dim === 'trimestre') return `${d.slice(0, 4)}-T${Math.ceil(Number(d.slice(5, 7)) / 3)}`;
  if (dim === 'anio') return d.slice(0, 4);
  return '';
}
/** Todos los cortes de tiempo del período, en orden (los vacíos también se muestran, en cero). */
export function timeBuckets(dim, period) {
  if (!period?.from || !period?.to || !TIME_DIMS.has(dim)) return [];
  const out = [];
  let day = dim === 'semana' ? mondayOf(period.from) : period.from;
  let guard = 0;
  while (day <= period.to && guard < 600) {
    const key = timeKey(dim, day);
    if (key && out[out.length - 1] !== key) out.push(key);
    day = dim === 'semana' ? addDays(day, 7) : dim === 'anio' ? `${Number(day.slice(0, 4)) + 1}-01-01` : `${monthShift(day, dim === 'trimestre' ? 3 : 1)}-01`;
    if (dim === 'trimestre') { const m = Number(day.slice(5, 7)); day = `${day.slice(0, 5)}${pad(m - ((m - 1) % 3))}-01`; }
    guard += 1;
  }
  return out;
}
export function timeLabel(dim, key) {
  if (dim === 'mes') return `${MESES[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`;
  if (dim === 'semana') return `sem ${Number(key.slice(8, 10))}/${Number(key.slice(5, 7))}`;
  if (dim === 'trimestre') return `${key.slice(6)}.º trim ${key.slice(2, 4)}`;
  return key;
}

/** Rótulo de un valor de dimensión. ctx.names: IDVendedor → nombre; ctx.labels: clave → rótulo que trajo la base. */
export function dimLabel(dim, key, ctx = {}) {
  if (key === OTROS) return 'Otros';
  if (TIME_DIMS.has(dim)) return key ? timeLabel(dim, key) : SIN_DATO;
  if (!key) return dim === 'unidad' || dim === 'familia' || dim === 'rubro' ? 'Sin clasificar' : SIN_DATO;
  if (dim === 'razon') return RAZON_LABEL[key] || key;
  if (dim === 'canal') return CANAL_LABEL[key] || key;
  if (dim === 'antiguedad') return ANTIGUEDAD_LABEL[key] || key;
  if (dim === 'vendedor') return key === 'sin-vendedor' ? 'Sin vendedor' : key === 'ml' ? 'Mercado Libre' : ctx.names?.[key] || `Vendedor ${key}`;
  return ctx.labels?.[key] || key;
}

// ── Valor de una medida en una fila agregada ─────────────────────────────────────────────────────────────────────
// Fila: { usd, unidades, clientes, comprobantes, costo, usd_costeado }.
export function measureValue(row = {}, measure = 'usd') {
  const n = (v) => Number(v) || 0;
  if (measure === 'unidades') return round2(n(row.unidades));
  if (measure === 'clientes') return n(row.clientes);
  if (measure === 'ticket') return n(row.comprobantes) ? round2(n(row.usd) / n(row.comprobantes)) : 0;
  if (measure === 'margen') return round2(n(row.usd_costeado) - n(row.costo));
  if (measure === 'margenPct') return n(row.usd_costeado) > 0 ? Math.round(((n(row.usd_costeado) - n(row.costo)) / n(row.usd_costeado)) * 1000) / 10 : 0;
  return round2(n(row.usd));
}
/** Cuánto de lo vendido tiene costo cargado (para avisar que el margen es parcial). */
export const costCoverage = (row = {}) => (Number(row.usd) > 0 ? Math.round((Number(row.usd_costeado) || 0) / Number(row.usd) * 100) : 0);

// ── Agregar hechos sueltos (deuda, cobros y el respaldo sin la función nueva) ────────────────────────────────────
// fact: { fecha, razon, vendedor, cliente_key, cliente, unidad, familia, antiguedad, usd, unidades, comp, comprobantes }.
export function factKey(dim, fact) {
  if (!dim) return '';
  if (TIME_DIMS.has(dim)) return timeKey(dim, fact.fecha);
  if (dim === 'cliente') return String(fact.cliente_key || '');
  return String(fact[dim] ?? '');
}
/** Misma forma que devuelve gerencia_explorar: filas nivel 2 (k1,k2), 1 (subtotal de k1) y 0 (total). */
export function aggregateFacts(facts = [], spec = DEFAULT_SPEC) {
  const groups = new Map();
  const touch = (nivel, k1, k2, fact) => {
    const id = `${nivel}|${k1}|${k2}`;
    let g = groups.get(id);
    if (!g) { g = { nivel, k1, k2, l1: '', l2: '', usd: 0, unidades: 0, costo: 0, usd_costeado: 0, clientesSet: new Set(), compsSet: new Set(), compsSum: 0 }; groups.set(id, g); }
    g.usd += Number(fact.usd) || 0;
    g.unidades += Number(fact.unidades) || 0;
    if (fact.costo != null) { g.costo += Number(fact.costo) || 0; g.usd_costeado += Number(fact.usd) || 0; }
    if (fact.cliente_key && fact.cliente_key !== 'ml') g.clientesSet.add(fact.cliente_key);
    if (fact.comp) g.compsSet.add(fact.comp); else g.compsSum += Number(fact.comprobantes) || 0;
    if (spec.dim === 'cliente' && fact.cliente) g.l1 = fact.cliente;
    if (spec.dim2 === 'cliente' && fact.cliente) g.l2 = fact.cliente;
  };
  for (const fact of facts) {
    if (!passesFilters(fact, spec.filters)) continue;
    const k1 = factKey(spec.dim, fact); const k2 = factKey(spec.dim2, fact);
    touch(2, k1, k2, fact); touch(1, k1, '', fact); touch(0, '', '', fact);
  }
  return [...groups.values()].map(({ clientesSet, compsSet, compsSum, ...g }) => ({ ...g, usd: round2(g.usd), unidades: round2(g.unidades), costo: round2(g.costo), usd_costeado: round2(g.usd_costeado), clientes: clientesSet.size, comprobantes: compsSet.size + compsSum }));
}
export function passesFilters(fact = {}, filters = {}) {
  for (const key of FILTER_KEYS) {
    const list = filters?.[key];
    if (list?.length && !list.includes(String(fact[key] ?? ''))) return false;
  }
  return true;
}

/** Deuda de hoy (clientBalances(...).clients) → hechos en dólares por comprobante pendiente (cada uno a su dólar). */
export function deudaFacts(clients = []) {
  const out = [];
  for (const client of clients || []) {
    for (const item of client.items || []) {
      if (item.sign !== 1 || !(item.pendiente > 0) || item.ml) continue;
      const usd = item.currency === 'USD' ? item.pendiente : Number(item.tc) > 1 ? item.pendiente / Number(item.tc) : null;
      if (usd === null) continue;
      const days = Number(item.days) || 0;
      out.push({ fecha: item.fecha, razon: client.company, vendedor: item.vendedor || 'sin-vendedor', cliente_key: client.key || `${client.company}:${client.clienteId}`, cliente: client.cliente, antiguedad: days <= 30 ? 'b30' : days <= 60 ? 'b60' : 'mas', usd, comp: `${client.company}:${item.id}` });
    }
  }
  return out;
}
/** Pagos confirmados de Cobros → hechos en dólares (pesos al tipo de cambio aplicado; sin él, al dólar del día que se pase). */
export function cobrosFacts(pagos = [], { dolar = 0 } = {}) {
  const out = [];
  for (const pago of pagos || []) {
    const importe = Number(pago.importe) || 0;
    if (!importe) continue;
    const usd = String(pago.moneda || '').toUpperCase() === 'USD' ? importe : Number(pago.tc_aplicado) > 1 ? importe / Number(pago.tc_aplicado) : dolar > 1 ? importe / dolar : null;
    if (usd === null) continue;
    const name = pago.cliente?.razon_social || pago.cliente_texto || '';
    out.push({ fecha: String(pago.fecha_operacion || '').slice(0, 10), razon: pago.unidad?.codigo || '', cliente_key: pago.cliente_id ? `recibos:${pago.cliente_id}` : `texto:${name.toLowerCase()}`, cliente: name, usd, comp: `pago:${pago.id}` });
  }
  return out;
}

// ── La vista: categorías, series y totales listos para dibujar ───────────────────────────────────────────────────
export const MAX_SERIES = 6;
export const MAX_BARS = 15;

/** Gráfico que conviene: línea si el eje es tiempo, barras si no, tabla si hay demasiado para leer. */
export function autoChart(spec, categories = 0) {
  if (spec.chart && spec.chart !== 'auto') return spec.chart;
  if (TIME_DIMS.has(spec.dim)) return categories > 1 ? 'line' : 'bar';
  return categories > 40 ? 'table' : 'bar';
}

/**
 * rows: filas de gerencia_explorar o aggregateFacts. compareRows: las del período de comparación (opcional).
 * Devuelve { categories: [{ key, label, value, compare, parts: { serieKey: value } }], series: [{ key, label }], total,
 * compareTotal, coverage, chart, folded } con los valores de la medida elegida. Las categorías que no son tiempo van de
 * mayor a menor y, para el gráfico, lo que pasa de 15 se junta en «Otros» (la tabla y el CSV traen todo).
 */
export function buildView(rows = [], spec = DEFAULT_SPEC, { compareRows = null, period = null, comparePeriod: cmpPeriod = null, names = {}, fold = true } = {}) {
  const measure = spec.measure;
  const labels = {};
  for (const row of rows) { if (row.k1 && row.l1) labels[row.k1] = row.l1; if (row.k2 && row.l2) labels[row.k2] = row.l2; }
  const ctx = { names, labels };
  const level1 = rows.filter((row) => Number(row.nivel) === 1);
  const totalRow = rows.find((row) => Number(row.nivel) === 0) || {};
  const isTime = TIME_DIMS.has(spec.dim);
  let keys = level1.map((row) => row.k1);
  if (isTime) {
    const all = timeBuckets(spec.dim, period);
    keys = all.length ? all : [...new Set(keys)].sort();
  } else {
    keys = [...new Set(keys)].sort((a, b) => measureValue(level1.find((r) => r.k1 === b), measure) - measureValue(level1.find((r) => r.k1 === a), measure));
  }
  // Comparación: por posición si es tiempo (el mes 1 contra el mes 1), por clave si no.
  const cmp1 = (compareRows || []).filter((row) => Number(row.nivel) === 1);
  const cmpKeys = isTime ? (timeBuckets(spec.dim, cmpPeriod).length ? timeBuckets(spec.dim, cmpPeriod) : cmp1.map((r) => r.k1).sort()) : null;
  const compareOf = (key, index) => {
    if (!compareRows) return null;
    const k = isTime ? cmpKeys[index] : key;
    const row = cmp1.find((r) => r.k1 === k);
    return row ? measureValue(row, measure) : 0;
  };
  // Series de la segunda dimensión: las 6 más grandes + Otros.
  let series = [];
  const level2 = spec.dim2 ? rows.filter((row) => Number(row.nivel) === 2) : [];
  if (spec.dim2) {
    const sums = new Map();
    for (const row of level2) sums.set(row.k2, (sums.get(row.k2) || 0) + Math.abs(measureValue(row, measure)));
    const ordered = [...sums.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
    const shown = ordered.length > MAX_SERIES ? ordered.slice(0, MAX_SERIES - 1) : ordered;
    series = shown.map((key) => ({ key, label: dimLabel(spec.dim2, key, ctx) }));
    if (ordered.length > shown.length) series.push({ key: OTROS, label: 'Otros' });
  }
  const seriesKeys = new Set(series.map((s) => s.key));
  // Partes por serie: las medidas que no se suman (clientes, ticket, %) se muestran por serie pero «Otros» no se suma.
  const additive = !MEASURE[measure]?.distinct && !MEASURE[measure]?.ratio;
  const categories = keys.map((key, index) => {
    const row = level1.find((r) => r.k1 === key) || {};
    const parts = {};
    if (spec.dim2) {
      for (const sub of level2.filter((r) => r.k1 === key)) {
        const target = seriesKeys.has(sub.k2) ? sub.k2 : OTROS;
        if (target === OTROS && !additive) continue;
        parts[target] = round2((parts[target] || 0) + measureValue(sub, measure));
      }
    }
    return { key, label: dimLabel(spec.dim, key, ctx), value: measureValue(row, measure), compare: compareOf(key, index), parts, coverage: costCoverage(row) };
  });
  let shown = categories; let folded = 0;
  if (fold && !isTime && categories.length > MAX_BARS && additive) {
    const rest = categories.slice(MAX_BARS - 1);
    folded = rest.length;
    const parts = {};
    for (const c of rest) for (const [k, v] of Object.entries(c.parts)) parts[k] = round2((parts[k] || 0) + v);
    shown = [...categories.slice(0, MAX_BARS - 1), { key: OTROS, label: `Otros (${rest.length})`, value: round2(rest.reduce((s, c) => s + c.value, 0)), compare: compareRows ? round2(rest.reduce((s, c) => s + (c.compare || 0), 0)) : null, parts, coverage: 0 }];
  } else if (fold && !isTime && categories.length > MAX_BARS) { folded = categories.length - MAX_BARS; shown = categories.slice(0, MAX_BARS); }
  const compareTotalRow = (compareRows || []).find((row) => Number(row.nivel) === 0);
  return {
    categories: shown, all: categories, series, folded,
    total: measureValue(totalRow, measure),
    compareTotal: compareRows ? measureValue(compareTotalRow || {}, measure) : null,
    coverage: costCoverage(totalRow),
    chart: autoChart(spec, shown.length),
    empty: !rows.length || categories.every((c) => !c.value),
  };
}

/** Variación porcentual (null si no hay base). */
export const pctDelta = (current, previous) => (previous ? Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10 : null);

// ── Formato ──────────────────────────────────────────────────────────────────────────────────────────────────────
export function formatValue(value, format = 'usd') {
  const n = Number(value) || 0;
  if (format === 'pct') return `${n.toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`;
  if (format === 'num') return n.toLocaleString('es-AR', { maximumFractionDigits: 2 });
  return `US$ ${n.toLocaleString('es-AR', { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 })}`;
}
/** Para los ejes: 12.500 → «12,5 mil». */
export function shortValue(value, format = 'usd') {
  const n = Number(value) || 0;
  if (format === 'pct') return `${Math.round(n)} %`;
  const abs = Math.abs(n);
  const text = abs >= 1e6 ? `${(n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 })} M` : abs >= 1e3 ? `${(n / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 1 })} mil` : n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
  return format === 'usd' ? `US$ ${text}` : text;
}
/** Escala «linda» para el eje: el tope redondeado y 4 marcas. */
export function niceScale(max) {
  const top = Math.max(0, Number(max) || 0);
  if (!top) return { max: 1, ticks: [0] };
  const raw = top / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const ticks = []; for (let v = 0; v <= top + step * 0.001; v += step) ticks.push(Math.round(v * 100) / 100);
  if (ticks[ticks.length - 1] < top) ticks.push(Math.round((ticks[ticks.length - 1] + step) * 100) / 100);
  return { max: ticks[ticks.length - 1], ticks };
}

/** Título que describe la vista: «Ventas por mes y vendedor · Últimos 6 meses». */
export function describeSpec(spec, period = null) {
  const m = MEASURE[spec.measure]?.short || 'Ventas';
  const d = DIMENSION[spec.dim]?.label?.toLowerCase() || '';
  const d2 = spec.dim2 ? ` y ${DIMENSION[spec.dim2]?.label?.toLowerCase()}` : '';
  const when = MEASURE[spec.measure]?.snapshot ? 'hoy' : period?.label || '';
  return `${m} por ${d}${d2}${when ? ` · ${when}` : ''}`;
}

// ── CSV ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const csvCell = (value) => { const text = String(value ?? ''); return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
const csvNum = (value) => String(round2(value)).replace('.', ',');
/** CSV para Excel (separado por «;», decimales con coma): una fila por categoría, columnas por serie y comparación. */
export function viewCsv(view, spec) {
  const head = [DIMENSION[spec.dim]?.label || 'Categoría', MEASURE[spec.measure]?.label || 'Valor'];
  if (view.compareTotal !== null && view.compareTotal !== undefined) head.push('Comparación', 'Variación %');
  for (const s of view.series) head.push(s.label);
  const lines = [head.map(csvCell).join(';')];
  for (const c of view.all || view.categories) {
    const row = [c.label, csvNum(c.value)];
    if (view.compareTotal !== null && view.compareTotal !== undefined) { const d = pctDelta(c.value, c.compare); row.push(csvNum(c.compare || 0), d === null ? '' : csvNum(d)); }
    for (const s of view.series) row.push(csvNum(c.parts[s.key] || 0));
    lines.push(row.map(csvCell).join(';'));
  }
  lines.push([csvCell('Total'), csvNum(view.total)].join(';'));
  return `﻿${lines.join('\r\n')}`;
}

// ── Compartir por link (#explorar=…) ─────────────────────────────────────────────────────────────────────────────
const b64 = (text) => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(text))) : Buffer.from(text, 'utf8').toString('base64'));
const unb64 = (text) => (typeof atob === 'function' ? decodeURIComponent(escape(atob(text))) : Buffer.from(text, 'base64').toString('utf8'));
export const HASH_KEY = 'explorar';
export function encodeSpec(spec) {
  const { spec: clean } = normalizeSpec(spec);
  return b64(JSON.stringify(clean)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodeSpec(text) {
  try {
    const raw = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
    return normalizeSpec(JSON.parse(unb64(raw + '='.repeat((4 - (raw.length % 4)) % 4)))).spec;
  } catch { return null; }
}
/** Lee la vista compartida de la dirección («#explorar=…»). */
export function specFromHash(hash = '') {
  const match = String(hash).match(new RegExp(`${HASH_KEY}=([A-Za-z0-9_-]+)`));
  return match ? decodeSpec(match[1]) : null;
}

// ── Vistas guardadas (lista por persona, en el navegador) ────────────────────────────────────────────────────────
export const SAVED_KEY = 'poliplast-explorar-vistas';
export function addSavedView(list = [], name, spec, now = Date.now()) {
  const title = String(name || '').trim().slice(0, 80) || describeSpec(spec);
  const id = `v${now.toString(36)}`;
  return [{ id, name: title, spec: normalizeSpec(spec).spec, at: new Date(now).toISOString() }, ...(list || []).filter((v) => v.name !== title)].slice(0, 30);
}
export const removeSavedView = (list = [], id) => (list || []).filter((v) => v.id !== id);

// ── «Preguntá en palabras» ───────────────────────────────────────────────────────────────────────────────────────
/** Instrucciones para Poli (modo 'explorar' de la action assistant): SOLO devuelve la especificación en JSON. */
export function explorePrompt(today) {
  return [
    'Sos el traductor de preguntas de un tablero de gerencia de Grupo Poliplast. NO contestás la pregunta: devolvés SOLO un objeto JSON (sin texto antes ni después, sin ```).',
    `HOY es ${today}.`,
    'Forma: {"measure": "...", "dim": "...", "dim2": "", "period": "...", "from": "", "to": "", "compare": "none", "chart": "auto", "filters": {"razon": [], "vendedor": [], "familia": [], "unidad": [], "canal": []}}',
    `measure (una): ${MEASURES.map((m) => `${m.id} = ${m.label}`).join('; ')}.`,
    `dim y dim2 (dim2 opcional, vacío si no hace falta): ${DIMENSIONS.map((d) => `${d.id} = ${d.label}`).join('; ')}. «antiguedad» solo con deuda. La deuda solo se abre por razon, cliente, vendedor, mes, trimestre, anio o antiguedad; los cobros por mes, semana, trimestre, anio, razon o cliente.`,
    `period: ${PERIODS.map(([id, label]) => `${id} = ${label}`).join('; ')}. Con «custom» completá from y to (AAAA-MM-DD).`,
    'compare: none, anterior (período anterior del mismo largo) o anio (mismo período del año pasado). Si dicen «contra el año pasado» o «interanual» usá anio; «contra el mes pasado» usá anterior.',
    'chart: auto, bar, line o table. Dejá auto salvo que lo pidan.',
    'filters.razon: POLIOCHO, POLIPLAST, FOAMFACTORY, COMARG. filters.canal: directo, shopify, ml. familia y unidad: el texto tal cual lo dicen (ej. "Resinplast"). vendedor: solo si dan el número de vendedor; si dan un nombre, dejalo vacío y abrí por vendedor.',
    'Ejemplos: «cuánto vendió cada vendedor este año» → {"measure":"usd","dim":"vendedor","period":"anio"}. «ventas por mes de Resinplast contra el año pasado» → {"measure":"usd","dim":"mes","period":"12m","compare":"anio","filters":{"unidad":["Resinplast"]}}. «quién nos debe más» → {"measure":"deuda","dim":"cliente"}.',
  ].join('\n');
}
/** Saca el JSON de lo que devolvió la IA y lo valida. null si no hay un objeto entendible. */
export function parseAiSpec(text) {
  const raw = String(text || '');
  const start = raw.indexOf('{'); const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return normalizeSpec(JSON.parse(raw.slice(start, end + 1))); } catch { return null; }
}

const norm = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Respaldo sin IA (gratis): entiende las preguntas más comunes por palabras clave. Siempre devuelve una especificación. */
export function guessSpec(question = '') {
  const q = norm(question);
  const spec = { measure: 'usd', dim: '', dim2: '', period: '', compare: 'none', filters: {} };
  if (/\b(deb|deuda|saldo|moros)/.test(q)) spec.measure = 'deuda';
  else if (/\bcobr/.test(q)) spec.measure = 'cobros';
  else if (/\bmargen\b|\bganancia/.test(q)) spec.measure = /%|porcentaje/.test(q) ? 'margenPct' : 'margen';
  else if (/\bunidades|\bcantidad|\bkilos|\bkg\b/.test(q)) spec.measure = 'unidades';
  else if (/ticket|promedio por (factura|compra)/.test(q)) spec.measure = 'ticket';
  else if (/cuantos clientes|clientes (que )?compr|clientes activos/.test(q)) spec.measure = 'clientes';
  const dims = [
    ['antiguedad', /antiguedad|dias de atraso/], ['vendedor', /vendedor|comercial/], ['razon', /razon social|empresa/],
    ['familia', /familia/], ['unidad', /unidad/], ['rubro', /rubro/], ['producto', /producto|articulo|sku/],
    ['cliente', /cliente|quien (nos )?(debe|compr)/], ['provincia', /provincia|zona/], ['canal', /canal/],
    ['semana', /semana/], ['trimestre', /trimestre/], ['anio', /por ano|anual/], ['mes', /por mes|mensual|mes a mes|evolucion/],
  ];
  const found = dims.map(([id, re]) => [id, q.search(re)]).filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1]).map(([id]) => id);
  if (/quien (nos )?debe|quien compr/.test(q) && !found.includes('cliente')) found.unshift('cliente');
  spec.dim = found[0] || (spec.measure === 'deuda' ? 'cliente' : 'mes');
  spec.dim2 = found[1] || '';
  if (/este mes/.test(q)) spec.period = 'mes';
  else if (/mes pasado|mes anterior/.test(q)) spec.period = 'mes-anterior';
  else if (/ano pasado|ano anterior/.test(q) && !/contra/.test(q)) spec.period = 'anio-anterior';
  else if (/este ano|en el ano/.test(q)) spec.period = 'anio';
  else if (/3 meses|tres meses|trimestre/.test(q)) spec.period = '3m';
  else if (/12 meses|doce meses|ultimo ano/.test(q)) spec.period = '12m';
  else spec.period = TIME_DIMS.has(spec.dim) ? '12m' : '3m';
  if (/contra el ano pasado|interanual|mismo (mes|periodo) del ano/.test(q)) spec.compare = 'anio';
  else if (/contra el (mes|periodo) (pasado|anterior)|compar/.test(q)) spec.compare = 'anterior';
  const razon = Object.keys(RAZON_LABEL).filter((id) => q.includes(norm(RAZON_LABEL[id])) || q.includes(id.toLowerCase()));
  if (razon.length) spec.filters.razon = razon;
  const canal = [['ml', /mercado libre|\bml\b/], ['shopify', /shopify|tienda online/], ['directo', /venta directa|directa/]].filter(([, re]) => re.test(q)).map(([id]) => id);
  if (canal.length && spec.dim !== 'canal') spec.filters.canal = canal;
  for (const unidad of ['Resinplast', 'Penosil', 'PURMAC', 'Imperpur']) if (q.includes(norm(unidad))) spec.filters.unidad = [...(spec.filters.unidad || []), unidad];
  return normalizeSpec(spec);
}

// ── «Mandame esto cada lunes» ────────────────────────────────────────────────────────────────────────────────────
export const SCHEDULE_KEY = 'explorar-envios';
export const SCHEDULE_FROM_HOUR = 8;
export const weekOf = (day) => mondayOf(day);
/**
 * ¿Toca mandarla hoy? Se manda el lunes de cada semana o, si el lunes no es día hábil (lib/working-day.mjs), el primer día
 * hábil que sigue en esa misma semana. Una vez por semana (lastWeek = lunes de la última semana enviada).
 * esHabil(fecha) → boolean.
 */
export function scheduleDue(item, today, esHabil = () => true) {
  if (!item || item.paused) return false;
  const monday = mondayOf(today);
  if (item.lastWeek === monday) return false;
  // Si el lunes no fue hábil (o la tarea no corrió), sale el primer día hábil siguiente de esa semana.
  return Boolean(esHabil(today));
}
/** Mail en texto (para el envío de los lunes): título, total, comparación y las primeras 20 filas. */
export function viewMail(view, spec, { period = null, link = '' } = {}) {
  const fmt = MEASURE[spec.measure]?.format || 'usd';
  const title = spec.name || describeSpec(spec, period);
  const lines = [title, ''];
  lines.push(`Total: ${formatValue(view.total, fmt)}${view.compareTotal !== null && view.compareTotal !== undefined ? ` (antes ${formatValue(view.compareTotal, fmt)}, ${pctDelta(view.total, view.compareTotal) ?? '—'} %)` : ''}`);
  lines.push('');
  for (const c of (view.all || view.categories).slice(0, 20)) {
    const d = c.compare !== null && c.compare !== undefined ? pctDelta(c.value, c.compare) : null;
    lines.push(`- ${c.label}: ${formatValue(c.value, fmt)}${d !== null ? ` (${d > 0 ? '+' : ''}${d} %)` : ''}`);
  }
  if ((view.all || []).length > 20) lines.push(`… y ${(view.all || []).length - 20} más (abrí la vista para ver todo).`);
  if (MEASURE[spec.measure]?.lines && view.coverage < 100) lines.push('', `Margen calculado sobre el ${view.coverage} % de lo vendido (lo que tiene costo cargado).`);
  lines.push('', 'Dólares sin IVA, cada comprobante a su dólar; sin impuesto interno, envíos, fletes ni intereses.');
  if (link) lines.push('', `Abrir en la app: ${link}`);
  lines.push('', 'Lo mandás vos desde Gerencia → Explorar → «Mandame esto cada lunes». Para dejar de recibirlo, sacalo de ahí.');
  return { subject: `Gerencia · ${title}`, body: lines.join('\n') };
}
