// Tesorería → «Proyección de caja a 13 semanas» (07/12, Felipe: «como Kyriba pero simple»). Lógica pura (sin React ni
// base): la usan la pantalla (src/CajaProyeccion.jsx) y el servidor (lib/caja-proyeccion.mjs), que lee todo y guarda la
// foto semanal. Pesos y dólares NUNCA se suman: cada moneda tiene su propia proyección.
//
// Saldo inicial = «Disponible hoy» de Tesorería (cajas propias y bancos). Por semana (lunes a domingo, 13 semanas):
//  ENTRA: cheques en cartera por su fecha de pago (los vencidos, la semana 1); lo que nos deben los clientes según cuánto
//         tarda cada uno en pagar (historia de Contabilium; sin historia, 30 días; lo atrasado, la semana 2; más de 90 días
//         = «dudoso», aparte y apagado); opcional: ventas esperadas al ritmo de las últimas 8 semanas, cobradas con la
//         demora habitual.
//  SALE:  cheques propios y pagos diferidos (movimientos de caja fechados más adelante); órdenes de compra sin pagar por su
//         fecha de llegada; compromisos cargados a mano (crm_system_status 'tesoreria-compromisos', los mensuales se
//         repiten); opcional: gastos al ritmo de las últimas 12 semanas (tabla gastos).
// Nada se escribe en bancos ni en Contabilium.
import { kindOf, currencyOf } from './billing-view.mjs';
import { quienDelCheque } from './cheque-format.mjs';
import { isDraftComprobante } from './contabilium-draft.mjs';
import { cleanCompromisos, proximaFecha, tipoLabel } from './tesoreria-inversiones.mjs';
import { CATEGORIAS_BASE, slugCategoria } from './gastos.mjs';

export const PROYECCION_KEY = 'caja-proyeccion-historial';
export const SEMANAS = 13;
export const DIAS_SIN_HISTORIA = 30;
export const DUDOSO_DIAS = 90;
export const HISTORIAL_MAX = 26;
/** Desde este día el saldo de cada comprobante se relee cada pocas horas (lib/contabilium-saldos.mjs): cuando pasa a 0,
 *  `synced_at` dice casi el día del cobro. El 02-03/12 se pusieron al día cientos de saldos viejos de una vez (no sirven). */
export const CONFIABLE_DESDE = '2026-12-04';
/** Escenario base (el que se guarda en la foto semanal): sin ventas futuras, con gastos, sin lo dudoso. */
export const OPCIONES_BASE = Object.freeze({ ventas: false, gastos: true, dudoso: false, grupo: '' });
export const MONEDAS = ['ARS', 'USD'];

export const ORIGENES = {
  saldo: 'Saldo inicial',
  cheques: 'Cheques en cartera',
  clientes: 'Cobros de clientes',
  dudoso: 'Deuda dudosa (más de 90 días)',
  ventas: 'Ventas esperadas',
  diferidos: 'Cheques propios y pagos diferidos',
  ordenes: 'Órdenes de compra',
  manual: 'Compromisos cargados a mano',
  sueldos: 'Sueldos y cargas (estimado de RRHH)',
  gastos: 'Gastos habituales',
};

/** Grupos de caja para ver la proyección por caja (los mismos de Tesorería) + lo que no tiene caja asignada. */
export const SIN_CAJA = 'sin-caja';
export const GRUPOS_PROYECCION = [
  { id: '', label: 'Todas las cajas' },
  { id: 'empresas', label: 'Cajas de las empresas' },
  { id: 'mostrador', label: 'Mostrador Mar del Plata' },
  { id: 'bancos', label: 'Bancos' },
  { id: SIN_CAJA, label: 'Sin caja asignada' },
];

const DAY = 86400000;
const MIN = 0.5;
const ML_ORIGIN = /mercado\s*(libre|pago)/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cur = (moneda) => (String(moneda || '').toUpperCase() === 'USD' ? 'USD' : 'ARS');
const dayOf = (iso) => String(iso || '').slice(0, 10);
export const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const diasEntre = (desde, hasta) => Math.round((Date.parse(`${dayOf(hasta)}T12:00:00Z`) - Date.parse(`${dayOf(desde)}T12:00:00Z`)) / DAY);
const zero = () => ({ ARS: 0, USD: 0 });

