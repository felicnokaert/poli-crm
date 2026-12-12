// 9/12 (Felipe): remito y «cuenta de venta y líquido producto» (LP) de MAS TIN armados solos desde la factura 0003 de
// Nicolás, en vez de copiarlos a mano de la factura a la planilla «Remitos 1101-1600». Lógica pura (datos → documento);
// el PDF lo dibuja src/mastin-docs-pdf.mjs.
// 9/12 (tarde): los dos formularios vienen IMPRESOS por la imprenta (encabezado y CAI al pie), así que por defecto el PDF
// lleva solo los datos para imprimir encima. Ya no se sube una imagen del CAI: cada talonario guarda su CAI, vencimiento,
// rango y último número (TALONARIOS, editables por administradores en crm_system_status 'mastin-docs').
import { codigoDe, productoDe, rendicionDe } from './mastin-pedidos.mjs';
import { esRemitoAnulado } from './mastin-anular.mjs';

// Datos de los talonarios impresos (fotos de Felipe, 9/12).
export const TALONARIOS = {
  remito: { cai: '52275219380753', vence: '2027-07-08', desde: '0002-00001101', hasta: '0002-00001600', impreso: '07/2026' },
  lp: { cai: '52295219506755', vence: '2027-07-16', desde: '0002-00001101', hasta: '0002-00001350', impreso: '07/2026' },
};
// Aviso: menos de 60 días para vencer o menos de 30 números → media; 15 días o 10 números → alta.
export const AVISO_DIAS = 60;
export const AVISO_NUMEROS = 30;
export const ALTA_DIAS = 15;
export const ALTA_NUMEROS = 10;
const numeroDe = (t) => { const m = String(t || '').match(/(\d{1,8})$/); return m ? Number(m[1]) : null; };

/** Talonario del tipo: lo de fábrica + lo que cargó un administrador + el último número usado. */
export function talonarioDe(docs = {}, tipo = 'remito') {
  const guardado = docs?.[tipo] || {};
  return { tipo, ...TALONARIOS[tipo], ...(guardado.talonario || {}), ultimo: guardado.ultimo || '', ajuste: { x: 0, y: 0, ...(guardado.talonario?.ajuste || {}) } };
}

/** ¿Cómo está el talonario? { nivel: 'ok'|'media'|'alta'|'vencido', dias, quedan, texto }. */
export function estadoTalonario(t = {}, hoy = new Date().toISOString().slice(0, 10)) {
  const tipoTxt = t.tipo === 'lp' ? 'las LP' : 'los remitos';
  const hasta = numeroDe(t.hasta);
  const ultimo = numeroDe(t.ultimo) ?? ((numeroDe(t.desde) ?? 1) - 1);
  const quedan = hasta == null ? null : Math.max(0, hasta - ultimo);
  const dias = t.vence ? Math.round((Date.parse(t.vence) - Date.parse(hoy)) / 86400000) : null;
  let nivel = 'ok';
  const partes = [];
  if (dias == null) { nivel = 'media'; partes.push(`falta cargar el vencimiento del CAI de ${tipoTxt}`); }
  else if (dias < 0) { nivel = 'vencido'; partes.push(`el CAI de ${tipoTxt} venció el ${fechaLarga(t.vence)}`); }
  else if (dias <= ALTA_DIAS) { nivel = 'alta'; partes.push(`el CAI de ${tipoTxt} vence en ${dias} día${dias === 1 ? '' : 's'} (${fechaLarga(t.vence)})`); }
  else if (dias < AVISO_DIAS) { nivel = 'media'; partes.push(`el CAI de ${tipoTxt} vence en ${dias} días (${fechaLarga(t.vence)})`); }
  if (quedan != null) {
    if (quedan === 0) { nivel = nivel === 'vencido' ? nivel : 'vencido'; partes.push(`no quedan números del talonario de ${tipoTxt}`); }
    else if (quedan <= ALTA_NUMEROS) { if (nivel !== 'vencido') nivel = 'alta'; partes.push(`quedan ${quedan} números del talonario de ${tipoTxt}`); }
    else if (quedan < AVISO_NUMEROS) { if (nivel === 'ok') nivel = 'media'; partes.push(`quedan ${quedan} números del talonario de ${tipoTxt}`); }
  }
  const texto = partes.length ? `${partes.join(' y ')}: pedile el talonario nuevo a la imprenta.` : '';
  return { nivel, dias, quedan, texto: texto ? texto[0].toUpperCase() + texto.slice(1) : '' };
}

/** ¿El número entra en el rango impreso del talonario? Devuelve '' o el aviso. */
export function numeroFueraDeRango(numero = '', t = {}) {
  const n = numeroDe(numero);
  const desde = numeroDe(t.desde);
  const hasta = numeroDe(t.hasta);
  if (n == null || desde == null || hasta == null) return '';
  if (n < desde || n > hasta) return `El número ${numero} no está en el talonario impreso (del ${t.desde} al ${t.hasta}).`;
  return '';
}

