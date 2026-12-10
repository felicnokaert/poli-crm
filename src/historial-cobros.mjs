// 10/12 (Felipe): «un módulo historial de cobranzas, como el diario, que se pueda filtrar: busco cliente tal y aparece
// todo su historial, como una planilla simple» + «un score de qué tan cumplidor es ese cliente con nosotros: Saltapor,
// se le facturó hace 34 días y todavía no me pagó, ya está en rojo».
// Lógica pura: buscar en las filas del diario (la planilla de PoliRecibos y el DIARIO real, que solo se lee), sumarle los
// pagos de la app que no estén en el diario, y el puntaje de pago de un cliente de Contabilium.

import { kindOf, currencyOf } from './billing-view.mjs';
import { SALDOS_DESDE } from './saldos-corte.mjs';

const norm = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const digitos = (v) => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/** «1.000.000», «1000000,50», «$ 874.672,5» → número; si no parece un importe, null. */
export function importeBuscado(q = '') {
  const t = String(q).replace(/[$\s]/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  let s = t;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{1,2}$/.test(s) && (s.match(/\./g) || []).length === 1 && !/,/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(/[.,]/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** ¿La fila coincide con lo buscado? Todas las palabras tienen que estar en cliente, Nº, recibo, OP, banco o cuenta; o el importe (±$1); o el Nº (últimos 4+). */
export function coincide(fila = {}, q = '') {
  const texto = norm(q);
  if (!texto) return true;
  const monto = importeBuscado(q);
  if (monto != null && Math.abs((Number(fila.importe) || 0) - monto) <= 1) return true;
  const d = digitos(q);
  if (d.length >= 4 && [fila.ref, fila.recibo, fila.op].some((v) => { const x = digitos(v); return x.length >= 4 && (x === d || x.endsWith(d) || d.endsWith(x)); })) return true;
  const pajar = norm([fila.cliente, fila.ref, fila.recibo, fila.op, fila.banco, fila.cuenta, fila.tipo].join(' '));
  return texto.split(' ').every((p) => pajar.includes(p));
}

const claveFila = (f) => `${f.fecha}|${r2(f.importe)}|${digitos(f.ref) || norm(f.ref)}|${norm(f.cliente).slice(0, 12)}`;

/**
 * Busca en las filas del diario. La planilla de PoliRecibos manda (es la que se usa); del DIARIO real entra solo lo que
 * no esté ya en la de PoliRecibos (misma fecha, importe, Nº y cliente). Ordena de lo más nuevo a lo más viejo.
 * filtros: { q, desde, hasta, cuenta, limite }
 */
export function buscarHistorial(filas = [], { q = '', desde = '', hasta = '', cuenta = '', limite = 500 } = {}) {
  const vistas = new Set();
  const unicas = [];
  const orden = [...filas].sort((a, b) => (a.fuente === 'prueba' ? 0 : 1) - (b.fuente === 'prueba' ? 0 : 1));
  for (const f of orden) {
    const k = claveFila(f);
    if (vistas.has(k)) continue;
    vistas.add(k);
    unicas.push(f);
  }
  const c = norm(cuenta);
  const encontradas = unicas
    .filter((f) => (!desde || f.fecha >= desde) && (!hasta || f.fecha <= hasta))
    .filter((f) => !c || norm(f.cuenta) === c)
    .filter((f) => coincide(f, q))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.fila || 0) - (a.fila || 0));
  const total = r2(encontradas.reduce((s, f) => s + (Number(f.importe) || 0), 0));
  const porCuenta = {};
  for (const f of encontradas) { const k = String(f.cuenta || 'Sin cuenta').trim() || 'Sin cuenta'; porCuenta[k] = r2((porCuenta[k] || 0) + (Number(f.importe) || 0)); }
  return { filas: encontradas.slice(0, limite), cantidad: encontradas.length, total, porCuenta, cuentas: [...new Set(unicas.map((f) => String(f.cuenta || '').trim()).filter(Boolean))].sort() };
}

/**
 * Suma los pagos de la app (confirmados o con recibo) que el diario no tiene. Un pago de la app ya está en el diario si
 * coincide el importe (±$1), la fecha (±3 días) y, si los dos tienen Nº, el Nº (últimos 4+).
 * pagos: [{ id, fecha, cliente, referencia, importe, cuenta, estado, recibo }]
 */
export function unirConApp(filas = [], pagos = []) {
  const out = filas.map((f) => ({ ...f, origen: 'diario' }));
  for (const p of pagos) {
    const nro = digitos(p.referencia);
    const igual = out.find((f) => f.origen === 'diario' && Math.abs((Number(f.importe) || 0) - (Number(p.importe) || 0)) <= 1
      && f.fecha && p.fecha && Math.abs(diasEntre(f.fecha, p.fecha)) <= 3
      && (!nro || !digitos(f.ref) || nro.endsWith(digitos(f.ref).slice(-4)) || digitos(f.ref).endsWith(nro.slice(-4))));
    if (igual) { igual.enApp = true; continue; }
    out.push({ origen: 'app', id: p.id, fecha: p.fecha, cliente: p.cliente || '', ref: p.referencia || '', importe: Number(p.importe) || 0, tipo: p.tipo || '', cuenta: p.cuenta || '', recibo: p.recibo || '', op: '', banco: '', estado: p.estado });
  }
  return out.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}

// ─────────────────────────── Puntaje de pago (cómo se porta el cliente con nosotros) ───────────────────────────

/** Plazo que se da por bueno si el cliente no tiene uno anotado (Felipe: «nunca leí un plazo de 34 días»). */
export const PLAZO_DIAS = 30;

/**
 * Puntaje 0-100 y semáforo de un cliente:
 * - deudas: comprobantes pendientes de clientBalances (ya sin notas de crédito ni lo anterior al corte; ML no cuenta).
 * - habito: { dias, n } = cuántos días suele tardar en pagar (diasDePago de la proyección de caja), o null.
 * Rojo: algo sin pagar hace más del plazo, o suele pagar a más de 45 días. Amarillo: algo sin pagar hace más de la mitad del
 * plazo, o suele pagar después del plazo. Verde: el resto con datos. Sin facturas ni historia: «Sin datos».
 */
export function puntajePago({ deudas = [], habito = null, today = '', plazo = PLAZO_DIAS } = {}) {
  const abiertas = (deudas || []).filter((d) => !d.old && !d.ml && !d.credit && (Number(d.left ?? d.saldo) || 0) > 0.01 && d.fecha);
  const conDias = abiertas.map((d) => ({ ...d, dias: today ? diasEntre(d.fecha, today) : (Number(d.days) || 0) })).sort((a, b) => b.dias - a.dias);
  const peor = conDias[0] || null;
  const vencidas = conDias.filter((d) => d.dias > plazo);
  const suele = habito && Number.isFinite(Number(habito.dias)) ? Number(habito.dias) : null;
  if (!peor && suele == null) return { puntaje: null, color: 'gris', estado: 'Sin datos', motivos: ['No hay facturas pendientes ni pagos anteriores para medirlo.'], vencidas: [], plazo };
  let puntaje = 100;
  const motivos = [];
  if (peor) {
    if (peor.dias > plazo) puntaje -= Math.min(60, 30 + (peor.dias - plazo) * 2);
    else if (peor.dias > plazo / 2) puntaje -= Math.round((peor.dias - plazo / 2));
    motivos.push(peor.dias > plazo
      ? `Le facturamos hace ${peor.dias} días y todavía no pagó (${[peor.tipo, peor.numero].filter(Boolean).join(' ')}). El plazo es de ${plazo} días.`
      : `Tiene ${conDias.length} comprobante(s) sin pagar; el más viejo es de hace ${peor.dias} días (todavía dentro de los ${plazo}).`);
    if (vencidas.length > 1) { puntaje -= Math.min(15, (vencidas.length - 1) * 5); motivos.push(`${vencidas.length} comprobantes pasaron los ${plazo} días.`); }
  } else motivos.push('No debe nada hoy.');
  if (suele != null) {
    if (suele > 45) puntaje -= Math.min(35, 15 + (suele - 45));
    else if (suele > plazo) puntaje -= Math.round((suele - plazo));
    motivos.push(`Suele pagar a ${suele} días${habito.n ? ` (de ${habito.n} facturas del último año)` : ''}.`);
  } else motivos.push('Todavía no hay pagos anteriores para saber cuánto suele tardar.');
  puntaje = Math.max(0, Math.min(100, Math.round(puntaje)));
  const rojo = (peor && peor.dias > plazo) || (suele != null && suele > 45);
  const amarillo = (peor && peor.dias > plazo / 2) || (suele != null && suele > plazo);
  const color = rojo ? 'rojo' : amarillo ? 'amarillo' : 'verde';
  return { puntaje, color, estado: { rojo: 'Atrasado', amarillo: 'Atento', verde: 'Cumplidor' }[color], motivos, vencidas, peor, suele, plazo };
}

/** Clientes de Contabilium cuyo nombre tiene todas las palabras buscadas (para mostrar su puntaje). */
export function clientesQueCoinciden(clientes = [], q = '', limite = 4) {
  const palabras = norm(q).split(' ').filter((p) => p.length >= 3 && !/^\d+$/.test(p));
  if (!palabras.length) return [];
  return clientes.filter((c) => { const n = norm(c.cliente); return palabras.every((p) => n.includes(p)); }).slice(0, limite);
}

// ─────────────────────────── Puntaje del cliente 1 a 100 (de todo, no solo pagos) ───────────────────────────
// 10/12 (Felipe, 18:21): «un numerito del 1 al 100 con los colores, que describa por qué: en esta factura esto, en esta
// esto. Tomando la fecha del comprobante, porque a veces el recibo se hace tarde (la factura del 30, me pagó el 31 y el
// recibo lo hice el 20 porque se me pasó: el cliente no deja de ser cumplidor). Y que no sea solo pagos: si compra
// regularmente, el trato… Anselmo se demora pero es un cliente recontra fidelizado: eso le da valor».
// Cuenta: 60 % cómo paga + 40 % cuánto nos elige (antigüedad, compras del año, última compra) + el ajuste a mano por el
// trato (−20 a +20, con nota). La fecha del pago sale del COBRO (diario o app), no del recibo de Contabilium.

export const TRAMOS = [
  { desde: 80, color: 'verde', estado: 'Excelente' },
  { desde: 60, color: 'verde', estado: 'Bueno' },
  { desde: 40, color: 'amarillo', estado: 'Atento' },
  { desde: 1, color: 'rojo', estado: 'En riesgo' },
];
export const tramoDe = (n) => TRAMOS.find((t) => n >= t.desde) || TRAMOS[TRAMOS.length - 1];
export const AJUSTE_MAX = 20;
export const PUNTAJE_KEY = 'puntaje-clientes';
const CONFIABLE_DESDE = '2026-12-04'; // igual que src/caja-proyeccion.mjs
const ML = /mercado\s*(libre|pago)/i;
const ddmm = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : '');
const nombreComp = (c) => [c.tipo, c.numero].filter(Boolean).join(' ');