/** Lunes de la semana de una fecha (las semanas van de lunes a domingo). */
export function lunes(iso) {
  const date = new Date(Date.parse(`${iso}T12:00:00Z`));
  const dow = (date.getUTCDay() + 6) % 7; // lunes = 0
  return addDays(iso, -dow);
}

/** Las 13 semanas: la 1 es la semana de hoy. */
export function semanasDesde(today, n = SEMANAS) {
  const first = lunes(today);
  return Array.from({ length: n }, (_, index) => ({ n: index + 1, desde: addDays(first, index * 7), hasta: addDays(first, index * 7 + 6) }));
}

const mediana = (list) => {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};
export const clienteKey = (row = {}) => `${row.company || ''}|${row.cliente_id || row.clienteId || row.cliente || ''}`;

/**
 * Cuántos días tarda cada cliente en pagar, de sus comprobantes YA cobrados (saldo 0) del último año (facturas, débitos y
 * COT; sin Mercado Libre ni borradores). Contabilium no da la fecha del cobro: la aproximamos con `synced_at`, el momento
 * en que la copia vio el saldo en 0.
 *  - leído en 0 dentro de los primeros 8 días (la copia relee la última semana) → pagó en esos días;
 *  - leído en 0 desde CONFIABLE_DESDE (el saldo se relee cada pocas horas) → esa es casi la fecha del cobro;
 *  - leído en 0 más tarde, antes de eso → pagó después de la primera semana, fecha exacta desconocida: se cuenta
 *    min(días, 30) (el plazo de cuenta corriente de casi todas las facturas).
 * Con 2 o más comprobantes, la mediana del cliente; si no, DIAS_SIN_HISTORIA.
 */
export function diasDePago(pagadas = [], { confiableDesde = CONFIABLE_DESDE } = {}) {
  const porCliente = new Map();
  const todas = [];
  let exactas = 0;
  for (const row of pagadas) {
    if (isDraftComprobante(row) || ML_ORIGIN.test(String(row.origen || ''))) continue;
    const kind = kindOf(row.tipo);
    if (!['facturas', 'debitos', 'cotizaciones'].includes(kind)) continue;
    if (Math.abs(Number(row.saldo) || 0) > MIN) continue;
    const fecha = dayOf(row.fecha); const visto = dayOf(row.synced_at);
    if (!DATE.test(fecha) || !DATE.test(visto)) continue;
    const d = diasEntre(fecha, visto);
    if (d < 0) continue;
    let dias;
    if (d <= 8 || visto >= confiableDesde) { dias = Math.min(d, 180); exactas += 1; } else dias = Math.min(d, DIAS_SIN_HISTORIA);
    const key = clienteKey(row);
    const list = porCliente.get(key) || [];
    list.push(dias);
    porCliente.set(key, list);
    todas.push(dias);
  }
  const out = new Map();
  for (const [key, list] of porCliente) if (list.length >= 2) out.set(key, { dias: mediana(list), n: list.length });
  return { porCliente: out, global: mediana(todas), observaciones: todas.length, exactas, conHistoria: out.size };
}

const pushAgg = (map, key, event) => {
  const prev = map.get(key);
  if (prev) { prev.monto = r2(prev.monto + event.monto); prev.cantidad += 1; } else map.set(key, { ...event, monto: r2(event.monto), cantidad: 1 });
};

/**
 * Cobros esperados de clientes. clients = clientBalances(...).clients (ya aplica notas de crédito y el corte al 01/01/2026).
 * Cada comprobante pendiente entra en su moneda el día fecha + días habituales del cliente. Si ese día ya pasó (atrasado),
 * se espera la semana que viene (hoy + 7). Lo de más de 90 días es «dudoso» (aparte). Se agrupa por cliente, moneda y día.
 */