/** Valida lo que carga un administrador del talonario. Devuelve { talonario } o { error }. */
export function limpiarTalonario(body = {}) {
  const cai = String(body.cai ?? '').replace(/\D/g, '');
  if (cai && cai.length !== 14) return { error: 'El CAI tiene 14 números.' };
  const vence = String(body.vence ?? '');
  if (vence && !/^\d{4}-\d{2}-\d{2}$/.test(vence)) return { error: 'La fecha de vencimiento no es válida.' };
  const num = (v) => String(v ?? '').trim();
  const desde = num(body.desde); const hasta = num(body.hasta);
  for (const x of [desde, hasta]) if (x && !/^\d{4}-\d{8}$/.test(x)) return { error: 'Los números van como 0002-00001101.' };
  if (desde && hasta && numeroDe(desde) > numeroDe(hasta)) return { error: '«Desde» no puede ser mayor que «hasta».' };
  const ax = Number(body.ajuste?.x) || 0; const ay = Number(body.ajuste?.y) || 0;
  if (Math.abs(ax) > 30 || Math.abs(ay) > 30) return { error: 'El ajuste de impresión va de −30 a 30 mm.' };
  return { talonario: { cai, vence, desde, hasta, impreso: num(body.impreso).slice(0, 20), ajuste: { x: ax, y: ay } } };
}
const fechaLarga = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
export const caiTexto = (t = {}) => [t.cai && `C.A.I. N° ${t.cai}`, t.vence && `Fecha de vto.: ${fechaLarga(t.vence)}`, t.desde && t.hasta && `Numeración del ${t.desde} al ${t.hasta}`, t.impreso && `Fecha de impresión: ${t.impreso}`].filter(Boolean).join(' · ');

export const EMISOR = {
  razon: 'POLIOCHO ARG S.A.',
  domicilio: 'Av. Jorge Newbery 4555 Lote 51',
  localidad: '7600 Mar del Plata, Buenos Aires',
  iva: 'IVA RESPONSABLE INSCRIPTO',
  cuit: '30718361865',
  iibb: '30718361865',
  inicio: '01/2024',
};
export const MASTIN = { razon: 'MAS-TIN S.A.', domicilio: 'Calle 24 n° 2890', localidad: 'Berazategui, CP 1884', provincia: 'Buenos Aires', cuit: '30549216109', iva: 'R. Inscripto' };
export const LEYENDA = 'FACTURA POR CUENTA Y ORDEN DE MAS-TIN CUIT 30-54921610-9.-';

// Precio de rendición a MAS TIN por kilo (USD, sin IVA): pestaña «Precios» de la planilla «LP 1101-1350» de Juan Manuel
// (Drive, 9/12). Se puede cambiar por producto desde la pantalla (opciones.precios).
export const RENDICION = { 'IF-1517': 3.8, 'PF-426': 3, 'SP-618': 3.8, ISOPMTAM: 3.4, '770IR': 3.8, '616SPB': 4, IMPRIMANTEW: 7.2, '773IR': 3.45, '500PABL': 7.2, '500PAGR': 7.2 };
export const LP_MAX_CLIENTES = 5; // Felipe: una LP lleva de 1 a 5 pedidos
export const REMITO_MAX_FACTURAS = 3; // la planilla de remitos tiene 3 bloques (FC/COT) por remito

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const cuitTexto = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : String(c || ''); };
export const fechaCorta = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : ''; };
const CONDICION_IVA = { RI: 'Responsable Inscripto', MO: 'Monotributo', CF: 'Consumidor Final', EX: 'Exento' };

/** Renglones de producto de la factura (sin impuestos internos ni fletes), por código, con kilos y neto en USD. */
export function renglonesFactura(items = []) {
  const por = new Map();
  for (const it of items || []) {
    const codigo = codigoDe(it);
    if (!codigo || /^(IMP|FLETE|AJUSTE|CHEQUE|CHQ|DIFCAM)/.test(codigo)) continue;
    const signo = Number(it.signo) || 1;
    const prev = por.get(codigo) || { codigo, descripcion: productoDe(codigo)?.nombre || String(it.nombre || codigo), cantidad: 0, neto: 0 };
    prev.cantidad += (Number(it.cantidad) || 0) * signo;
    prev.neto += (Number(it.neto) || 0) * signo;
    por.set(codigo, prev);
  }
  return [...por.values()].filter((r) => r.cantidad > 0).map((r) => ({ ...r, cantidad: r2(r.cantidad), neto: r2(r.neto), precio: r.cantidad ? r2(r.neto / r.cantidad) : 0 }));
}

/**
 * Remito «por cuenta y orden de MAS-TIN» desde 1 a 3 comprobantes 0003 (FC o COT) del mismo cliente, como los 3 bloques
 * de la planilla «Remitos 1101-1600». facturas: [{ numero, fecha, cliente, neto, tc, items }]; cliente: ficha de
 * contabilium_clientes ({ cuit, ciudad, provincia, telefono, raw }); opciones: { numero, fecha, transporte,
 * condicionVenta, tcs }. VPS = neto (sin IVA) × dólar de cada comprobante en Contabilium, como la planilla (o el T.C.
 * escrito a mano en opciones.tcs). Devuelve { doc, avisos }.
 */
