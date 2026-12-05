// Rendición de caja del Mostrador de Mar del Plata (05/12, Felipe: «Ezequiel arma a mano el Excel "Rendición de caja" y
// se lo manda a Juan, David y Karen: que la app lo haga sola»). Lógica pura (sin red): qué cajas son del Mostrador, cómo
// se arma la rendición del día con lo que ya guarda Cobros (cierres_caja con su conteo de billetes y el saldo del sistema
// de cada caja), el mail con el mismo formato del Excel y cuándo toca mandarlo.
// El envío (info@, aviso 'cierre-mostrador' de «Avisos por mail», días hábiles, pausa global) está en lib/cierre-mostrador.mjs.

export const CIERRE_MOSTRADOR_KEY = 'cierre-mostrador-mail';
/** Si nadie guardó el cierre, la rendición sale igual a esta hora argentina (con el saldo del sistema y «sin contar»). */
export const HORA_SIN_CIERRE = '17:30';
/** Billetes del Excel de Ezequiel, en ese orden. */
export const DENOMINACIONES_RENDICION = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20];
/** Renglones que el Excel trae (vacíos en el ejemplo): se dejan para completar a mano. */
export const RENGLONES_A_MANO = ['Cierre de caja nave', 'Cierre caja MP'];

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const plain = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Línea del Mostrador a la que pertenece una caja: 'imperpur', 'resinplast' o null (no es del Mostrador). */
export function lineaDeCaja(caja) {
  if (!caja || caja.activa === false || (caja.tipo && caja.tipo !== 'caja')) return null;
  const nombre = plain(caja.nombre);
  if (nombre.includes('imperpur')) return 'imperpur';
  // «Caja Resinplast MdP (pesos/dólares)» (CAJAS_MOSTRADOR) y cualquier otra caja de efectivo del Mostrador de MdP.
  if (nombre.includes('resinplast') || /\bmdp\b|mar del plata|mostrador/.test(nombre)) return 'resinplast';
  return null;
}
export const esCajaMostrador = (caja) => lineaDeCaja(caja) !== null;

const monedaDe = (caja) => (caja?.moneda === 'USD' ? 'USD' : 'ARS');

/** Une el detalle de billetes de varios cierres de la misma moneda (cierres_caja.billetes). */
function unirBilletes(lista, moneda) {
  const detalle = new Map();
  let monedas = 0;
  for (const b of lista) {
    if (!b || typeof b !== 'object' || !b.detalle || (b.moneda && (b.moneda === 'USD' ? 'USD' : 'ARS') !== moneda)) continue;
    for (const [valor, cantidad] of Object.entries(b.detalle)) {
      const v = Number(valor);
      const c = Math.max(0, Math.trunc(Number(cantidad) || 0));
      if (v > 0 && c > 0) detalle.set(v, (detalle.get(v) || 0) + c);
    }
    monedas = r2(monedas + (Number(b.monedas) > 0 ? Number(b.monedas) : 0));
  }
  return { detalle, monedas };
}

/** Filas de billetes: las del Excel siempre (en 0 si no hubo) y cualquier otra que se haya contado. */
function filasBilletes(detalle, base) {
  const valores = [...new Set([...base, ...detalle.keys()])].sort((a, b) => b - a);
  return valores.map((valor) => { const cantidad = detalle.get(valor) || 0; return { valor, cantidad, importe: r2(valor * cantidad) }; });
}

/**
 * Arma la rendición del día.
 * cajas: recibos.cajas (id, nombre, tipo, moneda, activa); saldos: saldos_cajas_al(fecha) (caja_id, apertura, entradas,
 * salidas, cierre); cierres: cierres_caja de ese día (caja_id, saldo_sistema, saldo_contado, diferencia, billetes, cerrado_por);
 * nombres: { [user_id]: 'Ezequiel' }.
 */
