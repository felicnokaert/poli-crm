// Gerencia → Administración → Tesorería (05/12, Felipe: «que muestre adentro cada caja con su moneda: MAS TIN, Cuenta
// promo, SERCOB, las dos de Mostrador y los bancos; primero la plata disponible hoy, después las cajas y un "Para revisar
// hoy" corto»). Todo sale del esquema `recibos` de esta base (Cobros) y de la copia de Contabilium (COT de POLIOCHO).
// Puro: sin React ni base, así se prueba solo. Pesos y dólares NUNCA se suman: el «todo en dólares» es aparte, al BNA.
import { estadoSercob } from './cobros-logic.mjs';

/** Cajas que Felipe quiere ver siempre (aunque todavía no estén creadas): nombre + moneda, como las crea la migración
 *  20261205_tesoreria_cajas.sql. Las de Mostrador tienen que llamarse igual que CAJAS_MOSTRADOR (src/mostrador.mjs). */
export const CAJAS_FIJAS = [
  { key: 'mdp-ars', nombre: 'Caja Resinplast MdP (pesos)', moneda: 'ARS', grupo: 'mostrador' },
  { key: 'mdp-usd', nombre: 'Caja Resinplast MdP (dólares)', moneda: 'USD', grupo: 'mostrador' },
  { key: 'promo', nombre: 'Cuenta promo', moneda: 'ARS', grupo: 'promo' },
  { key: 'mastin', nombre: 'MAS TIN', moneda: 'ARS', grupo: 'mastin' },
  { key: 'sercob', nombre: 'SERCOB', moneda: 'ARS', grupo: 'sercob' },
];