/**
 * Para cada factura ya cobrada, la fecha REAL del pago: el primer cobro del cliente (diario o app) desde la fecha de la
 * factura y dentro de 120 días, prefiriendo el de importe parecido (±3 %). Cada cobro se usa una sola vez.
 * Si no hay cobro, se aproxima con cuándo Contabilium vio el saldo en 0 (synced_at), marcado «aprox.».
 */
export function fechasDePago(pagadas = [], cobros = []) {
  const libres = [...cobros].filter((c) => c.fecha).sort((a, b) => a.fecha.localeCompare(b.fecha)).map((c) => ({ ...c, usado: false }));
  const out = new Map();
  for (const f of [...pagadas].sort((a, b) => a.fecha.localeCompare(b.fecha))) {
    const pesos = currencyOf(f.moneda) === 'USD' ? (Number(f.total) || 0) * (Number(f.tc) || 0) : Number(f.total) || 0;
    const posibles = libres.filter((c) => !c.usado && c.fecha >= f.fecha && diasEntre(f.fecha, c.fecha) <= 120);
    const elegido = posibles.find((c) => pesos > 0 && Math.abs(c.importe - pesos) <= pesos * 0.03) || posibles[0];
    if (elegido) { elegido.usado = true; out.set(f, { fecha: elegido.fecha, fuente: 'cobro' }); continue; }
    // Sin cobro: el saldo en 0 visto por la copia de Contabilium sirve solo si lo vio en la primera semana o desde que se
    // relee cada pocas horas (04/12); antes de eso la copia se cargó de golpe y la fecha no dice nada (no se cuenta).
    const visto = String(f.synced_at || '').slice(0, 10);
    if (visto && visto >= f.fecha && (diasEntre(f.fecha, visto) <= 8 || visto >= CONFIABLE_DESDE)) out.set(f, { fecha: visto, fuente: 'aprox' });
    else out.set(f, { fecha: '', fuente: 'sin-dato' });
  }
  return out;
}