export function armarRendicion({ fecha, cajas = [], saldos = [], cierres = [], nombres = {} } = {}) {
  const mostrador = (cajas || []).filter(esCajaMostrador);
  const saldoDe = new Map((saldos || []).map((s) => [s.caja_id, s]));
  const cierreDe = new Map((cierres || []).map((c) => [c.caja_id, c]));
  const cajasInfo = mostrador.map((caja) => {
    const s = saldoDe.get(caja.id) || {};
    const c = cierreDe.get(caja.id) || null;
    const sistema = r2(c ? c.saldo_sistema : s.cierre);
    const movio = Math.abs(Number(s.entradas) || 0) > 0.004 || Math.abs(Number(s.salidas) || 0) > 0.004;
    return {
      id: caja.id, nombre: caja.nombre, linea: lineaDeCaja(caja), moneda: monedaDe(caja), sistema,
      cerrada: Boolean(c), contado: c ? r2(c.saldo_contado) : null, diferencia: c ? r2(c.diferencia) : null,
      billetes: c?.billetes || null, conDetalle: Boolean(c?.billetes?.detalle), cerradoPor: c?.cerrado_por || null,
      // Hay que cerrarla para que la rendición esté completa: las de pesos siempre; las de dólares si tienen plata o movimiento.
      requerida: monedaDe(caja) === 'ARS' || Math.abs(sistema) > 0.004 || movio,
    };
  });
  const bloque = (moneda) => {
    const lista = cajasInfo.filter((c) => c.moneda === moneda);
    const cerradas = lista.filter((c) => c.cerrada);
    const { detalle, monedas } = unirBilletes(cerradas.map((c) => c.billetes), moneda);
    const porLinea = (linea) => r2(lista.filter((c) => c.linea === linea).reduce((s, c) => s + c.sistema, 0));
    const totalSistema = r2(lista.reduce((s, c) => s + c.sistema, 0));
    const totalFisico = cerradas.length ? r2(cerradas.reduce((s, c) => s + (c.contado || 0), 0)) : null;
    return {
      moneda, cajas: lista,
      billetes: filasBilletes(detalle, moneda === 'ARS' ? DENOMINACIONES_RENDICION : []),
      monedas,
      sinDetalle: cerradas.filter((c) => !c.conDetalle).map((c) => c.nombre),
      resinplast: porLinea('resinplast'), imperpur: porLinea('imperpur'),
      hayImperpur: lista.some((c) => c.linea === 'imperpur'),
      totalSistema, totalFisico,
      diferencia: totalFisico === null ? null : r2(totalFisico - totalSistema),
    };
  };
  const pesos = bloque('ARS');
  const dolares = bloque('USD');
  const hayDolares = dolares.cajas.some((c) => c.cerrada || Math.abs(c.sistema) > 0.004);
  const faltan = cajasInfo.filter((c) => c.requerida && !c.cerrada).map((c) => c.nombre);
  const por = [...new Set(cajasInfo.filter((c) => c.cerradoPor).map((c) => nombres[c.cerradoPor] || '').filter(Boolean))];
  return {
    fecha, pesos, dolares: hayDolares ? dolares : null, faltan, por,
    hayCajas: cajasInfo.length > 0,
    cerradas: cajasInfo.filter((c) => c.cerrada).length,
    completa: cajasInfo.length > 0 && faltan.length === 0,
  };
}