/** Grupos en el orden en que se muestran. propio = plata nuestra (entra en «disponible hoy»). */
export const GRUPOS = [
  { id: 'empresas', label: 'Cajas de las empresas', hint: 'Efectivo y billeteras de cada empresa.', propio: true },
  { id: 'mostrador', label: 'Mostrador Mar del Plata', hint: 'Cobros en efectivo de Resinplast.', propio: true },
  { id: 'bancos', label: 'Bancos', hint: 'Próximamente en modo lectura (extracto). Hoy se concilian subiendo el extracto.', propio: true },
  { id: 'promo', label: 'Cuenta promo', hint: 'COT de POLIOCHO, para pagarle a MAS TIN.', propio: false },
  { id: 'mastin', label: 'MAS TIN', hint: 'Lo que entra a cuentas de MAS TIN y se le liquida.', propio: false },
  { id: 'sercob', label: 'SERCOB', hint: 'Cobra COT por nosotros y avisa después si lo imputó.', propio: false },
];

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const plain = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cur = (moneda) => (moneda === 'USD' ? 'USD' : 'ARS');
const DAY = 86400000;
const dias = (desde, hasta) => (desde && hasta ? Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${String(desde).slice(0, 10)}T12:00:00Z`)) / DAY) : null);
const sumarDias = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const FIJA_POR_NOMBRE = new Map(CAJAS_FIJAS.map((f) => [`${plain(f.nombre)}|${f.moneda}`, f]));

/** A qué grupo va una caja de recibos.cajas (con `empresa` = código de su unidad, como vistaCajas). */
export function grupoDe(caja = {}) {
  const fija = FIJA_POR_NOMBRE.get(`${plain(caja.nombre)}|${cur(caja.moneda)}`);
  if (fija) return fija.grupo;
  const empresa = String(caja.empresa || '').toUpperCase();
  const name = plain(caja.nombre);
  if (/\bpromo\b/.test(name)) return 'promo';
  if (empresa === 'SERCOB' || /\bsercob\b/.test(name)) return 'sercob';
  if (empresa === 'MASTIN' || /\bmas ?tin\b/.test(name)) return 'mastin';
  if (caja.tipo === 'banco') return 'bancos';
  return 'empresas';
}

const suma = (list) => list.reduce((acc, caja) => { if (caja.saldo != null) acc[cur(caja.moneda)] = r2(acc[cur(caja.moneda)] + Number(caja.saldo)); return acc; }, { ARS: 0, USD: 0 });

/** Lo que espera SERCOB: cobros asignados por confianza sin aviso de imputación, los que dijo que no imputó y el efectivo que falta que traiga. */
export function pendienteSercob(pagos = [], today) {
  const esperando = pagos.filter((p) => !['imputado', 'no_imputado'].includes(p.sercob_estado));
  const noImputado = pagos.filter((p) => p.sercob_estado === 'no_imputado');
  const monto = (list) => r2(list.reduce((s, p) => s + estadoSercob(p).importe, 0));
  const viejo = esperando.reduce((min, p) => (p.fecha_operacion && (!min || p.fecha_operacion < min) ? p.fecha_operacion : min), '');
  return {
    esperando: esperando.length, esperandoMonto: monto(esperando), masViejoDias: viejo ? dias(viejo, today) : null,
    noImputado: noImputado.length, noImputadoMonto: monto(noImputado),
    faltaTraer: r2(pagos.reduce((s, p) => s + estadoSercob(p).falta, 0)),
  };
}

/** MAS TIN: cobros que entraron a sus cuentas y todavía no se liquidaron (sin orden de pago guardada). */
export function pendienteMastin(pagos = [], { sinMigracion = false } = {}) {
  const sinLiquidar = sinMigracion ? [] : pagos.filter((p) => !p.tercero_liquidacion_id);
  return {
    sinLiquidar: sinLiquidar.length,
    // QA 7/12: con paréntesis; antes un cobro sin importe (NaN) dejaba la suma en 0.
    sinLiquidarMonto: r2(sinLiquidar.reduce((s, p) => s + (Number(p.moneda === 'USD' ? p.importe_ars : p.importe) || 0), 0)),
    sinMigracion,
  };
}

/** Cuenta promo: COT de POLIOCHO del mes (cobradas = total − saldo). Lo que se le debe a MAS TIN todavía no tiene regla. */
export function pendientePromo(cot = null) {
  if (!cot) return null;
  const total = r2(cot.total); const saldo = r2(cot.saldo);
  return { cantidad: Number(cot.cantidad) || 0, total, cobradas: r2(total - saldo), sinCobrar: saldo, aMastin: null };
}

/**
 * Arma la Tesorería. cajas = vistaCajas().cajas; movimientos = últimas filas de recibos.movimientos_caja; cheques = en
 * cartera; sercob/mastin = pagosDeTercero(); cierres = cierres_caja de la última semana; promo = loadPoliochoCot(); bna =
 * dólar BNA de hoy (opcional, solo para el total aparte «todo en dólares»).
 */
export function tesoreriaHoy({ cajas = [], movimientos = [], cheques = [], sercob = null, mastin = null, cierres = [], promo = null, bna = 0, today = '' } = {}) {
  const movsPorCaja = new Map();
  for (const mov of [...movimientos].sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')))) {
    const list = movsPorCaja.get(mov.caja_id) || [];
    if (list.length < 5) list.push({ fecha: mov.fecha, importe: r2(mov.importe), concepto: mov.concepto || '', detalle: mov.contraparte || mov.descripcion || '' });
    movsPorCaja.set(mov.caja_id, list);
  }
  const filas = cajas.map((caja) => ({ ...caja, moneda: cur(caja.moneda), grupo: grupoDe(caja), ultimos: movsPorCaja.get(caja.id) || [], falta: false }));
  const faltantes = CAJAS_FIJAS.filter((f) => !filas.some((c) => grupoDe(c) === f.grupo && c.moneda === f.moneda))
    .map((f) => ({ id: `falta-${f.key}`, nombre: f.nombre, moneda: f.moneda, grupo: f.grupo, tipo: 'caja', saldo: null, ultimo_movimiento: null, ultimos: [], falta: true }));
  const todas = [...filas, ...faltantes];

  const pend = {
    sercob: sercob ? pendienteSercob(sercob.pagos || [], today) : null,
    mastin: mastin ? pendienteMastin(mastin.pagos || [], mastin) : null,
    promo: pendientePromo(promo),
  };
  const grupos = GRUPOS.map((g) => {
    const list = todas.filter((c) => c.grupo === g.id)
      .sort((a, b) => Number(a.falta) - Number(b.falta) || a.moneda.localeCompare(b.moneda) || String(a.nombre).localeCompare(String(b.nombre), 'es'));
    return { ...g, cajas: list, total: suma(list), pendiente: pend[g.id] || null };
  });

  const propias = filas.filter((c) => GRUPOS.find((g) => g.id === c.grupo)?.propio);
  const disponible = suma(propias);
  const rate = Number(bna) > 0 ? Number(bna) : 0;
  disponible.usdEq = rate ? r2(disponible.USD + disponible.ARS / rate) : null;
  disponible.bna = rate || null;

  return { grupos, disponible, revisar: paraRevisar({ cajas: filas, faltantes, cheques, pend, cierres, today }), hayCajas: filas.length > 0 };
}

/** «Para revisar hoy»: corto, lo más urgente primero. Cada ítem: { tono: 'bad'|'warn'|'info', texto, tab } (tab de Cobros). */
export function paraRevisar({ cajas = [], faltantes = [], cheques = [], pend = {}, cierres = [], today = '' } = {}) {
  const out = [];
  const enCartera = cheques.filter((c) => !c.estado || c.estado === 'en_cartera');
  const vencidos = enCartera.filter((c) => c.fecha_pago && c.fecha_pago < today);
  const semana = today ? sumarDias(today, 7) : '';
  const vencen = enCartera.filter((c) => c.fecha_pago && c.fecha_pago >= today && c.fecha_pago <= semana);
  const total = (list) => r2(list.reduce((s, c) => s + (Number(c.importe) || 0), 0));
  if (vencidos.length) out.push({ tono: 'bad', texto: `${vencidos.length === 1 ? '1 cheque en cartera ya venció' : `${vencidos.length} cheques en cartera ya vencieron`}: depositarlos o endosarlos.`, monto: total(vencidos), moneda: 'ARS', tab: 'cheques' });
  if (vencen.length) out.push({ tono: 'warn', texto: `${vencen.length === 1 ? '1 cheque vence' : `${vencen.length} cheques vencen`} en los próximos 7 días.`, monto: total(vencen), moneda: 'ARS', tab: 'cheques' });
  const s = pend.sercob;
  if (s?.noImputado) out.push({ tono: 'bad', texto: `SERCOB avisó que no imputó ${s.noImputado === 1 ? '1 cobro' : `${s.noImputado} cobros`}.`, monto: s.noImputadoMonto, moneda: 'ARS', tab: 'terceros' });
  if (s?.esperando) out.push({ tono: s.masViejoDias > 7 ? 'warn' : 'info', texto: `${s.esperando === 1 ? '1 cobro de SERCOB espera' : `${s.esperando} cobros de SERCOB esperan`} que confirme la imputación${s.masViejoDias != null ? ` (el más viejo, hace ${s.masViejoDias} ${s.masViejoDias === 1 ? 'día' : 'días'})` : ''}.`, monto: s.esperandoMonto, moneda: 'ARS', tab: 'terceros' });
  const m = pend.mastin;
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
