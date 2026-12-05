// Tesorería → «Qué hacer con la plata» (07/12, Felipe: «que los de finanzas de la mesa recomienden qué hacer con la plata
// quieta: FCI money market, plazo fijo, caución, LECAP, MEP; que estén al día con el mercado y que SIEMPRE pregunten
// primero qué plata está comprometida: cuotas de crédito, proveedores, sueldos, impuestos»).
// Puro (sin React ni base): lo usan la pantalla (src/TesoreriaInversiones.jsx), el servidor (lib/tesoreria-inversiones.mjs)
// y el tablero de Administración y finanzas en la mesa chica. NADA se ejecuta: es un consejo para que una persona decida.

export const INVERSIONES_TEMA = 'inversiones';
export const COMPROMISOS_KEY = 'tesoreria-compromisos';
export const HORIZONTE_DIAS = 30;

export const COMPROMISO_TIPOS = [
  { id: 'credito', label: 'Cuota de crédito' },
  { id: 'sueldos', label: 'Sueldos y cargas' },
  { id: 'impuestos', label: 'Impuestos' },
  { id: 'proveedor', label: 'Proveedor' },
  { id: 'alquiler', label: 'Alquiler o servicio' },
  { id: 'otro', label: 'Otro' },
];
const TIPO_IDS = new Set(COMPROMISO_TIPOS.map((row) => row.id));
export const tipoLabel = (id) => COMPROMISO_TIPOS.find((row) => row.id === id)?.label || 'Otro';

/** La pregunta que la mesa hace SIEMPRE antes de recomendar. */
export const COMPROMISOS_PREGUNTA = 'Antes de recomendar qué hacer con la plata: ¿esta plata va a algún pago en los próximos 30 días? ¿Hay un crédito con cuotas, sueldos, impuestos o proveedores que la app no ve? Cargalos en Tesorería → «Compromisos que la app no ve».';

export const AVISO_NO_ES_ASESORAMIENTO = 'Es una sugerencia de la mesa, no un asesoramiento profesional: confirmalo con el banco o el contador antes de mover plata. La app no invierte ni mueve nada.';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cur = (moneda) => (moneda === 'USD' ? 'USD' : 'ARS');
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const clip = (text, max) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Número de un campo de texto argentino («1.250.000,50») o número. null si no es válido o no es positivo. */
export function parseMonto(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? r2(value) : null;
  const text = String(value ?? '').trim().replace(/\$|us\$|usd/gi, '').trim();
  if (!text) return null;
  const n = Number(text.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n < 1e12 ? r2(n) : null;
}

/** Lista de compromisos cargados a mano, validada (lo que no sirve se descarta). Máximo 40. */
export function cleanCompromisos(list = []) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const monto = parseMonto(raw?.monto);
    const concepto = clip(raw?.concepto, 120);
    if (!monto || !concepto) continue;
    const id = /^[a-z0-9-]{4,40}$/i.test(String(raw?.id || '')) ? String(raw.id) : `c-${Math.random().toString(36).slice(2, 10)}`;
    out.push({
      id, concepto, monto, moneda: cur(raw?.moneda),
      tipo: TIPO_IDS.has(raw?.tipo) ? raw.tipo : 'otro',
      fecha: DATE.test(String(raw?.fecha || '')) ? raw.fecha : '',
      repite: raw?.repite === 'mensual' ? 'mensual' : '',
      nota: clip(raw?.nota, 200),
      // 07/12: de qué caja sale (id de recibos.cajas) y qué categoría de gasto cubre (para no contarlo dos veces).
      caja: /^[a-z0-9-]{1,60}$/i.test(String(raw?.caja || '')) ? String(raw.caja) : '',
      categoria: /^[a-z0-9-]{1,40}$/.test(String(raw?.categoria || '')) ? String(raw.categoria) : '',
    });
    if (out.length >= 40) break;
  }
  return out;
}

/** Próxima fecha de un compromiso: si es mensual y ya pasó, el mismo día del mes siguiente (o del que toque). */
export function proximaFecha(compromiso = {}, today = '') {
  const fecha = compromiso.fecha;
  if (!fecha || compromiso.repite !== 'mensual' || !today || fecha >= today) return fecha || '';
  const [y, m, d] = fecha.split('-').map(Number);
  let year = y; let month = m;
  for (let i = 0; i < 600; i += 1) {
    month += 1; if (month > 12) { month = 1; year += 1; }
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
    if (iso >= today) return iso;
  }
  return fecha;
}