export function remitoDesdeFacturas(facturas = [], cliente = {}, opciones = {}) {
  const lista = (Array.isArray(facturas) ? facturas : [facturas]).filter(Boolean);
  const raw = cliente?.raw || {};
  const avisos = [];
  if (!lista.length) avisos.push('Elegí al menos una factura.');
  if (lista.length > REMITO_MAX_FACTURAS) avisos.push(`Un remito lleva hasta ${REMITO_MAX_FACTURAS} comprobantes.`);
  const nombres = new Set(lista.map((f) => String(f.cliente || '').trim().toUpperCase()).filter(Boolean));
  if (nombres.size > 1) avisos.push('Las facturas son de clientes distintos: un remito es para un solo cliente.');
  const completos = renglonesFactura(lista.flatMap((f) => f.items || []));
  // 10/12: entrega parcial (remitos 1446 y 1447 reales: una factura despachada en dos veces). opciones.kilos = { código: kg }
  // (tope: lo que queda de la factura, opciones.restante). El VPS es la parte proporcional a los kilos de cada producto.
  const tope = (r) => Math.max(0, Number(opciones.restante ? (opciones.restante[r.codigo] ?? 0) : r.cantidad));
  const usar = (r) => {
    if (!opciones.kilos) return opciones.restante ? tope(r) : r.cantidad;
    const pedido = Number(opciones.kilos[r.codigo]);
    return r2(Math.min(tope(r), Math.max(0, Number.isFinite(pedido) ? pedido : tope(r))));
  };
  const proporcion = new Map(completos.map((r) => [r.codigo, r.cantidad ? usar(r) / r.cantidad : 0]));
  const renglones = completos.map((r) => ({ ...r, cantidad: usar(r) })).filter((r) => r.cantidad > 0);
  const parcial = completos.some((r) => usar(r) < r.cantidad - 0.001);
  if (lista.length && !completos.length) avisos.push('Las facturas no tienen productos.');
  else if (lista.length && !renglones.length) avisos.push('No quedan kilos para remitir.');
  if (parcial) avisos.push('Entrega parcial: el VPS es la parte proporcional a los kilos que salen en este remito.');
  if (!opciones.numero) avisos.push('Falta el número de remito (talonario 0002).');
  if (!opciones.transporte) avisos.push('Falta el transporte.');
  // 11/12 (remito 1472 de Bruno Gentili): el T.C. del VPS es el dólar de la factura en Contabilium, como dice el instructivo
  // de la planilla («Poner TC … de Contabilium»). Se puede escribir otro a mano por factura (opciones.tcs[número]).
  const tcs = opciones.tcs || {};
  const tcDe = (f) => (Number(tcs[f.numero]) > 0 ? Number(tcs[f.numero]) : Number(f.tc) || 0);
  const sinTc = lista.filter((f) => !(tcDe(f) > 0));
  if (sinTc.length) avisos.push(`Sin dólar en ${sinTc.map((f) => f.numero).join(', ')}: el VPS queda incompleto.`);
  for (const f of lista) {
    const manual = Number(tcs[f.numero]);
    if (manual > 0 && Number(f.tc) > 0 && Math.abs(manual - Number(f.tc)) >= 0.005) avisos.push(`VPS de la ${f.numero} con T.C. ${manual} escrito a mano (la factura en Contabilium dice ${Number(f.tc)}).`);
  }
  const netoDe = (f) => {
    if (!parcial) return Number(f.neto) || 0;
    return renglonesFactura(f.items || []).reduce((s, r) => s + r.neto * (proporcion.get(r.codigo) ?? 1), 0);
  };
  const vpsDe = (f) => netoDe(f) * tcDe(f);
  const vpsDetalle = lista.map((f) => ({ factura: f.numero, neto: r2(netoDe(f)), tc: tcDe(f), tcFactura: Number(f.tc) || 0, manual: Number(tcs[f.numero]) > 0, vps: tcDe(f) ? r2(vpsDe(f)) : null }));
  const ciudad = String(cliente?.ciudad || '').toUpperCase() === 'SIN IDENTIFICAR' ? '' : (cliente?.ciudad || '');
  const primera = lista[0] || {};
  return {
    avisos,
    doc: {
      tipo: 'remito',
      numero: opciones.numero || '',
      fecha: fechaCorta(opciones.fecha || primera.fecha),
      factura: lista.map((f) => f.numero).filter(Boolean).join(' / '),
      razon: primera.cliente || cliente?.razon_social || '',
      domicilio: raw.Domicilio || '',
      cp: raw.Cp || raw.CodigoPostal || '',
      telefono: cliente?.telefono || raw.Telefono || '',
      ubicacion: [ciudad, cliente?.provincia].filter(Boolean).join(', '),
      condicionVenta: opciones.condicionVenta || 'Cuenta corriente',
      cuit: cuitTexto(cliente?.cuit),
      condicionIva: CONDICION_IVA[raw.CondicionIva] || raw.CondicionIva || '',
      renglones: renglones.map((r) => ({ cantidad: r.cantidad, codigo: r.codigo, descripcion: r.descripcion })),
      cantidadTotal: r2(renglones.reduce((s, r) => s + r.cantidad, 0)),
      vps: lista.length && !sinTc.length ? r2(lista.reduce((s, f) => s + vpsDe(f), 0)) : null,
      vpsDetalle,
      transporte: opciones.transporte || '',
      leyenda: LEYENDA,
      ...(parcial ? { parcial: true } : {}),
    },
  };
}