export const fechaLarga = (fecha) => (/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || '')) ? `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(0, 4)}` : String(fecha || ''));
export const pesos = (n) => `$ ${r2(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const dolar = (n) => `US$ ${r2(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plata = (n, moneda) => (moneda === 'USD' ? dolar(n) : pesos(n));
const cantidad = (n) => Number(n || 0).toLocaleString('es-AR');

export function asuntoRendicion(fecha) { return `Rendición de caja Mostrador MdP · ${fechaLarga(fecha)}`; }

/** Mail HTML con el formato del Excel. Devuelve { subject, html }. */
export function mailRendicion(rend, { prueba = false } = {}) {
  const subject = `${prueba ? '[PRUEBA] ' : ''}${asuntoRendicion(rend.fecha)}`;
  const td = 'padding:5px 10px;border-bottom:1px solid #e5e5e5';
  const num = `${td};text-align:right;white-space:nowrap`;
  const th = 'padding:6px 10px;text-align:left;background:#242424;color:#fff';
  const sub = 'padding:8px 10px 4px;font-weight:bold;background:#f2f2f2';
  const rojo = (d) => (d !== null && Math.abs(d) >= 0.005 ? 'color:#c62828;font-weight:bold' : 'color:#1b5e20;font-weight:bold');
  const bloque = (b) => {
    const m = b.moneda;
    const filas = b.billetes.map((f) => `<tr><td style="${td}">${esc(plata(f.valor, m).replace(/,00$/, ''))}</td><td style="${num}">${cantidad(f.cantidad)}</td><td style="${num}">${f.cantidad ? esc(plata(f.importe, m)) : '—'}</td></tr>`).join('');
    const monedas = b.monedas > 0 ? `<tr><td style="${td}">Monedas</td><td style="${num}"></td><td style="${num}">${esc(plata(b.monedas, m))}</td></tr>` : '';
    const fisico = b.totalFisico === null ? '<i>sin contar</i>' : esc(plata(b.totalFisico, m));
    const sistema = m === 'ARS'
      ? `<tr><td style="${td}" colspan="2">Caja Resinplast</td><td style="${num}">${esc(plata(b.resinplast, m))}</td></tr>`
        + `<tr><td style="${td}" colspan="2">Caja Imperpur${b.hayImperpur ? '' : ' <span style="color:#888">(sin caja cargada)</span>'}</td><td style="${num}">${b.hayImperpur ? esc(plata(b.imperpur, m)) : '—'}</td></tr>`
      : b.cajas.map((c) => `<tr><td style="${td}" colspan="2">${esc(c.nombre)}</td><td style="${num}">${esc(plata(c.sistema, m))}</td></tr>`).join('');
    const dif = b.diferencia === null ? '<i>sin contar</i>' : esc(plata(b.diferencia, m));
    return `<table style="border-collapse:collapse;width:100%;max-width:520px;font-size:14px;margin:0 0 16px">`
      + `<tr><th style="${th}">Denominación</th><th style="${th};text-align:right">Cantidad</th><th style="${th};text-align:right">Importe</th></tr>`
      + filas + monedas
      + `<tr><td style="${td};font-weight:bold" colspan="2">Total físico</td><td style="${num};font-weight:bold">${fisico}</td></tr>`
      + `<tr><td style="${sub}" colspan="3">Sistema</td></tr>` + sistema
      + `<tr><td style="${td};font-weight:bold" colspan="2">Total sistema</td><td style="${num};font-weight:bold">${esc(plata(b.totalSistema, m))}</td></tr>`
      + `<tr><td style="${td};font-weight:bold" colspan="2">Diferencia físico vs sistema</td><td style="${num};${rojo(b.diferencia)}">${dif}</td></tr>`
      + (m === 'ARS' ? RENGLONES_A_MANO.map((r) => `<tr><td style="${td}" colspan="2">${esc(r)}</td><td style="${num};color:#888">—</td></tr>`).join('') : '')
      + '</table>';
  };
  const avisos = [];
  if (!rend.hayCajas) avisos.push('No hay cajas del Mostrador cargadas en Cobros → Cajas.');
  if (rend.faltan.length) avisos.push(`Sin cerrar: ${rend.faltan.join(', ')} (va el saldo del sistema).`);
  for (const b of [rend.pesos, rend.dolares].filter(Boolean)) if (b.sinDetalle.length) avisos.push(`${b.sinDetalle.join(', ')}: se cerró con el total, sin el detalle de billetes.`);
  const quien = rend.por.length ? `Cerró: <b>${esc(rend.por.join(', '))}</b>.` : (rend.cerradas ? 'Cerró: (sin nombre).' : 'Nadie guardó el cierre de caja hoy: sale con el saldo del sistema.');
  const html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#242424">'
    + (prueba ? '<p style="background:#fff3cd;padding:8px 10px;margin:0 0 12px"><b>PRUEBA</b>: este mail lo pidió un administrador; no le llegó a nadie más.</p>' : '')
    + `<h2 style="margin:0 0 4px">Rendición de caja · Mostrador Mar del Plata</h2>`
    + `<p style="margin:0 0 12px;color:#555">Fecha: <b>${esc(fechaLarga(rend.fecha))}</b> · ${quien}</p>`
    + (avisos.length ? `<ul style="margin:0 0 12px;padding-left:18px;color:#b45309">${avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : '')
    + '<h3 style="margin:8px 0 6px">Pesos</h3>' + bloque(rend.pesos)
    + (rend.dolares ? '<h3 style="margin:8px 0 6px">Dólares (aparte)</h3>' + bloque(rend.dolares) : '')
    + '<p style="margin-top:16px;font-size:12px;color:#888">Lo arma la app con el cierre de caja de Cobros (Mostrador MdP). Va también como Excel adjunto. Aviso automático desde info@.</p></div>';
  return { subject, html };
}

/** Filas para el Excel (mismo orden que el de Ezequiel). Cada fila: [A, B, C] y una marca de estilo. */
export function filasExcel(rend) {
  const filas = [];
  const add = (a, b = null, c = null, estilo = '') => filas.push({ celdas: [a, b, c], estilo });
  add('Rendición de caja · Mostrador Mar del Plata', null, null, 'titulo');
  add('Fecha', fechaLarga(rend.fecha));
  if (rend.por.length) add('Cerró', rend.por.join(', '));
  const bloque = (b, titulo) => {
    add('');
    add(titulo, null, null, 'seccion');
    add('Denominación', 'Cantidad', 'Importe', 'encabezado');
    for (const f of b.billetes) add(f.valor, f.cantidad, f.importe, 'plata');
    if (b.monedas > 0) add('Monedas', null, b.monedas, 'plata');
    add('Total físico', null, b.totalFisico, 'total');
    add('');
    add('Sistema', null, null, 'seccion');
    if (b.moneda === 'ARS') { add('Caja Resinplast', null, b.resinplast, 'plata'); add('Caja Imperpur', null, b.hayImperpur ? b.imperpur : null, 'plata'); } else for (const c of b.cajas) add(c.nombre, null, c.sistema, 'plata');
    add('Total sistema', null, b.totalSistema, 'total');
    add('');
    add('Diferencia físico vs sistema', null, b.diferencia, b.diferencia !== null && Math.abs(b.diferencia) >= 0.005 ? 'diferencia-mal' : 'diferencia');
    if (b.moneda === 'ARS') { add(''); for (const r of RENGLONES_A_MANO) add(r, null, null); }
  };
  bloque(rend.pesos, 'Pesos');
  if (rend.dolares) bloque(rend.dolares, 'Dólares');
  if (rend.faltan.length) { add(''); add('Sin cerrar', rend.faltan.join(', ')); }
  return filas;
}

export const nombreArchivo = (fecha) => `Rendicion de caja Mostrador MdP ${fechaLarga(fecha).replace(/\//g, '-')}.xlsx`;

/** Minutos del día en hora argentina (UTC-3). */
export const minutosAR = (now = Date.now()) => { const d = new Date(Number(now) - 3 * 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const aMinutos = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return (h || 0) * 60 + (m || 0); };

/**
 * ¿Sale hoy la rendición? Puro.
 * motivoNoHabil: null si hoy es hábil; pausa: lo automático en pausa; yaSalio: ya salió hoy; activo: el aviso está prendido;
 * completa: todas las cajas del Mostrador que hacen falta están cerradas.
 * Sale apenas está completa, o a las 17:30 con lo que haya. Devuelve { mandar, motivo }.
 */
export function debeMandar({ activo = true, motivoNoHabil = null, pausa = false, yaSalio = false, completa = false, hayCajas = true, now = Date.now(), hora = HORA_SIN_CIERRE } = {}) {
  if (!activo) return { mandar: false, motivo: 'apagado' };
  if (motivoNoHabil) return { mandar: false, motivo: `día no hábil (${motivoNoHabil})` };
  if (pausa) return { mandar: false, motivo: 'lo automático está en pausa' };
  if (yaSalio) return { mandar: false, motivo: 'ya salió hoy' };
  if (!hayCajas) return { mandar: false, motivo: 'no hay cajas del Mostrador' };
  if (completa) return { mandar: true, motivo: 'cierre guardado' };
  if (minutosAR(now) >= aMinutos(hora)) return { mandar: true, motivo: `son las ${hora} y no está todo cerrado` };
  return { mandar: false, motivo: 'todavía no' };
}
