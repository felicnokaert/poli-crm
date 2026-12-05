// Gerencia → Administración → Tesorería (05/12, Felipe: «que muestre adentro cada caja con su moneda: Cuenta promo, las
// dos de Mostrador y los bancos; primero la plata disponible hoy, después las cajas y un "Para revisar hoy" corto»).
// 07/12 (Felipe): SERCOB NO es una caja. Es una CUENTA DE TERCERO: el cliente le paga a SERCOB el bruto (el recibo va por
// el bruto) y después SERCOB nos trae el efectivo menos su comisión. MAS TIN sigue el mismo patrón (los clientes le pagan
// en sus cuentas y nosotros le liquidamos): las dos van en «Cuentas de terceros», no en cajas.
// 05/12 (Felipe): «MAS TIN y PROMO pueden llegar a ser lo mismo: la promo puede estar en MAS TIN». La cuenta promo (COT de
// POLIOCHO, la plata que se junta para pagarle a MAS TIN) ya no es un grupo aparte: es una línea DENTRO de la cuenta de
// tercero «MAS TIN (incluye promo)». La caja «Cuenta promo» de recibos.cajas no se toca (ni se borra ni se renombra):
// solo se agrupa bajo MAS TIN. Sigue sin sumar en «Disponible hoy».
// Todo sale del esquema `recibos` de esta base (Cobros) y de la copia de Contabilium (COT de POLIOCHO).
// Puro: sin React ni base, así se prueba solo. Pesos y dólares NUNCA se suman: el «todo en dólares» es aparte, al BNA.
import { comisionVigente, estadoSercob } from './cobros-logic.mjs';

/** Cajas que Felipe quiere ver siempre (aunque todavía no estén creadas): nombre + moneda, como las crea la migración
 *  20261205_tesoreria_cajas.sql. Las de Mostrador tienen que llamarse igual que CAJAS_MOSTRADOR (src/mostrador.mjs). */
export const CAJAS_FIJAS = [
  { key: 'mdp-ars', nombre: 'Caja Resinplast MdP (pesos)', moneda: 'ARS', grupo: 'mostrador' },
  { key: 'mdp-usd', nombre: 'Caja Resinplast MdP (dólares)', moneda: 'USD', grupo: 'mostrador' },
  { key: 'promo', nombre: 'Cuenta promo', moneda: 'ARS', grupo: 'mastin', promo: true },
];

/** Grupos de CAJAS en el orden en que se muestran. propio = plata nuestra (entra en «disponible hoy»). */
export const GRUPOS = [
  { id: 'empresas', label: 'Cajas de las empresas', hint: 'Efectivo y billeteras de cada empresa.', propio: true },
  { id: 'mostrador', label: 'Mostrador Mar del Plata', hint: 'Cobros en efectivo de Resinplast.', propio: true },
  { id: 'bancos', label: 'Bancos', hint: 'Próximamente en modo lectura (extracto). Hoy se concilian subiendo el extracto.', propio: true },
];

/** Cuentas de terceros: no son cajas nuestras. */
export const TERCEROS_CUENTAS = [
  { id: 'sercob', label: 'SERCOB', hint: 'El cliente le paga a SERCOB; SERCOB nos trae el efectivo menos su comisión.' },
  { id: 'mastin', label: 'MAS TIN (incluye promo)', hint: 'El cliente le paga a MAS TIN en sus cuentas; nosotros le liquidamos. La cuenta promo (COT de POLIOCHO, para pagarle a MAS TIN) va adentro.' },
];