export function entradasDeClientes(clients = [], dias = { porCliente: new Map() }, today = '') {
  const map = new Map();
  const atrasado = zero();
  for (const client of clients) {
    const habit = dias.porCliente?.get?.(clienteKey(client));
    const plazo = habit ? habit.dias : DIAS_SIN_HISTORIA;
    for (const item of client.items || []) {
      if (item.credit || item.ml || !(item.pendiente > MIN)) continue;
      const moneda = item.currency === 'USD' ? 'USD' : 'ARS';
      const edad = Number.isFinite(item.days) ? item.days : diasEntre(item.fecha, today);
      if (edad > DUDOSO_DIAS) {
        pushAgg(map, `d|${client.key}|${moneda}`, { origen: 'dudoso', fecha: addDays(today, 7), monto: item.pendiente, moneda, texto: client.cliente, edad });
        continue;
      }
      let fecha = addDays(item.fecha, plazo);
      const tarde = fecha < today;
      if (tarde) { fecha = addDays(today, 7); atrasado[moneda] += item.pendiente; }
      pushAgg(map, `c|${client.key}|${moneda}|${fecha}`, { origen: 'clientes', fecha, monto: item.pendiente, moneda, texto: `${client.cliente}${habit ? ` (suele pagar a ${plazo} días)` : ' (sin historia: 30 días)'}`, atrasado: tarde });
    }
  }
  return { eventos: [...map.values()], atrasado: { ARS: r2(atrasado.ARS), USD: r2(atrasado.USD) } };
}

/** Cheques de terceros en cartera: entran el día de pago (los vencidos y sin fecha, hoy). Son en pesos. */
export function eventosCheques(cheques = [], today = '') {
  return cheques
    .filter((c) => (!c.estado || c.estado === 'en_cartera') && Number(c.importe) > MIN)
    .map((c) => ({ origen: 'cheques', fecha: c.fecha_pago && c.fecha_pago > today ? c.fecha_pago : today, monto: r2(c.importe), moneda: 'ARS', texto: ['Cheque', c.banco, c.nro ? `Nº ${c.nro}` : '', (() => { const q = quienDelCheque(c.pago || {}, c.librador_nombre); return q.cliente ? `de ${q.cliente}` : q.librador ? `de ${q.librador}` : ''; })()].filter(Boolean).join(' '), vencido: Boolean(c.fecha_pago && c.fecha_pago < today) }));
}

/** Cheques propios y pagos diferidos: salidas de caja fechadas después de hoy (cajas propias). monedaDe = caja → moneda. */
export function eventosDiferidos(movimientos = [], monedaDe = new Map(), today = '', grupoDeCaja = new Map()) {
  return movimientos
    .filter((m) => monedaDe.has(m.caja_id) && m.fecha > today && Number(m.importe) < -MIN)
    .map((m) => ({ origen: 'diferidos', fecha: m.fecha, monto: r2(Math.abs(Number(m.importe))), moneda: cur(monedaDe.get(m.caja_id)), grupo: grupoDeCaja.get(m.caja_id) || '', caja: m.caja_id, texto: [m.concepto === 'pago_proveedor' ? 'Pago a proveedor' : m.concepto, m.contraparte || m.descripcion].filter(Boolean).join(' · ') || 'Pago diferido' }));
}

const ESTADOS_ORDEN = new Set(['pedida', 'en_camino', 'recibida_parcial', 'recibida']);

/** Órdenes de compra sin pagar: salen el día de llegada (eta); sin fecha, a 30 días del pedido; si ya pasó, hoy. */
export function eventosOrdenes(ordenes = [], items = [], today = '') {
  const total = new Map();
  for (const item of items) total.set(item.order_id, (total.get(item.order_id) || 0) + (Number(item.quantity) || 0) * (Number(item.unit_cost) || 0));
  const eventos = []; let sinCosto = 0;
  for (const orden of ordenes) {
    if (!orden || orden.paid || orden.is_test || !ESTADOS_ORDEN.has(orden.status)) continue;
    const monto = total.get(orden.id) || 0;
    if (monto <= MIN) { sinCosto += 1; continue; }
    let fecha = DATE.test(String(orden.eta || '')) ? orden.eta : DATE.test(String(orden.ordered_at || '')) ? addDays(orden.ordered_at, 30) : today;
    if (fecha < today) fecha = today;
    eventos.push({ origen: 'ordenes', fecha, monto: r2(monto), moneda: cur(orden.currency), texto: [orden.number ? `OC ${orden.number}` : 'Orden de compra', orden.supplier].filter(Boolean).join(' · ') });
  }
  return { eventos, sinCosto };
}