/** Compatibilidad: una sola factura (sus renglones aparte). */
export function remitoDesdeFactura(factura = {}, items = [], cliente = {}, opciones = {}) {
  return remitoDesdeFacturas([{ ...factura, items, neto: factura.neto ?? (Number(factura.total) || 0) / 1.21 }], cliente, opciones);
}

/** Próximo número del talonario (0002-00001461 → 0002-00001462). */
export function siguienteNumero(ultimo = '', punto = '0002') {
  const m = String(ultimo || '').match(/(\d{1,5})-(\d{1,8})$/) || String(ultimo || '').match(/(\d{1,8})$/);
  if (!m) return '';
  const n = Number(m[2] ?? m[1]) + 1;
  const pv = m[2] ? m[1].padStart(4, '0') : punto;
  return `${pv}-${String(n).padStart(8, '0')}`;
}

/**
 * 11/12 (Felipe: «que Nahuel y Juan Manuel puedan editar el número, por si hicieron uno a mano, y que después siga
 * correlativa»). Números ya usados del talonario: el último guardado y los remitos/LP que figuran en la app.
 * tipo 'remito': remitos [{ numero }] (mastin_remitos, también los ANULADOS: un número anulado no se vuelve a usar);
 * tipo 'lp': docs.lps.
 */
export function numerosUsados(tipo = 'remito', { docs = {}, remitos = [] } = {}) {
  const lista = tipo === 'lp' ? (docs?.lps || []).map((l) => l.numero) : (remitos || []).map((r) => r.numero);
  return [...new Set([docs?.[tipo]?.ultimo, ...lista].map((n) => String(n || '').trim()).filter((n) => /^\d{4}-\d{8}$/.test(n)))];
}

/** Próximo número sugerido: el MAYOR usado + 1 (no solo el último guardado), nunca antes del «desde» del talonario. */
export function proximoNumero(talonario = {}, usados = []) {
  const desde = numeroDe(talonario.desde);
  const pv = String(talonario.desde || talonario.ultimo || '0002').match(/^(\d{4})-/)?.[1] || '0002';
  const propios = [talonario.ultimo, ...(usados || [])].filter((n) => String(n || '').startsWith(`${pv}-`));
  const mayor = Math.max(0, ...propios.map(numeroDe).filter((n) => n != null));
  const n = Math.max(mayor + 1, desde ?? 1);
  return `${pv}-${String(n).padStart(8, '0')}`;
}

/** Aviso del número escrito: ya usado, fuera del talonario o salteado hacia atrás. '' si está bien. */
export function avisoNumero(numero = '', { usados = [], talonario = {}, tipo = 'remito' } = {}) {
  const n = String(numero || '').trim();
  if (!n) return '';
  if (!/^\d{4}-\d{8}$/.test(n)) return 'Poné el número como 0002-00001461.';
  const que = tipo === 'lp' ? 'LP' : 'remito';
  if ((usados || []).includes(n)) return `El ${que} ${n} ya se usó: elegí otro número.`;
  const rango = numeroFueraDeRango(n, talonario);
  if (rango) return rango;
  const sugerido = proximoNumero(talonario, usados);
  if (numeroDe(n) < numeroDe(sugerido)) return `Es anterior al último usado (sigue el ${sugerido}): usalo solo si ese número quedó sin usar.`;
  if (numeroDe(n) > numeroDe(sugerido)) return `Saltea números (seguía el ${sugerido}). Si hicieron remitos a mano, está bien: la app sigue desde el más alto.`.replace('remitos', tipo === 'lp' ? 'LP' : 'remitos');
  return '';
}

/**
 * 9/12 (Felipe): las LP de MAS TIN van al dólar DIVISA vendedor del Banco Nación (al que le pagamos), no al billete
 * (al que vendemos, que es el de la factura de Contabilium). divisas: filas del historial [{ fecha, venta }] (fuente
 * BNA_DIVISA). Devuelve el del día de la factura o, si ese día no está guardado, el anterior guardado (hasta 10 días
 * antes) avisándolo; null si no hay ninguno: nunca se inventa.
 */