const ESTADOS_ORDEN = new Set(['pedida', 'en_camino', 'recibida_parcial', 'recibida']);

/**
 * Lo que la app SÍ ve como plata que va a salir en los próximos `dias`:
 *  - órdenes de compra sin pagar (pedida, en camino o recibida; sin borradores, canceladas ni de práctica), al costo
 *    cargado en sus renglones (las que no tienen costo se cuentan aparte, sin monto);
 *  - cheques propios diferidos (salidas de caja fechadas más adelante: «comprometido» de saldos_cajas);
 *  - lo que falta liquidarle a MAS TIN (los clientes le pagaron a él; nosotros le debemos);
 *  - lo que la gente cargó a mano (créditos, sueldos, impuestos…) con fecha dentro del plazo o sin fecha.
 * SERCOB NO es compromiso: nos debe a nosotros (va aparte como «a cobrar»).
 */
export function compromisosDe({ ordenes = [], items = [], comprometidoCajas = null, mastin = null, sercobNosDebe = null, manuales = [], today = '', dias = HORIZONTE_DIAS } = {}) {
  const hasta = today ? addDays(today, dias) : '';
  const total = { ARS: 0, USD: 0 };
  const lineas = [];
  const avisos = [];
  const add = (linea) => { total[linea.moneda] = r2(total[linea.moneda] + linea.monto); lineas.push({ ...linea, monto: r2(linea.monto) }); };

  const porOrden = new Map();
  for (const item of items) {
    const list = porOrden.get(item.order_id) || [];
    list.push(item);
    porOrden.set(item.order_id, list);
  }
  const abiertas = ordenes.filter((o) => !o.paid && !o.is_test && ESTADOS_ORDEN.has(o.status) && (!o.eta || !hasta || o.eta <= hasta || o.status.startsWith('recibida')));
  const porMoneda = { ARS: 0, USD: 0 };
  let sinCosto = 0;
  for (const orden of abiertas) {
    const renglones = porOrden.get(orden.id) || [];
    const monto = renglones.reduce((sum, row) => sum + (Number(row.quantity) || 0) * (Number(row.unit_cost) || 0), 0);
    if (!monto) { sinCosto += 1; continue; }
    porMoneda[cur(orden.currency)] += monto;
  }
  for (const moneda of ['ARS', 'USD']) {
    if (porMoneda[moneda] > 0) add({ origen: 'ordenes', texto: `Órdenes de compra sin pagar (${abiertas.length - sinCosto} con costo)`, monto: porMoneda[moneda], moneda, fecha: '' });
  }
  if (sinCosto) avisos.push(`${sinCosto === 1 ? '1 orden de compra sin pagar no tiene' : `${sinCosto} órdenes de compra sin pagar no tienen`} costo cargado: no se pudo sumar.`);

  for (const moneda of ['ARS', 'USD']) {
    const value = Math.abs(Math.min(0, Number(comprometidoCajas?.[moneda]) || 0));
    if (value > 0) add({ origen: 'cheques', texto: 'Cheques propios y pagos diferidos (fechados más adelante)', monto: value, moneda, fecha: '' });
  }
  if (mastin && Number(mastin.sinLiquidarMonto) > 0) add({ origen: 'mastin', texto: `MAS TIN: cobros sin liquidarle (${mastin.sinLiquidar})`, monto: Number(mastin.sinLiquidarMonto), moneda: 'ARS', fecha: '' });

  for (const c of cleanCompromisos(manuales)) {
    const fecha = proximaFecha(c, today);
    if (fecha && hasta && fecha > hasta) continue;
    add({ origen: 'manual', texto: `${tipoLabel(c.tipo)}: ${c.concepto}`, monto: c.monto, moneda: c.moneda, fecha, id: c.id });
  }
  const aCobrar = sercobNosDebe && Number(sercobNosDebe) > 0 ? { texto: 'SERCOB nos debe (entra cuando lo traiga; no se cuenta como disponible)', monto: r2(sercobNosDebe), moneda: 'ARS' } : null;
  return { lineas: lineas.sort((a, b) => String(a.fecha || '9999').localeCompare(String(b.fecha || '9999'))), total, avisos, aCobrar, dias };
}

/** Plata sin usar estimada = disponible − compromisos, por moneda (pesos y dólares NUNCA se suman). Negativo = falta. */
export function plataSinUsar(disponible = {}, compromisos = {}) {
  const out = {};
  for (const moneda of ['ARS', 'USD']) out[moneda] = r2((Number(disponible?.[moneda]) || 0) - (Number(compromisos?.total?.[moneda]) || 0));
  return out;
}