/** Compromisos cargados a mano: en su fecha (los mensuales se repiten hasta el final); sin fecha o vencidos, hoy.
 *  Cada uno sale de la caja que tenga asignada (grupoDeCaja: id de caja → grupo). excluirTipos: tipos que la app ya
 *  calcula sola (p. ej. 'sueldos' cuando RRHH tiene la escala cargada) y no se cuentan dos veces. */
export function eventosManuales(manuales = [], today = '', hasta = '', { grupoDeCaja = new Map(), excluirTipos = new Set() } = {}) {
  const out = [];
  for (const c of cleanCompromisos(manuales)) {
    if (excluirTipos.has(c.tipo)) continue;
    const texto = `${tipoLabel(c.tipo)}: ${c.concepto}`;
    const extra = { grupo: c.caja ? grupoDeCaja.get(c.caja) || '' : '', caja: c.caja || '' };
    if (c.repite === 'mensual' && c.fecha) {
      let fecha = proximaFecha(c, today);
      const dia = Number(c.fecha.slice(8, 10));
      for (let i = 0; i < 6 && fecha && fecha <= hasta; i += 1) {
        out.push({ origen: 'manual', fecha, monto: c.monto, moneda: c.moneda, texto, ...extra });
        const [y, m] = fecha.split('-').map(Number);
        const ny = m === 12 ? y + 1 : y; const nm = m === 12 ? 1 : m + 1;
        const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
        fecha = `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(dia, last)).padStart(2, '0')}`;
      }
      continue;
    }
    const fecha = c.fecha && c.fecha > today ? c.fecha : today;
    if (hasta && fecha > hasta) continue;
    out.push({ origen: 'manual', fecha, monto: c.monto, moneda: c.moneda, texto: `${texto}${c.fecha ? '' : ' (sin fecha)'}`, ...extra });
  }
  return out;
}

const plainText = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Qué tipo de compromiso cubre qué categoría de gasto cuando no la eligieron a mano. */
const TIPO_CATEGORIA = { sueldos: 'sueldos', impuestos: 'impuestos', alquiler: 'alquiler' };
/** Palabras del concepto que dicen la categoría («Edenor» no: solo lo que nombra la categoría). */
const PALABRAS_CATEGORIA = [
  ['luz', /\b(luz|edenor|edesur|edea|electricidad)\b/], ['gas', /\b(gas|metrogas|camuzzi|naturgy)\b/], ['agua', /\b(agua|aysa|absa|osse)\b/],
  ['alquiler', /\balquiler/], ['servicios', /\b(internet|telefono|telefonia|celular|fibertel|telecentro)\b/],
  ['combustible', /\b(nafta|combustible|gasoil)\b/], ['sueldos', /\b(sueldo|sueldos|aguinaldo|cargas sociales|931)\b/],
  ['impuestos', /\b(impuesto|impuestos|iibb|ingresos brutos|ganancias|iva|arca|afip|tasa|abl|municipal)\b/],
  ['publicidad', /\b(publicidad|anuncios|ads)\b/], ['mantenimiento', /\bmantenimiento\b/],
];

/** Categoría de gasto que cubre un compromiso: la elegida a mano; si no, la del tipo o la que nombra el concepto. */
export function categoriaDeCompromiso(c = {}) {
  if (c.categoria) return slugCategoria(c.categoria);
  const text = plainText(c.concepto);
  for (const [id, re] of PALABRAS_CATEGORIA) if (re.test(text)) return id;
  return TIPO_CATEGORIA[c.tipo] || '';
}

const nombreCategoria = (id, categorias = CATEGORIAS_BASE) => categorias.find((cat) => cat.id === id)?.nombre || id;

/**
 * Categorías de gasto que NO van en el ritmo de gastos porque ya entran por otro lado (compromisos cargados a mano con esa
 * categoría o sueldos calculados por RRHH). Así no se cuentan dos veces. Devuelve Map categoría → motivo.
 */