export function divisaDelDia(fecha = '', divisas = []) {
  const dia = String(fecha || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null;
  const limite = new Date(Date.parse(`${dia}T12:00:00Z`) - 10 * 86400000).toISOString().slice(0, 10);
  const fila = (divisas || [])
    .map((x) => ({ fecha: String(x?.fecha || '').slice(0, 10), rate: Number(x?.venta ?? x?.rate) }))
    .filter((x) => x.rate > 0 && x.fecha <= dia && x.fecha >= limite)
    .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
  return fila ? { rate: fila.rate, fecha: fila.fecha, exacto: fila.fecha === dia } : null;
}

/** «Divisa BNA del 03/12» (o «… del 02/12, el día anterior guardado»). */
export function textoDivisa(d = null, diaFactura = '') {
  if (!d) return '';
  const corta = (iso) => { const m = String(iso).match(/^\d{4}-(\d{2})-(\d{2})/); return m ? `${m[2]}/${m[1]}` : ''; };
  return d.exacto ? `Divisa BNA del ${corta(d.fecha)}` : `Divisa BNA del ${corta(d.fecha)} (no hay dato del ${corta(diaFactura)}: se usa el anterior guardado)`;
}

/**
 * LP: una o varias facturas 0003 rendidas a MAS TIN. Por renglón: venta (precio de la factura) − rendición = comisión.
 * facturas: [{ numero, fecha, cliente, cuit, tc, items }]. Totales en USD y en pesos. T.C. de cada factura: el que se
 * escribió a mano (opciones.tcs) o el dólar divisa BNA del día de la factura (opciones.divisas). El tc de la factura de
 * Contabilium es billete: queda solo como referencia (tcFactura), no se usa.
 */
export function lpDesdeFacturas(facturas = [], opciones = {}) {
  const precios = { ...RENDICION, ...(opciones.precios || {}) };
  const avisos = [];
  const clientes = new Set((facturas || []).map((f) => String(f.cuit || f.cliente || '').trim()).filter(Boolean));
  if (clientes.size > LP_MAX_CLIENTES) avisos.push(`Una LP lleva hasta ${LP_MAX_CLIENTES} clientes.`);
  const bloques = [];
  const tot = { ventaUsd: 0, comisionUsd: 0, netoUsd: 0, ventaArs: 0, comisionArs: 0, netoArs: 0 };
  const tcs = opciones.tcs || {};
  const pu = opciones.pu || {};
  for (const f of facturas || []) {
    const divisa = divisaDelDia(f.fecha, opciones.divisas);
    const manual = Number(tcs[f.numero]) > 0 ? Number(tcs[f.numero]) : 0;
    const tc = manual || divisa?.rate || 0;
    const tcFuente = manual ? 'manual' : divisa ? 'divisa' : '';
    if (!tc) avisos.push(`Falta el dólar divisa BNA del ${fechaCorta(f.fecha) || 'día'} para la factura ${f.numero}: escribilo a mano (no se pasa a pesos).`);
    else if (tcFuente === 'divisa' && !divisa.exacto) avisos.push(`Factura ${f.numero}: ${textoDivisa(divisa, f.fecha)}.`);
    const filas = renglonesFactura(f.items).map((r) => {
      const propio = Number(pu[`${f.numero}|${r.codigo}`]);
      const rend = propio > 0 ? propio : precios[r.codigo];
      if (rend == null) avisos.push(`Sin precio de rendición para ${r.descripcion} (${r.codigo}).`);
      const neto = rend == null ? null : r2(r.cantidad * rend);
      return { fecha: fechaCorta(f.fecha), codigo: r.codigo, descripcion: r.descripcion, cantidad: r.cantidad, precio: r.precio, venta: r.neto, rendicion: rend ?? null, neto, comision: neto == null ? null : r2(r.neto - neto) };
    });
    const venta = r2(filas.reduce((s, x) => s + x.venta, 0));
    const neto = r2(filas.reduce((s, x) => s + (x.neto ?? 0), 0));
    const comision = r2(venta - neto);
    tot.ventaUsd += venta; tot.netoUsd += neto; tot.comisionUsd += comision;
    if (tc) { tot.ventaArs += venta * tc; tot.netoArs += neto * tc; tot.comisionArs += comision * tc; }
    bloques.push({ factura: f.numero, fecha: fechaCorta(f.fecha), cliente: f.cliente, cuit: cuitTexto(f.cuit), tc, tcFuente, tcDivisa: divisa?.rate ?? null, tcDivisaFecha: divisa?.fecha || '', tcDivisaTexto: textoDivisa(divisa, f.fecha), tcFactura: Number(f.tc) || 0, filas, venta, neto, comision, ventaArs: tc ? r2(venta * tc) : null, netoArs: tc ? r2(neto * tc) : null, comisionArs: tc ? r2(comision * tc) : null });
  }
  const conIva = (n) => ({ sub: r2(n), iva: r2(n * 0.21), total: r2(n * 1.21) });
  return {
    avisos: [...new Set(avisos)],
    doc: {
      tipo: 'lp',
      numero: opciones.numero || '',
      fecha: fechaCorta(opciones.fecha || facturas[0]?.fecha),
      para: MASTIN,
      bloques,
      totales: {
        venta: { usd: conIva(tot.ventaUsd), ars: conIva(tot.ventaArs) },
        comision: { usd: conIva(tot.comisionUsd), ars: conIva(tot.comisionArs) },
        neto: { usd: conIva(tot.netoUsd), ars: conIva(tot.netoArs) },
      },
    },
  };
}

/**
 * Control de la LP contra la factura y la lista de precios de rendición, como el bloque «CONTROL LP» (columnas N–V) de
 * la planilla de Juan Manuel: por producto Descrip · Cant. · Precio venta · Importe venta · P.U. Liq. · Importe neto ·
 * T.C., cada uno OK o DIF. Las cuentas de la factura salen de sus renglones (sin impuesto interno). P.U. Liq. se compara
 * con la lista (pestaña «Precios»); T.C., con el dólar DIVISA BNA del día de la factura (9/12: antes contra el de la
 * factura de Contabilium, que es billete y siempre daba DIF).
 */
export function controlLp(doc = {}, facturas = [], lista = {}) {
  const porFactura = new Map((facturas || []).map((f) => [f.numero, f]));
  const igual = (a, b) => a != null && b != null && Math.abs(Number(a) - Number(b)) < 0.005;
  const bloques = (doc.bloques || []).map((b) => {
    const f = porFactura.get(b.factura) || {};
    const fac = new Map(renglonesFactura(f.items || []).map((r) => [r.codigo, r]));
    const filas = b.filas.map((x) => {
      const r = fac.get(x.codigo);
      const precioLista = lista[x.codigo];
      const chk = {
        descrip: r ? 'OK' : 'DIF',
        cant: r && igual(r.cantidad, x.cantidad) ? 'OK' : 'DIF',
        precio: r && igual(r.precio, x.precio) ? 'OK' : 'DIF',
        importe: r && igual(r.neto, x.venta) ? 'OK' : 'DIF',
        pu: precioLista != null && igual(precioLista, x.rendicion) ? 'OK' : 'DIF',
        neto: x.neto != null && x.comision != null && igual(x.venta - x.comision - x.neto, 0) ? 'OK' : 'DIF',
        tc: b.tcDivisa != null && igual(b.tc, b.tcDivisa) ? 'OK' : 'DIF',
      };
      const notas = [];
      if (chk.pu === 'DIF') notas.push(precioLista == null ? `${x.codigo} no tiene precio de rendición en la lista` : `${x.codigo}: P.U. Liq. ${x.rendicion ?? '—'} y la lista dice ${precioLista}`);
      if (chk.tc === 'DIF') notas.push(b.tcDivisa == null ? `no hay dólar divisa BNA guardado del ${b.fecha || 'día'} para controlar el T.C. ${b.tc || '—'}` : `T.C. ${b.tc || '—'} y el dólar divisa BNA del ${fechaCorta(b.tcDivisaFecha)} es ${b.tcDivisa}`);
      return { codigo: x.codigo, descripcion: x.descripcion, ...chk, ok: Object.values(chk).every((v) => v === 'OK'), notas };
    });
    // Productos de la factura que no están en la LP (no debería pasar, pero la planilla lo controla).
    for (const [codigo, r] of fac) if (!b.filas.some((x) => x.codigo === codigo)) filas.push({ codigo, descripcion: r.descripcion, descrip: 'DIF', cant: 'DIF', precio: 'DIF', importe: 'DIF', pu: 'DIF', neto: 'DIF', tc: 'DIF', ok: false, notas: [`${codigo} está en la factura y no en la LP`] });
    return { factura: b.factura, cliente: b.cliente, filas, ok: filas.every((x) => x.ok) };
  });
  const difs = bloques.flatMap((b) => b.filas.flatMap((x) => x.notas.map((n) => `${b.cliente}: ${n}`)));
  return { bloques, ok: bloques.every((b) => b.ok), difs: [...new Set(difs)] };
}

/** Lista de precios de rendición (pestaña «Precios» de la planilla): fábrica + productos de MAS TIN + lo cambiado. */
export function listaRendicion(docs = {}, productosCfg = null) {
  return { ...RENDICION, ...rendicionDe(productosCfg), ...(docs?.lp?.precios || {}) };
}

/** LP lista para mostrar: documento + control OK/DIF. opciones: { numero, fecha, tcs, pu, lista, divisas }. */
export function armarLp(facturas = [], opciones = {}) {
  const lista = opciones.lista || RENDICION;
  const { doc, avisos } = lpDesdeFacturas(facturas, { ...opciones, precios: lista });
  return { doc, avisos, control: controlLp(doc, facturas, lista), lista };
}

/** Facturas 0003 que todavía no están en ninguna LP (docs.lps: [{ numero, facturas: [{ id, numero }] }]). */
export function facturasSinLp(facturas = [], lps = [], docs = {}) {
  const usadas = new Set((lps || []).flatMap((l) => (l.facturas || []).map((f) => String(f.id ?? f.numero))));
  return (facturas || []).filter((f) => !usadas.has(String(f.id)) && !usadas.has(String(f.numero)) && !hechoEnPapel(docs, 'lp', f.numero));
}

/**
 * 10/12: facturas 0003 anuladas por completo con una nota de crédito (raw.IdComprobanteAsociado, que la carga trae como
 * «asoc»). Caso real: el remito 1453 de Inger junta FC 1864 + NC 206 (anula la 1864) + NC 207 + FC 1866 (refacturación).
 * Una factura anulada no se remite ni va a una LP. Si las NC no llegan al 99 % del neto (ajuste de precio), no cuenta.
 */
export function facturasAnuladas(facturas = [], ncs = []) {
  const suma = new Map();
  for (const n of ncs || []) {
    const asoc = String(n.asoc ?? '').trim();
    if (!asoc || asoc === '0') continue;
    suma.set(asoc, (suma.get(asoc) || 0) + Math.abs(Number(n.neto) || 0));
  }
  return new Set((facturas || []).filter((f) => {
    const neto = Math.abs(Number(f.neto) || 0);
    return neto > 0 && (suma.get(String(f.id)) || 0) >= neto * 0.99;
  }).map((f) => String(f.id)));
}

export const sinAnuladas = (facturas = [], ncs = []) => { const fuera = facturasAnuladas(facturas, ncs); return (facturas || []).filter((f) => !fuera.has(String(f.id))); };

/**
 * 10/12: remitos y LP que se hicieron a mano en la planilla (antes de usar la app o por fuera). docs[tipo].papel = lista
 * de números de factura marcados «Ya lo hice a mano»; docs[tipo].papelHasta = corte (todas las facturas hasta ese
 * número ya están hechas en papel). Los números 0003-######## se comparan como texto (tienen ceros adelante).
 */
/**
 * 12/12 (Felipe: «las COT llevan remito porque se mueve stock»): las COT 0003 de productos también se remiten, pero NO van
 * a la LP. En la planilla «Remitos 1101-1600» la última COT remitida en papel es la 948 (remito 1470).
 */
export const COT_REMITO_PAPEL_HASTA = '0003-00000948';

/** Número con que una COT aparece en remitos: «COT 0003-00000945» (no se confunde con la FC del mismo número). */
export const numeroComprobante = (c = {}) => (/^COT/i.test(String(c.tipo || '')) && !/^COT /.test(String(c.numero || '')) ? `COT ${c.numero}` : String(c.numero || ''));

/** COT que no es venta de productos (ajuste, flete, cheque rechazado): no lleva remito. */
export const cotSinProductos = (c = {}) => /^COT/i.test(String(c.tipo || '')) && !renglonesFactura(c.items || []).length;

export function hechoEnPapel(docs = {}, tipo = 'remito', numero = '') {
  const n = String(numero || '');
  if (!n) return false;
  const t = docs?.[tipo] || {};
  if (Array.isArray(t.papel) && t.papel.includes(n)) return true;
  // 12/12: las COT van como «COT 0003-…»; su corte es aparte (las COT llevan otra numeración que las facturas).
  const cot = n.match(/^COT (\d{4}-\d{8})$/);
  if (cot) {
    const hasta = String(t.papelHastaCot || (tipo === 'remito' ? COT_REMITO_PAPEL_HASTA : '')).replace(/^COT /, '');
    return /^\d{4}-\d{8}$/.test(hasta) && cot[1].slice(0, 4) === hasta.slice(0, 4) && cot[1] <= hasta;
  }
  return Boolean(t.papelHasta) && /^\d{4}-\d{8}$/.test(n) && n.slice(0, 4) === String(t.papelHasta).slice(0, 4) && n <= t.papelHasta;
}

/**
 * Remito de UN pedido de MAS TIN (Felipe 9/12: «un remito por cada pedido, es para el despacho»). Si el pedido ya tiene
 * su factura 0003, los kilos y el VPS salen de la factura (remitoDesdeFacturas); si no, de lo pedido (sin VPS).
 * pedido: fila de mastin_pedidos; factura: { numero, fecha, cliente, neto, tc, items } o null.
 */
export function remitoDesdePedido(pedido = {}, factura = null, cliente = {}, opciones = {}) {
  const transporte = opciones.transporte ?? (pedido.entrega === 'retira' ? 'Retira el cliente' : pedido.expreso || '');
  if (factura?.items?.length) {
    const r = remitoDesdeFacturas([{ ...factura, cliente: factura.cliente || pedido.cliente_nombre }], cliente, { ...opciones, transporte });
    return { ...r, doc: { ...r.doc, pedido: pedido.numero ?? null } };
  }
  const renglones = (pedido.renglones || []).map((x) => ({ cantidad: Number(x.kg) || 0, codigo: x.codigo, descripcion: x.nombre || x.codigo })).filter((x) => x.cantidad > 0);
  const avisos = [];
  if (!renglones.length) avisos.push('El pedido no tiene productos.');
  if (!opciones.numero) avisos.push('Falta el número de remito (talonario 0002).');
  if (!transporte) avisos.push('Falta el transporte.');
  avisos.push('Todavía no está la factura 0003: los kilos salen del pedido y el VPS queda vacío.');
  const raw = cliente?.raw || {};
  const ciudad = String(cliente?.ciudad || '').toUpperCase() === 'SIN IDENTIFICAR' ? '' : (cliente?.ciudad || '');
  return {
    avisos,
    doc: {
      tipo: 'remito', pedido: pedido.numero ?? null,
      numero: opciones.numero || '', fecha: fechaCorta(opciones.fecha), factura: '',
      razon: pedido.cliente_nombre || cliente?.razon_social || '',
      domicilio: raw.Domicilio || '', cp: raw.Cp || raw.CodigoPostal || '', telefono: cliente?.telefono || raw.Telefono || '',
      ubicacion: pedido.destino === 'otro' ? (pedido.destino_texto || '') : [ciudad, cliente?.provincia].filter(Boolean).join(', '),
      condicionVenta: opciones.condicionVenta || 'Cuenta corriente',
      cuit: cuitTexto(pedido.cliente_cuit || cliente?.cuit), condicionIva: CONDICION_IVA[raw.CondicionIva] || raw.CondicionIva || '',
      renglones, cantidadTotal: r2(renglones.reduce((s, r) => s + r.cantidad, 0)), vps: null, transporte, leyenda: LEYENDA,
    },
  };
}

/** ¿El CAI cargado sirve para esta fecha? cai: { numero, vence (AAAA-MM-DD), desde, hasta }. */
export function caiVigente(cai, fecha = new Date().toISOString().slice(0, 10)) {
  if (!cai?.vence) return { ok: false, motivo: 'Falta cargar el CAI de la imprenta.' };
  if (cai.vence < fecha) return { ok: false, motivo: `El CAI venció el ${fechaCorta(cai.vence)}: pedile el nuevo a la imprenta.` };
  const dias = Math.round((Date.parse(cai.vence) - Date.parse(fecha)) / 86400000);
  return { ok: true, motivo: dias <= 30 ? `El CAI vence en ${dias} días.` : '' };
}

/**
 * Pedido y facturas que figuran en un remito ya armado (por pedido_id o por el texto «Pedido #N» / «0003-…»). Un remito
 * de «Entrega parcial» de UNA factura no la cierra: sus kilos van a parciales (número → { código: kg }).
 */
export function marcasDeRemitos(remitos = []) {
  const pedidos = new Set();
  const numerosPedido = new Set();
  const facturas = new Set();
  const parciales = new Map();
  for (const r of remitos || []) {
    // 11/12: un remito ANULADO no cuenta: su pedido / factura vuelve a quedar sin remito (el número sigue usado).
    if (esRemitoAnulado(r)) continue;
    const texto = String(r.sistemas || '');
    const nums = [...new Set([...texto.matchAll(/(?:COT )?0003-\d{8}/g)].map((m) => m[0]))];
    if (/Entrega parcial/i.test(texto) && nums.length === 1) {
      const kilos = parciales.get(nums[0]) || {};
      for (const m of texto.matchAll(/^(\d+(?:[.,]\d+)?) (\S+)$/gm)) kilos[m[2]] = r2((kilos[m[2]] || 0) + Number(m[1].replace(',', '.')));
      parciales.set(nums[0], kilos);
      continue;
    }
    if (r.pedido_id) pedidos.add(String(r.pedido_id));
    for (const m of texto.matchAll(/Pedido #(\d+)/g)) numerosPedido.add(Number(m[1]));
    for (const n of nums) facturas.add(n);
  }
  return { pedidos, numerosPedido, facturas, parciales };
}

/** Kilos que faltan remitir de una factura con entregas parciales ({ código: kg } o null si ya salió todo). */
export function restanteDe(factura = {}, remitidos = null) {
  if (!remitidos) return null;
  const out = {};
  for (const r of renglonesFactura(factura.items || [])) {
    const queda = r2(r.cantidad - (Number(remitidos[r.codigo]) || 0));
    if (queda > 0.001) out[r.codigo] = queda;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Lo que falta remitir: cada pedido de MAS TIN (para facturar o facturado) sin remito, con su factura si ya está; y las
 * facturas 0003 que no salieron de un pedido de la app y no tienen remito (una factura = un remito). opciones.docs: lo
 * marcado «hecho en papel» no aparece. Con entregas parciales la factura sigue con lo que queda (item.restante).
 */
export function pendientesDeRemito(pedidos = [], facturas = [], remitos = [], opciones = {}) {
  const { pedidos: conPid, numerosPedido, facturas: facConRemito, parciales } = marcasDeRemitos(remitos);
  const docs = opciones.docs || {};
  const porId = new Map((facturas || []).map((f) => [String(f.id), f]));
  const deUnPedido = new Set((pedidos || []).filter((p) => p.factura_id && p.estado !== 'cancelado').map((p) => String(p.factura_id)));
  const estadoFactura = (f) => {
    if (!f) return { listo: false, restante: null };
    if (facConRemito.has(f.numero) || hechoEnPapel(docs, 'remito', f.numero)) return { listo: true, restante: null };
    if (!parciales.has(f.numero)) return { listo: false, restante: null };
    const restante = restanteDe(f, parciales.get(f.numero));
    return { listo: !restante, restante };
  };
  const out = [];
  for (const p of pedidos || []) {
    if (!['para-facturar', 'facturado'].includes(p.estado)) continue;
    if (conPid.has(String(p.id)) || numerosPedido.has(Number(p.numero))) continue;
    const factura = p.factura_id ? porId.get(String(p.factura_id)) || null : null;
    const e = estadoFactura(factura);
    if (e.listo) continue;
    out.push({ clave: `p:${p.id}`, tipo: 'pedido', pedido: p, factura, cliente: p.cliente_nombre, fecha: String(p.factura_fecha || p.created_at || '').slice(0, 10), ...(e.restante ? { restante: e.restante } : {}) });
  }
  for (const f of facturas || []) {
    if (deUnPedido.has(String(f.id))) continue;
    const e = estadoFactura(f);
    if (e.listo) continue;
    out.push({ clave: `f:${f.id}`, tipo: 'factura', pedido: null, factura: f, cliente: f.cliente, fecha: String(f.fecha || '').slice(0, 10), ...(e.restante ? { restante: e.restante } : {}) });
  }
  return out.sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/** Texto «sistemas» del remito guardado (lo que ve Abigail): kilos por producto + pedido y factura. */
export function textoSistemas(doc = {}) {
  return [
    ...(doc.renglones || []).map((r) => `${r.cantidad} ${r.codigo}`),
    doc.parcial ? 'Entrega parcial' : '',
    doc.pedido ? `Pedido #${doc.pedido}` : '',
    doc.factura ? (/^COT /.test(doc.factura) ? doc.factura : `Factura ${doc.factura}`) : '',
  ].filter(Boolean).join('\n').slice(0, 600);
}