/** Puntos de una factura (0-100): pagada a tiempo 100; pagada tarde, 3 menos por día pasado (mínimo 20); sin pagar y
 *  vencida arranca en 50 y baja 5 por día (Felipe: «34 días sin pagar ya está en rojo»). */
export function puntosFactura({ dias, pagada, plazo = PLAZO_DIAS }) {
  if (dias <= plazo) return 100;
  return pagada ? Math.max(20, Math.round(100 - 3 * (dias - plazo))) : Math.max(0, Math.round(50 - 5 * (dias - plazo)));
}

/** Cuánto nos elige (0-100) con clientes_compras: antigüedad (30), compras del año (45) y última compra (25). */
export function puntajeFidelidad(compras = null, today = '') {
  if (!compras) return null;
  const detalle = [];
  const anios = compras.primera_compra ? diasEntre(String(compras.primera_compra).slice(0, 10), today) / 365 : 0;
  const pAnt = Math.round(Math.min(30, anios * 6));
  detalle.push({ texto: anios >= 1 ? `Cliente hace ${Math.floor(anios)} año(s)` : 'Cliente nuevo (menos de un año)', puntos: pAnt, de: 30 });
  const c12 = Number(compras.compras_12m) || 0;
  const pFrec = Math.round(Math.min(45, c12 * 45 / 12));
  detalle.push({ texto: `${c12} compra(s) en el último año`, puntos: pFrec, de: 45 });
  const sinComprar = compras.ultima_compra ? diasEntre(String(compras.ultima_compra).slice(0, 10), today) : 9999;
  const pUlt = sinComprar <= 45 ? 25 : sinComprar <= 90 ? 18 : sinComprar <= 180 ? 10 : sinComprar <= 365 ? 4 : 0;
  detalle.push({ texto: sinComprar < 9999 ? `Última compra hace ${sinComprar} días` : 'Sin compras registradas', puntos: pUlt, de: 25 });
  return { puntaje: pAnt + pFrec + pUlt, detalle };
}