export function categoriasCubiertas(manuales = [], { sueldosAuto = false, categorias = CATEGORIAS_BASE } = {}) {
  const out = new Map();
  if (sueldosAuto) out.set('sueldos', 'los calcula RRHH (sueldos y cargas)');
  for (const c of cleanCompromisos(manuales)) {
    if (sueldosAuto && c.tipo === 'sueldos') continue;
    const cat = categoriaDeCompromiso(c);
    if (cat && !out.has(cat)) out.set(cat, `está cargado como compromiso («${c.concepto}»)`);
  }
  return new Map([...out].map(([id, motivo]) => [id, { id, nombre: nombreCategoria(id, categorias), motivo }]));
}

/** Ventas por semana al ritmo de las últimas 8 semanas (con IVA: es la plata que entra), sin Mercado Libre ni borradores;
 *  las notas de crédito restan. rows = comprobantes de los últimos 56 días. */
export function ritmoVentas(rows = [], today = '', dias = 56) {
  const desde = addDays(today, -dias);
  const total = zero();
  for (const row of rows) {
    const fecha = dayOf(row.fecha);
    if (fecha < desde || fecha >= today || isDraftComprobante(row) || ML_ORIGIN.test(String(row.origen || ''))) continue;
    const kind = kindOf(row.tipo);
    if (kind === 'otros') continue;
    const amount = Math.abs(Number(row.total) || 0);
    total[currencyOf(row.moneda)] += kind === 'creditos' ? -amount : amount;
  }
  const semanas = dias / 7;
  return { ARS: r2(Math.max(0, total.ARS) / semanas), USD: r2(Math.max(0, total.USD) / semanas) };
}

/**
 * Gastos por semana al ritmo de las últimas 12 semanas (tabla gastos, sin anulados), por moneda, CAJA de la que salen y
 * categoría. grupoDeNombre: nombre de caja (sin acentos, minúsculas) → grupo (empresas, mostrador, bancos); un gasto sin
 * caja o con una caja desconocida va a «Sin caja asignada». excluir: categorías cubiertas por otro lado (no se cuentan).
 * Devuelve totales por moneda (sin lo excluido), las líneas por caja y categoría, y lo que se dejó afuera.
 */
export function ritmoGastos(gastos = [], today = '', dias = 84, { grupoDeNombre = new Map(), excluir = new Map() } = {}) {
  const desde = addDays(today, -dias);
  const semanas = dias / 7;
  const total = zero(); let n = 0;
  const lineas = new Map(); const excluidos = new Map();
  for (const g of gastos) {
    if (g.anulado || dayOf(g.fecha) < desde || dayOf(g.fecha) > today) continue;
    const moneda = cur(g.moneda); const monto = Math.abs(Number(g.total) || 0);
    const categoria = slugCategoria(g.categoria || '') || 'varios';
    if (excluir.has(categoria)) {
      const e = excluidos.get(categoria) || { ...excluir.get(categoria), ARS: 0, USD: 0 };
      e[moneda] = r2(e[moneda] + monto / semanas); excluidos.set(categoria, e);
      continue;
    }
    total[moneda] += monto; n += 1;
    const grupo = grupoDeNombre.get(plainText(g.caja).trim()) || SIN_CAJA;
    const key = `${moneda}|${grupo}|${categoria}`;
    const linea = lineas.get(key) || { moneda, grupo, categoria, monto: 0 };
    linea.monto += monto / semanas; lineas.set(key, linea);
  }
  return {
    ARS: r2(total.ARS / semanas), USD: r2(total.USD / semanas), cantidad: n,
    lineas: [...lineas.values()].map((l) => ({ ...l, monto: r2(l.monto) })).filter((l) => l.monto > 0),
    excluidos: [...excluidos.values()],
  };
}

const SALIDAS = new Set(['diferidos', 'ordenes', 'manual', 'sueldos', 'gastos']);
export const esSalida = (origen) => SALIDAS.has(origen);