/** ¿Hay que preguntar primero por la plata comprometida? Sí si sobra plata y nadie cargó compromisos en 30 días. */
export function hayQuePreguntar({ sinUsar = {}, manualesAt = '', today = '' } = {}) {
  const sobra = (Number(sinUsar.ARS) || 0) > 0 || (Number(sinUsar.USD) || 0) > 0;
  if (!sobra) return false;
  if (!manualesAt) return true;
  return Boolean(today) && String(manualesAt).slice(0, 10) < addDays(today, -HORIZONTE_DIAS);
}

const pct = (n) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? '—' : `${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 })} %`);
const ddmm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');

/** Filas de la tabla «Mercado hoy»: fondos (mejor primero), tasas del BCRA, plazo fijo de bancos y dólar. */
export function mercadoFilas(detail = null) {
  if (!detail) return [];
  const fondos = [...(detail.fondos || [])].sort((a, b) => (Number(b.tna30 ?? b.tnaDia) || -1) - (Number(a.tna30 ?? a.tnaDia) || -1)).map((row) => ({
    key: `f-${row.key}`, grupo: 'Fondos', nombre: `${row.nombre} (${row.banco})`, detalle: row.tipo,
    valor: row.tna30 != null ? `${pct(row.tna30)} TNA (30 días)` : row.tnaDia != null ? `${pct(row.tnaDia)} TNA (último día)` : 'sin rendimiento todavía',
    fecha: row.fecha, fuente: row.fuente || 'CAFCI', viejo: Boolean(row.viejo),
  }));
  const tasas = (detail.tasas || []).map((row) => ({ key: `t-${row.key}`, grupo: 'Tasas', nombre: row.nombre, detalle: '', valor: `${pct(row.valor)}${row.unidad === '% mensual' ? ' mensual' : ' anual'}`, fecha: row.fecha, fuente: row.fuente || 'BCRA', viejo: Boolean(row.viejo) }));
  const bancos = (detail.plazoFijoBancos || []).slice(0, 3).map((row) => ({ key: `b-${row.entidad}`, grupo: 'Plazo fijo', nombre: row.entidad, detalle: '30 días, clientes', valor: `${pct(row.tna)} TNA`, fecha: detail.dia || '', fuente: 'argentinadatos (pública)', viejo: false }));
  const dolar = [];
  if (detail.dolar?.bna) dolar.push({ key: 'd-bna', grupo: 'Dólar', nombre: 'Dólar BNA (billete)', detalle: 'venta', valor: `$ ${Number(detail.dolar.bna.venta).toLocaleString('es-AR')}`, fecha: detail.dolar.bna.fecha, fuente: 'Banco Nación', viejo: Boolean(detail.dolar.bna.viejo) });
  if (detail.dolar?.mep) dolar.push({ key: 'd-mep', grupo: 'Dólar', nombre: 'Dólar MEP', detalle: 'venta', valor: `$ ${Number(detail.dolar.mep.venta).toLocaleString('es-AR')}`, fecha: detail.dolar.mep.fecha, fuente: detail.dolar.mep.fuente || 'fuente pública, sin verificar', viejo: Boolean(detail.dolar.mep.viejo) });
  return [...fondos, ...tasas, ...bancos, ...dolar];
}

const money = (n, moneda) => `${moneda === 'USD' ? 'US$' : '$'} ${Math.round(Number(n) || 0).toLocaleString('es-AR')}`;