/**
 * Puntaje 1-100 del cliente. comprobantes: sus comprobantes de Contabilium (FC/ND/COT) del último año, pagados y
 * pendientes; cobros: sus cobros (filas del historial: diario y app, con fecha e importe); compras: su fila de
 * clientes_compras; ajuste: { puntos, nota } a mano. Devuelve el número, el color, las partes y una línea por factura.
 */
export function puntajeCliente({ comprobantes = [], cobros = [], compras = null, ajuste = null, today = '', plazo = PLAZO_DIAS } = {}) {
  const desde = new Date(Date.parse(`${today}T12:00:00Z`) - 365 * 86400000).toISOString().slice(0, 10);
  const facturas = comprobantes.filter((c) => ['facturas', 'debitos', 'cotizaciones'].includes(kindOf(c.tipo)) && !ML.test(String(c.origen || ''))
    && c.fecha && String(c.fecha).slice(0, 10) >= desde && !/borrador|0000-?0+$/i.test(String(c.numero || '')))
    .map((c) => ({ ...c, fecha: String(c.fecha).slice(0, 10) }));
  // Una factura anulada por su nota de crédito no es un pago: se saca (por el comprobante asociado o, si no viene, la
  // primera factura del mismo importe anterior a la nota).
  const anuladas = new Set();
  for (const nc of comprobantes.filter((c) => kindOf(c.tipo) === 'creditos')) {
    const monto = Math.abs(Number(nc.total) || 0);
    const f = facturas.find((x) => !anuladas.has(x) && ((nc.asociado && String(x.id) === String(nc.asociado)) || (!nc.asociado && Math.abs(Math.abs(Number(x.total) || 0) - monto) <= 0.5 && x.fecha <= String(nc.fecha || '').slice(0, 10))));
    if (f) anuladas.add(f);
  }
  const pagadas = facturas.filter((c) => !anuladas.has(c) && Math.abs(Number(c.saldo) || 0) <= 0.5);
  const pendientes = facturas.filter((c) => (Number(c.saldo) || 0) > 0.5 && c.fecha >= SALDOS_DESDE);
  const pagos = fechasDePago(pagadas, cobros);
  const facturasDetalle = [];
  let suma = 0; let peso = 0;
  for (const f of pagadas) {
    const p = pagos.get(f);
    if (!p) continue;
    if (p.fuente === 'sin-dato') { facturasDetalle.push({ fecha: f.fecha, texto: `${nombreComp(f)} del ${ddmm(f.fecha)}: pagada, pero no sabemos cuándo (no está el cobro en el diario): no cuenta`, puntos: null, estado: 'en-plazo' }); continue; }
    const dias = diasEntre(f.fecha, p.fecha);
    const puntos = puntosFactura({ dias, pagada: true, plazo });
    suma += puntos; peso += 1;
    facturasDetalle.push({ fecha: f.fecha, texto: `${nombreComp(f)} del ${ddmm(f.fecha)}: pagó a los ${dias} días${p.fuente === 'aprox' ? ' (aprox., por cuándo se hizo el recibo en Contabilium)' : ` (cobro del ${ddmm(p.fecha)})`}`, puntos, estado: dias <= plazo ? 'bien' : 'tarde' });
  }
  for (const f of pendientes) {
    const dias = diasEntre(f.fecha, today);
    const puntos = puntosFactura({ dias, pagada: false, plazo });
    const vencida = dias > plazo;
    if (vencida) { suma += puntos * 2; peso += 2; }
    facturasDetalle.push({ fecha: f.fecha, texto: `${nombreComp(f)} del ${ddmm(f.fecha)}: ${vencida ? `sin pagar hace ${dias} días (plazo ${plazo})` : `sin pagar, ${dias} días (todavía en plazo)`}`, puntos: vencida ? puntos : null, estado: vencida ? 'vencida' : 'en-plazo' });
  }
  facturasDetalle.sort((a, b) => b.fecha.localeCompare(a.fecha));
  const pago = peso ? Math.round(suma / peso) : null;
  const fid = puntajeFidelidad(compras, today);
  const aj = Math.max(-AJUSTE_MAX, Math.min(AJUSTE_MAX, Math.round(Number(ajuste?.puntos) || 0)));
  if (pago == null && !fid) return { puntaje: null, color: 'gris', estado: 'Sin datos', partes: { pago, fidelidad: null, ajuste: aj }, facturas: facturasDetalle, fidelidad: [], ajuste, motivos: ['No hay facturas del último año ni compras para medirlo.'] };
  const base = pago == null ? fid.puntaje : !fid ? pago : 0.6 * pago + 0.4 * fid.puntaje;
  const puntaje = Math.max(1, Math.min(100, Math.round(base + aj)));
  const t = tramoDe(puntaje);
  const motivos = [];
  const vencidas = facturasDetalle.filter((f) => f.estado === 'vencida');
  if (vencidas.length) motivos.push(`${vencidas.length} factura(s) sin pagar pasadas de ${plazo} días.`);
  const tarde = facturasDetalle.filter((f) => f.estado === 'tarde').length;
  if (pago != null) motivos.push(`Pagos: ${pago}/100${tarde ? ` (${tarde} pagada(s) tarde)` : ''}.`);
  if (fid) motivos.push(`Cuánto nos elige: ${fid.puntaje}/100.`);
  if (aj) motivos.push(`Ajuste por el trato: ${aj > 0 ? '+' : ''}${aj}${ajuste?.nota ? ` («${ajuste.nota}»)` : ''}.`);
  return { puntaje, color: t.color, estado: t.estado, partes: { pago, fidelidad: fid?.puntaje ?? null, ajuste: aj }, facturas: facturasDetalle, fidelidad: fid?.detalle || [], ajuste, motivos, vencidas: vencidas.length };
}

/** Ajuste a mano limpio: −20 a +20 y nota corta. */
export function limpiarAjuste(body = {}, por = '', at = '') {
  const puntos = Math.max(-AJUSTE_MAX, Math.min(AJUSTE_MAX, Math.round(Number(body.puntos) || 0)));
  const nota = String(body.nota || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return { puntos, nota, por, at };
}