/**
 * Proyección. input = { today, saldoInicial: {ARS, USD} | null, saldoPorGrupo: {grupo: {ARS, USD}}, eventos: [{origen,
 * fecha, monto (>0), moneda, texto, grupo?}], ventasSemana: {ARS, USD}, gastosSemana: {ARS, USD} o [{moneda, grupo,
 * categoria, monto}], demoraVentas: días }. opciones = { ventas, gastos, dudoso, grupo }. Con `grupo` ('' = todas) se
 * proyecta solo esa caja: su saldo de hoy y lo que entra o sale por ella (lo que no tiene caja va en «Sin caja asignada»).
 * Devuelve por moneda las 13 semanas { n, desde, hasta, entra, sale, saldo, inicial, lineas } y la primera en rojo.
 */
export function proyectarCaja(input = {}, opciones = OPCIONES_BASE) {
  const opt = { ...OPCIONES_BASE, ...(opciones || {}) };
  const grupo = opt.grupo || '';
  const enGrupo = (event) => !grupo || (event.grupo || SIN_CAJA) === grupo;
  const today = input.today;
  const semanas = semanasDesde(today);
  const hasta = semanas[semanas.length - 1].hasta;
  const indexOf = (fecha) => {
    if (!fecha || fecha < semanas[0].desde) return 0;
    if (fecha > hasta) return -1;
    return Math.floor(diasEntre(semanas[0].desde, fecha) / 7);
  };
  const saldoDe = (moneda) => (grupo ? Number(input.saldoPorGrupo?.[grupo]?.[moneda]) || 0 : Number(input.saldoInicial?.[moneda]) || 0);
  const lineasGastos = Array.isArray(input.gastosSemana)
    ? input.gastosSemana
    : MONEDAS.map((moneda) => ({ moneda, grupo: '', categoria: '', monto: Number(input.gastosSemana?.[moneda]) || 0 }));
  const out = {};
  const lag = Math.max(0, Math.ceil((Number(input.demoraVentas) || DIAS_SIN_HISTORIA) / 7));
  let fuera = 0;
  for (const moneda of MONEDAS) {
    const filas = semanas.map((s) => ({ ...s, entra: 0, sale: 0, inicial: 0, saldo: 0, lineas: [] }));
    for (const event of input.eventos || []) {
      if (cur(event.moneda) !== moneda || !(Number(event.monto) > 0) || !enGrupo(event)) continue;
      if (event.origen === 'dudoso' && !opt.dudoso) continue;
      const i = indexOf(event.fecha);
      if (i < 0) { fuera += 1; continue; }
      const fila = filas[i];
      if (esSalida(event.origen)) fila.sale += Number(event.monto); else fila.entra += Number(event.monto);
      fila.lineas.push(event);
    }
    const ventas = !grupo || grupo === SIN_CAJA ? Number(input.ventasSemana?.[moneda]) || 0 : 0;
    const gastos = lineasGastos.filter((l) => cur(l.moneda) === moneda && Number(l.monto) > 0 && (!grupo || (l.grupo || SIN_CAJA) === grupo));
    const gastoSemana = gastos.reduce((sum, l) => sum + Number(l.monto), 0);
    filas.forEach((fila, i) => {
      if (opt.ventas && ventas > 0 && i >= lag) { fila.entra += ventas; fila.lineas.push({ origen: 'ventas', fecha: fila.desde, monto: ventas, moneda, texto: 'Ventas de esta semana al ritmo de las últimas 8 (se cobran con la demora habitual)' }); }
      if (opt.gastos && gastoSemana > 0) { fila.sale += gastoSemana; fila.lineas.push({ origen: 'gastos', fecha: fila.desde, monto: r2(gastoSemana), moneda, texto: 'Gastos al ritmo de las últimas 12 semanas' }); }
    });
    let saldo = saldoDe(moneda);
    for (const fila of filas) {
      fila.inicial = r2(saldo);
      fila.entra = r2(fila.entra); fila.sale = r2(fila.sale);
      saldo = r2(saldo + fila.entra - fila.sale);
      fila.saldo = saldo;
      fila.lineas.sort((a, b) => Number(esSalida(a.origen)) - Number(esSalida(b.origen)) || b.monto - a.monto);
    }
    const rojo = filas.find((fila) => fila.saldo < -MIN) || null;
    out[moneda] = {
      semanas: filas, rojo: rojo ? { n: rojo.n, desde: rojo.desde, saldo: rojo.saldo } : null,
      entra: r2(filas.reduce((s, f) => s + f.entra, 0)), sale: r2(filas.reduce((s, f) => s + f.sale, 0)), final: saldo,
      inicial: r2(saldoDe(moneda)),
      hayMovimiento: filas.some((f) => f.entra || f.sale) || Boolean(saldoDe(moneda)),
    };
  }
  const dudoso = zero();
  for (const event of input.eventos || []) if (event.origen === 'dudoso' && enGrupo(event)) dudoso[cur(event.moneda)] += Number(event.monto) || 0;
  return { today, desde: semanas[0].desde, hasta, ...out, dudoso: { ARS: r2(dudoso.ARS), USD: r2(dudoso.USD) }, fuera, sinSaldo: !input.saldoInicial, opciones: opt, lagVentas: lag, grupo };
}