/** Sección del tablero de Administración y finanzas (texto para la IA). */
export function inversionesSection({ mercado = null, disponible = null, compromisos = null, sinUsar = null, manualesAt = '', today = '' } = {}) {
  const lines = [];
  if (disponible) lines.push(`Disponible hoy (cajas propias y bancos): ${money(disponible.ARS, 'ARS')} y ${money(disponible.USD, 'USD')}.`);
  else lines.push('Disponible hoy: no se pudo leer (sin cajas o sin acceso a Cobros).');
  if (compromisos) {
    lines.push(`Compromisos próximos ${compromisos.dias} días que la app ve o le cargaron: ${money(compromisos.total.ARS, 'ARS')} y ${money(compromisos.total.USD, 'USD')}.`);
    for (const row of compromisos.lineas.slice(0, 10)) lines.push(`- ${row.texto}: ${money(row.monto, row.moneda)}${row.fecha ? ` (vence ${ddmm(row.fecha)})` : ''}`);
    for (const aviso of compromisos.avisos) lines.push(`- Ojo: ${aviso}`);
    if (compromisos.aCobrar) lines.push(`- A cobrar (no es disponible): ${compromisos.aCobrar.texto} ${money(compromisos.aCobrar.monto, 'ARS')}.`);
  }
  if (sinUsar) lines.push(`Plata sin usar estimada: ${money(sinUsar.ARS, 'ARS')} y ${money(sinUsar.USD, 'USD')} (negativo = falta plata).`);
  lines.push(manualesAt ? `Compromisos cargados a mano: actualizados el ${ddmm(String(manualesAt).slice(0, 10))}.` : 'Compromisos cargados a mano: NINGUNO. No se sabe si hay cuotas de crédito, sueldos o impuestos por pagar: PREGUNTAR antes de recomendar.');
  if (mercado) {
    lines.push(`Mercado (foto del ${ddmm(mercado.dia || '')}; fuentes públicas):`);
    for (const row of mercadoFilas(mercado).slice(0, 14)) lines.push(`- ${row.grupo} · ${row.nombre}: ${row.valor}${row.fecha ? ` al ${ddmm(row.fecha)}` : ''}${row.viejo ? ' (dato viejo: la fuente no respondió hoy)' : ''}`);
    if (mercado.sinFuente?.length) lines.push(`Sin fuente automática (preguntar al banco o al ALyC): ${mercado.sinFuente.join('; ')}.`);
  } else lines.push('Mercado: todavía no hay datos (el reloj «mercado-financiero» no corrió).');
  lines.push(`HOY: ${today}`);
  return `## Plata sin usar y mercado (inversiones de corto plazo)\n${lines.join('\n')}`;
}

/** ¿Una propuesta o pregunta habla de qué hacer con la plata? (para marcarla con datos.tema = 'inversiones'). */
const INVERSION_RE = /\b(fci|fondos? comunes?|money ?market|fima|plazo fijo|cauci[oó]n|lecaps?|letras?|bonos?|d[oó]lar mep|\bmep\b|invertir|inversi[oó]n(es)?|colocar|colocaci[oó]n|plata (quieta|sin usar|ociosa)|excedente)\b/i;
export const hablaDeInversiones = (text = '') => INVERSION_RE.test(String(text));

/** Recomendaciones de la mesa para el bloque de Tesorería: tesorero + tema inversiones, más nuevas primero, máx. 3. */
export function recomendacionesDe(items = [], max = 3) {
  const mine = items.filter((row) => (row.agente === 'tesorero' || row.agente === 'administracion') && row.datos?.tema === INVERSIONES_TEMA);
  const vivas = mine.filter((row) => ['en_estudio', 'pendiente'].includes(row.estado));
  const propuestas = vivas.filter((row) => row.tipo === 'propuesta').sort((a, b) => String(b.creado).localeCompare(String(a.creado))).slice(0, max);
  const pregunta = vivas.filter((row) => row.tipo === 'pregunta').sort((a, b) => String(b.creado).localeCompare(String(a.creado)))[0] || null;
  return { propuestas, pregunta };
}

/** Reglas para los especialistas y el área (van en el prompt). */
export const INVERSIONES_REGLAS = [
  'Sobre qué hacer con la plata: NUNCA recomiendes sin saber qué plata está comprometida. Si el tablero dice que no hay compromisos cargados, tu propuesta es PREGUNTAR primero («¿esta plata va a algún pago? ¿hay un crédito?»).',
  'Cuando recomiendes: decí cuánto (dentro de la plata sin usar), dónde (fondo money market T+0, fondo T+1, plazo fijo, caución, LECAP, dólar MEP), por qué (con la tasa y la fecha del tablero), el RIESGO y la LIQUIDEZ (T+0 se rescata en el día; plazo fijo y LECAP inmovilizan hasta el vencimiento).',
  'Para una empresa que opera, preferí liquidez: primero money market T+0; plazo fijo o LECAP solo con la parte que seguro no se usa en el plazo. Nada de cripto ni acciones individuales.',
  'Comparalo con la inflación si está en el tablero (tasa real). Sin dato no inventes tasas: caución y LECAP se consultan al banco o al ALyC.',
  `Siempre cerrá con: «${AVISO_NO_ES_ASESORAMIENTO}»`,
].join(' ');