export const AGING_SERCOB = [['d30', 'Hasta 30 días'], ['d60', '31 a 60'], ['d90', '61 a 90'], ['mas', 'Más de 90']];

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const plain = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cur = (moneda) => (moneda === 'USD' ? 'USD' : 'ARS');
const DAY = 86400000;
const dias = (desde, hasta) => (desde && hasta ? Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${String(desde).slice(0, 10)}T12:00:00Z`)) / DAY) : null);
const sumarDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const FIJA_POR_NOMBRE = new Map(CAJAS_FIJAS.map((f) => [`${plain(f.nombre)}|${f.moneda}`, f]));

/** ¿Es la cuenta promo (o una caja con «promo» en el nombre)? Va dentro de MAS TIN. */
export const esPromo = (caja = {}) => /\bpromo\b/.test(plain(caja.nombre));

/** A qué grupo va una caja de recibos.cajas (con `empresa` = código de su unidad, como vistaCajas). Si alguien creó una
 *  caja de SERCOB o MAS TIN, se muestra dentro de su cuenta de tercero (no suma en lo disponible). */
export function grupoDe(caja = {}) {
  const fija = FIJA_POR_NOMBRE.get(`${plain(caja.nombre)}|${cur(caja.moneda)}`);
  if (fija) return fija.grupo;
  const empresa = String(caja.empresa || '').toUpperCase();
  const name = plain(caja.nombre);
  if (/\bpromo\b/.test(name)) return 'mastin';
  if (empresa === 'SERCOB' || /\bsercob\b/.test(name)) return 'sercob';
  if (empresa === 'MASTIN' || /\bmas ?tin\b/.test(name)) return 'mastin';
  if (caja.tipo === 'banco') return 'bancos';
  return 'empresas';
}

const suma = (list) => list.reduce((acc, caja) => { if (caja.saldo != null) acc[cur(caja.moneda)] = r2(acc[cur(caja.moneda)] + Number(caja.saldo)); return acc; }, { ARS: 0, USD: 0 });

/** Antigüedad (desde la fecha del cobro) → tramo de AGING_SERCOB. */
const tramo = (d) => (d == null || d <= 30 ? 'd30' : d <= 60 ? 'd60' : d <= 90 ? 'd90' : 'mas');

/**
 * SERCOB como cuenta de tercero: cobrado (bruto, lo que pagaron los clientes) − comisión = neto esperado; recibido =
 * efectivo que ya trajo (sercob_pagado); «nos debe» = neto − recibido, por antigüedad. Más el aviso de imputación.
 * historial = comisiones cargadas (cada cobro usa la vigente a su fecha); sin comisión cargada cuenta 0 y lo avisa.
 */
export function cuentaSercob(pagos = [], historial = [], today = '') {
  const out = { bruto: 0, comision: 0, neto: 0, recibido: 0, nosDebe: 0, cobros: pagos.length, sinComision: 0, aging: { d30: 0, d60: 0, d90: 0, mas: 0 }, masViejoDias: null };
  for (const p of pagos) {
    const pct = comisionVigente(historial, p.fecha_operacion);
    if (pct == null) out.sinComision += 1;
    const e = estadoSercob(p, pct ?? 0);
    out.bruto += e.importe; out.comision += e.comision; out.neto += e.neto; out.recibido += e.pagado;
    if (e.falta > 0.004) {
      out.nosDebe += e.falta;
      const d = dias(p.fecha_operacion, today);
      out.aging[tramo(d)] += e.falta;
      if (d != null && (out.masViejoDias == null || d > out.masViejoDias)) out.masViejoDias = d;
    }
  }
  for (const k of ['bruto', 'comision', 'neto', 'recibido', 'nosDebe']) out[k] = r2(out[k]);
  for (const k of Object.keys(out.aging)) out.aging[k] = r2(out.aging[k]);
  const pctHoy = comisionVigente(historial, today);
  return { ...out, pctHoy, ...imputacionSercob(pagos, today) };
}

/** Aviso de imputación: cobros asignados por confianza que esperan que SERCOB confirme, y los que dijo que no imputó (sobre el bruto). */
export function imputacionSercob(pagos = [], today = '') {
  const esperando = pagos.filter((p) => !['imputado', 'no_imputado'].includes(p.sercob_estado));
  const noImputado = pagos.filter((p) => p.sercob_estado === 'no_imputado');
  const monto = (list) => r2(list.reduce((s, p) => s + estadoSercob(p).importe, 0));
  const viejo = esperando.reduce((min, p) => (p.fecha_operacion && (!min || p.fecha_operacion < min) ? p.fecha_operacion : min), '');
  return {
    esperando: esperando.length, esperandoMonto: monto(esperando), esperandoDias: viejo ? dias(viejo, today) : null,
    noImputado: noImputado.length, noImputadoMonto: monto(noImputado),
  };
}

/** MAS TIN como cuenta de tercero: lo que entró a sus cuentas (bruto), lo ya liquidado y lo que falta liquidarle. */
export function cuentaMastin(pagos = [], { sinMigracion = false } = {}) {
  const importe = (p) => Number(p.moneda === 'USD' ? p.importe_ars : p.importe) || 0;
  const sinLiquidar = sinMigracion ? [] : pagos.filter((p) => !p.tercero_liquidacion_id);
  const cobrado = r2(pagos.reduce((s, p) => s + importe(p), 0));
  const sinLiquidarMonto = r2(sinLiquidar.reduce((s, p) => s + importe(p), 0));
  return { cobros: pagos.length, cobrado, liquidado: sinMigracion ? null : r2(cobrado - sinLiquidarMonto), sinLiquidar: sinLiquidar.length, sinLiquidarMonto, sinMigracion };
}

/** Línea «Cuenta promo» dentro de MAS TIN: sus cajas (plata juntada, sin las que faltan crear), el saldo por moneda (pesos
 *  y dólares nunca se suman) y las COT de POLIOCHO del mes. */
export function promoDentroDeMastin(cajas = [], cot = null) {
  const list = cajas.filter((c) => c.promo || esPromo(c));
  const creadas = list.filter((c) => !c.falta);
  return { cajas: list, creada: creadas.length > 0, total: suma(creadas), cot: pendientePromo(cot) };
}

/** Cuenta promo: COT de POLIOCHO del mes (cobradas = total − saldo). Lo que se le debe a MAS TIN todavía no tiene regla. */
export function pendientePromo(cot = null) {
  if (!cot) return null;
  const total = r2(cot.total); const saldo = r2(cot.saldo);
  return { cantidad: Number(cot.cantidad) || 0, total, cobradas: r2(total - saldo), sinCobrar: saldo, aMastin: null };
}

/**
 * Arma la Tesorería. cajas = vistaCajas().cajas; movimientos = últimas filas de recibos.movimientos_caja; cheques = en
 * cartera; sercob/mastin = pagosDeTercero(); comisiones = historial de comisiones de SERCOB; cierres = cierres_caja de la
 * última semana; promo = loadPoliochoCot(); bna = dólar BNA de hoy (solo para el total aparte «todo en dólares»).
 */
export function tesoreriaHoy({ cajas = [], movimientos = [], cheques = [], sercob = null, mastin = null, comisiones = [], cierres = [], promo = null, bna = 0, today = '' } = {}) {
  const movsPorCaja = new Map();
  for (const mov of [...movimientos].sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')))) {
    const list = movsPorCaja.get(mov.caja_id) || [];
    if (list.length < 5) list.push({ fecha: mov.fecha, importe: r2(mov.importe), concepto: mov.concepto || '', detalle: mov.contraparte || mov.descripcion || '' });
    movsPorCaja.set(mov.caja_id, list);
  }
  const filas = cajas.map((caja) => ({ ...caja, moneda: cur(caja.moneda), grupo: grupoDe(caja), promo: esPromo(caja), ultimos: movsPorCaja.get(caja.id) || [], falta: false }));
  const faltantes = CAJAS_FIJAS.filter((f) => !filas.some((c) => c.grupo === f.grupo && c.moneda === f.moneda && (!f.promo || c.promo)))
    .map((f) => ({ id: `falta-${f.key}`, nombre: f.nombre, moneda: f.moneda, grupo: f.grupo, tipo: 'caja', saldo: null, ultimo_movimiento: null, ultimos: [], falta: true, promo: Boolean(f.promo) }));
  const todas = [...filas, ...faltantes];
  const orden = (list) => list.sort((a, b) => Number(a.falta) - Number(b.falta) || a.moneda.localeCompare(b.moneda) || String(a.nombre).localeCompare(String(b.nombre), 'es'));

  const grupos = GRUPOS.map((g) => {
    const list = orden(todas.filter((c) => c.grupo === g.id));
    return { ...g, cajas: list, total: suma(list), pendiente: null };
  });
  const terceros = TERCEROS_CUENTAS.map((t) => {
    // MAS TIN primero sus cuentas y la cuenta promo al final (incluida la fija si todavía no está creada).
    const list = orden(todas.filter((c) => c.grupo === t.id)).sort((a, b) => Number(Boolean(a.promo)) - Number(Boolean(b.promo)));
    return {
      ...t,
      cajas: list,
      total: suma(list),
      cuenta: t.id === 'sercob' ? (sercob ? cuentaSercob(sercob.pagos || [], comisiones, today) : null) : (mastin ? cuentaMastin(mastin.pagos || [], mastin) : null),
      promo: t.id === 'mastin' ? promoDentroDeMastin(list, promo) : null,
    };
  });

  const propias = filas.filter((c) => GRUPOS.find((g) => g.id === c.grupo)?.propio);
  const disponible = suma(propias);
  const rate = Number(bna) > 0 ? Number(bna) : 0;
  disponible.usdEq = rate ? r2(disponible.USD + disponible.ARS / rate) : null;
  disponible.bna = rate || null;

  const sercobCuenta = terceros.find((t) => t.id === 'sercob').cuenta;
  const mastinCuenta = terceros.find((t) => t.id === 'mastin').cuenta;
  return { grupos, terceros, disponible, revisar: paraRevisar({ cajas: filas, faltantes, cheques, sercob: sercobCuenta, mastin: mastinCuenta, cierres, today }), hayCajas: filas.length > 0 };
}

/** «Para revisar hoy»: corto, lo más urgente primero. Cada ítem: { tono: 'bad'|'warn'|'info', texto, monto, moneda, tab } (tab de Cobros). */
export function paraRevisar({ cajas = [], faltantes = [], cheques = [], sercob = null, mastin = null, cierres = [], today = '' } = {}) {
  const out = [];
  const enCartera = cheques.filter((c) => !c.estado || c.estado === 'en_cartera');
  const vencidos = enCartera.filter((c) => c.fecha_pago && c.fecha_pago < today);
  const semana = today ? sumarDias(today, 7) : '';
  const vencen = enCartera.filter((c) => c.fecha_pago && c.fecha_pago >= today && c.fecha_pago <= semana);
  const total = (list) => r2(list.reduce((s, c) => s + (Number(c.importe) || 0), 0));
  if (vencidos.length) out.push({ tono: 'bad', texto: `${vencidos.length === 1 ? '1 cheque en cartera ya venció' : `${vencidos.length} cheques en cartera ya vencieron`}: depositarlos o endosarlos.`, monto: total(vencidos), moneda: 'ARS', tab: 'cheques' });
  if (vencen.length) out.push({ tono: 'warn', texto: `${vencen.length === 1 ? '1 cheque vence' : `${vencen.length} cheques vencen`} en los próximos 7 días.`, monto: total(vencen), moneda: 'ARS', tab: 'cheques' });
  const s = sercob;
  if (s?.noImputado) out.push({ tono: 'bad', texto: `SERCOB avisó que no imputó ${s.noImputado === 1 ? '1 cobro' : `${s.noImputado} cobros`}.`, monto: s.noImputadoMonto, moneda: 'ARS', tab: 'terceros' });
  if (s && s.aging.mas + s.aging.d90 > 0.5) out.push({ tono: 'warn', texto: 'SERCOB nos debe efectivo de cobros de hace más de 60 días.', monto: r2(s.aging.mas + s.aging.d90), moneda: 'ARS', tab: 'terceros' });
  if (s?.esperando) out.push({ tono: s.esperandoDias > 7 ? 'warn' : 'info', texto: `${s.esperando === 1 ? '1 cobro de SERCOB espera' : `${s.esperando} cobros de SERCOB esperan`} que confirme la imputación${s.esperandoDias != null ? ` (el más viejo, hace ${s.esperandoDias} ${s.esperandoDias === 1 ? 'día' : 'días'})` : ''}.`, monto: s.esperandoMonto, moneda: 'ARS', tab: 'terceros' });
  if (s?.sinComision && s.cobros) out.push({ tono: 'info', texto: 'Falta cargar la comisión de SERCOB: el neto se calcula sin descontarla.', monto: null, tab: 'terceros' });
  const m = mastin;
  if (m?.sinLiquidar) out.push({ tono: 'info', texto: `${m.sinLiquidar === 1 ? '1 cobro en cuentas de MAS TIN' : `${m.sinLiquidar} cobros en cuentas de MAS TIN`} sin liquidar.`, monto: m.sinLiquidarMonto, moneda: 'ARS', tab: 'terceros' });
  const nombre = new Map(cajas.map((c) => [c.id, c]));
  for (const cierre of cierres) {
    const dif = r2(cierre.diferencia);
    if (Math.abs(dif) < 0.5) continue;
    const caja = nombre.get(cierre.caja_id);
    out.push({ tono: 'warn', texto: `Diferencia en el cierre de ${caja?.nombre || 'una caja'} del ${String(cierre.fecha).slice(8, 10)}/${String(cierre.fecha).slice(5, 7)}.`, monto: dif, moneda: caja?.moneda || 'ARS', tab: 'cierre' });
  }
  for (const caja of cajas) if (Number(caja.saldo) < -0.5) out.push({ tono: 'bad', texto: `${caja.nombre} está en negativo.`, monto: r2(caja.saldo), moneda: cur(caja.moneda), tab: 'cajas' });
  if (faltantes.length) out.push({ tono: 'info', texto: `Falta crear ${faltantes.length === 1 ? 'la caja' : `${faltantes.length} cajas`}: ${faltantes.map((f) => f.nombre).join(', ')}.`, monto: null, tab: 'cajas' });
  const peso = { bad: 0, warn: 1, info: 2 };
  return out.sort((a, b) => peso[a.tono] - peso[b.tono]);
}