const ddmm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
const fmt = (n, moneda) => (moneda === 'USD' ? `USD ${Math.round(Math.abs(n)).toLocaleString('es-AR')}` : `$ ${Math.round(Math.abs(n)).toLocaleString('es-AR')}`);

/** «La semana 6 (del 12/01) queda en rojo por $X» o null. */
export function textoRojo(proy, moneda) {
  const rojo = proy?.[moneda]?.rojo;
  if (!rojo) return null;
  return `La semana ${rojo.n} (del ${ddmm(rojo.desde)}) queda en rojo por ${fmt(rojo.saldo, moneda)}.`;
}

/** Foto semanal (escenario base) para comparar después: saldo final de cada semana por moneda. */
export function fotoDe(proy, today) {
  return {
    semana: lunes(today), dia: today,
    inicial: { ARS: proy.ARS.inicial, USD: proy.USD.inicial },
    finales: proy.ARS.semanas.map((fila, i) => ({ desde: fila.desde, ARS: fila.saldo, USD: proy.USD.semanas[i].saldo })),
  };
}

/** Suma la foto al historial si todavía no hay una de esta semana. Devuelve el historial nuevo o null (no hay que guardar). */
export function sumarFoto(historial = [], foto, max = HISTORIAL_MAX) {
  const list = Array.isArray(historial) ? historial.filter((row) => row && DATE.test(String(row.semana || ''))) : [];
  if (!foto || list.some((row) => row.semana === foto.semana)) return null;
  return [...list, foto].sort((a, b) => a.semana.localeCompare(b.semana)).slice(-max);
}

/**
 * «Qué tan bien acertamos»: cada foto vieja contra lo que pasó. La foto hecha la semana S dice cuánto iba a haber al
 * empezar la semana S + k (= saldo final de su semana k); lo real es el saldo inicial de la foto de esa semana (o el de
 * hoy, si es la semana actual). Devuelve filas (más nuevas primero) y el error promedio a 1 y 4 semanas.
 */
export function aciertos(historial = [], actual = null) {
  const puntos = [...(Array.isArray(historial) ? historial : [])];
  if (actual?.semana && !puntos.some((p) => p.semana === actual.semana)) puntos.push(actual);
  const filas = [];
  for (const foto of historial || []) {
    for (const punto of puntos) {
      const k = Math.round(diasEntre(foto.semana, punto.semana) / 7);
      if (k < 1 || k > (foto.finales || []).length) continue;
      const proy = foto.finales[k - 1];
      const fila = { hecha: foto.dia || foto.semana, para: punto.semana, semanas: k };
      for (const moneda of MONEDAS) {
        const p = Number(proy?.[moneda]) || 0; const real = Number(punto.inicial?.[moneda]) || 0;
        fila[moneda] = { proyectado: r2(p), real: r2(real), dif: r2(real - p) };
      }
      filas.push(fila);
    }
  }
  filas.sort((a, b) => b.para.localeCompare(a.para) || a.semanas - b.semanas);
  const resumen = [1, 4].map((k) => {
    const list = filas.filter((f) => f.semanas === k);
    const err = {};
    for (const moneda of MONEDAS) err[moneda] = list.length ? r2(list.reduce((s, f) => s + Math.abs(f[moneda].dif), 0) / list.length) : null;
    return { semanas: k, n: list.length, ...err };
  }).filter((row) => row.n);
  return { filas, resumen };
}
