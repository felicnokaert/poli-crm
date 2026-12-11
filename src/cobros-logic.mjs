// Cobros dentro de la app (03/12, Felipe: «todo lo que hoy son links a PoliRecibos, implementado en la app»).
// Lógica PURA (sin base) portada de PoliRecibos (web/src/lib/cobranza.ts, borrador-cobranza.ts, cajas.ts, cheques.ts,
// mail-recibo.ts) más lo nuevo que contó administración el 03/12: MASTIN, SERCOB y diferencia de cambio de cheques.
// Todo lo contable es un BORRADOR para validar con el contador: la app arma y avisa, una persona decide en Contabilium.
import { parseMonto } from './recibos-bandeja.mjs';
import { esEcheq, formatoCheque, medioDePago, numeroCheque } from './cheque-format.mjs';

export { parseMonto };
export { esEcheq, formatoCheque, medioDePago, numeroCheque, tipoCheque } from './cheque-format.mjs';
// Los nombres son los submódulos de «Qué ve cada persona» (SUBMODULES.recibos en src/poliplast-app-plan.mjs).
// 11/12 (Felipe): «Recibos emitidos», «Historial de cobranzas» y «Cruce con el diario» servían para lo mismo: quedan en UNA
// pestaña «Recibos» (cada recibo con su empresa, los comprobantes que cancela y su relación con el diario). «Enlaces de
// carga» sale («el cliente no lo va a usar nunca»). Entrenamiento y Diagnóstico son solo de Felipe (COBROS_SOLO_DUENO):
// no son permisos que se puedan dar en «Qué ve».
export const COBROS_TABS = [
  ["hoy", "Hoy"], ["bandeja", "Por revisar"], ["cobranzas", "Cobranzas"], ["recibos", "Recibos y diario"], ["cheques", "Cheques"], ["cajas", "Cajas"],
  ["salidas", "Salidas de caja"], ["cierre", "Cierre de caja"], ["planilla", "Planilla de cajas"], ["terceros", "MAS TIN (incluye promo) y SERCOB"], ["cambio", "Diferencia de cambio"],
  ["resumen", "Resumen"], ["conciliacion", "Conciliación"], ["cuentas", "Cuentas"], ["pagos", "Pagos"],
];
export const COBROS_SOLO_DUENO = [["entrenamiento", "Entrenamiento"], ["diagnostico", "Diagnóstico"]];
/** Pestañas viejas que se juntaron en una nueva: quien veía cualquiera de ellas ve la nueva (salvo que se le saque a mano). */
export const COBROS_LEGADO = { recibos: ["Recibos emitidos", "Historial de cobranzas", "Cruce con el diario"] };
/** Pestañas viejas → la nueva (para lo guardado en el navegador: «poliplast-cobros-tab»). */
export const COBROS_TAB_NUEVA = { historial: "recibos", diario: "recibos", enlaces: "hoy" };

export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const arToday = (now = Date.now()) => new Date(now - 3 * 3600000).toISOString().slice(0, 10);
export const sumarDias = (fecha, dias) => new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * 86400000).toISOString().slice(0, 10);
export const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const ddmmaa = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');
const pesos = (n) => `$ ${r2(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dolares = (n) => `USD ${r2(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ─────────────────────────── Cobranza: imputación y borrador para Contabilium ───────────────────────────

/**
 * Propone cómo imputar un cobro en pesos a facturas, en el orden recibido (igual que PoliRecibos, lib/cobranza.ts).
 * Factura en ARS: se aplica el saldo o lo que alcance. Factura en USD: el cobro se convierte con el TC (la última puede
 * quedar parcial). Lo que sobra queda como cobranza a cuenta. Verificado allá: $4.429.780 a TC 1.535 = U$S 2.864,48 + $32.803,20 a cuenta.
 */
export function imputar(totalArs, tc, facturas = []) {
  let restante = r2(totalArs);
  const items = [];
  for (const f of facturas) {
    if (restante <= 0.004) break;
    const saldo = Number(f.saldo) || 0;
    if (saldo <= 0) continue;
    if (f.moneda === 'USD') {
      if (!(tc > 0)) continue;
      const costo = r2(saldo * tc);
      if (restante >= costo) {
        items.push({ factura: f, importe: saldo, equivalenteArs: costo, parcial: false });
        restante = r2(restante - costo);
      } else {
        const usd = Math.floor((restante / tc) * 100) / 100;
        if (usd <= 0) break;
        const eq = r2(usd * tc);
        items.push({ factura: f, importe: usd, equivalenteArs: eq, parcial: true });
        restante = r2(restante - eq);
      }
    } else {
      const aplica = Math.min(restante, saldo);
      items.push({ factura: f, importe: r2(aplica), equivalenteArs: r2(aplica), parcial: aplica < saldo });
      restante = r2(restante - aplica);
    }
  }
  return { items, aCuentaArs: restante };
}

/** Regla del DIARIO (PoliRecibos): con más de 3 % entre el TC de la factura y el del recibo corresponde ajustar. */
export const UMBRAL_AJUSTE_TC_PCT = 3;
const IVA = 1.21;

/** Ajuste contable por TC (copia de PoliRecibos): ND si el recibo va a un TC mayor que el de la factura, NC si menor. */
export function ajusteCambiario(items = [], tcRecibo, umbralPct = UMBRAL_AJUSTE_TC_PCT) {
  const usd = items.filter((i) => i.factura.moneda === 'USD' && Number(i.factura.tipo_cambio) > 1);
  if (!usd.length || !(tcRecibo > 0)) return null;
  const ajuste = r2(usd.reduce((s, i) => s + i.importe * (Number(i.factura.tipo_cambio) - tcRecibo), 0));
  const base = usd.reduce((s, i) => s + i.importe * Number(i.factura.tipo_cambio), 0);
  const pct = base ? ((-ajuste) / base) * 100 : 0;
  return { pct, ajuste, neto: r2(Math.abs(ajuste) / IVA), iva: r2(Math.abs(ajuste) - Math.abs(ajuste) / IVA), tipo: ajuste < 0 ? 'ND' : 'NC', corresponde: Math.abs(pct) > umbralPct };
}

/**
 * 09/12 (Felipe): el ajuste por TC es una OPCIÓN por recibo, no algo automático (con algunos clientes hay un arreglo y no
 * se ajusta). Por defecto se tilda solo si corresponde (más de 3 %) y el cliente NO está marcado «no se ajusta»
 * (criterio 'pago' de Diferencia de cambio). Así lo seguro es no perder la diferencia, salvo el arreglo ya anotado.
 */
export function ajustePorDefecto(ajuste, criterioCliente = '') {
  return !!ajuste?.corresponde && criterioCliente !== 'pago';
}

const TIPO_RET = { ganancias: 'Ganancias', iibb: 'IIBB', iva: 'IVA', suss: 'SUSS', sellos: 'Sellos', seg_hig: 'Seg. e Hig', percepcion: 'Percepción' };
function formaDe(tipo) {
  if (tipo === 'echeq' || tipo === 'cheque') return 'Cheque';
  if (tipo === 'deposito') return 'Depósito';
  if (tipo === 'efectivo') return 'Efectivo';
  return 'Transferencia';
}

/**
 * Borrador con la estructura del formulario «Nueva cobranza» de Contabilium (copia de PoliRecibos, borrador-cobranza.ts).
 * Es una SIMULACIÓN: nada se manda a Contabilium. El recibo va por el BRUTO (neto cobrado + retenciones).
 */
export function armarBorrador({ empresa, cliente, puntoVenta = null, pagos = [], cheques = [], retenciones = [], facturas = [], tipoCambio = null, hoy, aplicarAjuste = null }) {
  const avisos = [];
  const formas = [];
  for (const p of pagos) {
    const importe = Number(p.moneda === 'USD' ? (p.importe_ars ?? 0) : (p.importe ?? 0));
    const cuenta = p.cuenta ? [p.cuenta.banco, p.cuenta.alias].filter(Boolean).join(' · ') || null : null;
    if (formaDe(p.tipo) === 'Cheque' && cheques.length) continue; // los cheques van uno por uno
    formas.push({ forma: formaDe(p.tipo), importe: r2(importe), referencia: p.referencia || null, cuentaBancaria: cuenta });
  }
  // En Contabilium el e-cheq va como forma «Cheque» (no aparece aparte); el texto dice E-cheq o Cheque.
  const tipoDePago = new Map(pagos.filter((p) => p.id).map((p) => [p.id, p.tipo]));
  const tipoUnico = pagos.length === 1 ? pagos[0].tipo : '';
  for (const c of cheques) {
    const electronico = esEcheq(c, tipoDePago.get(c.pago_id) || tipoUnico);
    formas.push({
      forma: 'Cheque', importe: r2(c.importe), referencia: c.nro || null, cuentaBancaria: null,
      cheque: { emisor: c.librador_nombre || null, banco: c.banco || null, numero: numeroCheque(c.nro) || null, fechaEmision: c.fecha_emision || null, fechaCobro: c.fecha_pago || null, electronico },
    });
    if (!c.nro || !c.fecha_pago) avisos.push(`${formatoCheque({ ...c, es_electronico: electronico })}: falta ${!c.nro ? 'el número' : 'la fecha de cobro'}.`);
  }
  const sinDetalle = pagos.find((p) => formaDe(p.tipo) === 'Cheque');
  if (sinDetalle && !cheques.length) avisos.push(`Hay un ${sinDetalle.tipo === 'echeq' ? 'e-cheq' : 'cheque'} sin detalle (número, banco, fechas): completalo antes de cargar.`);
  if (!pagos.every((p) => p.fecha_operacion)) avisos.push('Algún pago no tiene fecha.');
  if (pagos.some((p) => p.moneda === 'USD' && !p.importe_ars)) avisos.push('Hay un pago en dólares sin tipo de cambio: no se suma hasta ponérselo.');

  const cobrado = r2(formas.reduce((s, f) => s + f.importe, 0));
  const ret = retenciones.map((x) => ({ tipo: TIPO_RET[String(x.tipo).toLowerCase()] ?? x.tipo, nroCertificado: x.nro_certificado || null, importe: r2(x.importe) }));
  const totalRet = r2(ret.reduce((s, x) => s + x.importe, 0));
  const totalCobranza = r2(cobrado + totalRet);

  const hayUsd = facturas.some((f) => f.moneda === 'USD');
  const tc = hayUsd ? Number(tipoCambio) || 0 : 1;
  if (hayUsd && !(tc > 0)) avisos.push('Hay facturas en dólares y no hay tipo de cambio: no se puede calcular la imputación.');
  const { items, aCuentaArs } = imputar(totalCobranza, tc > 0 ? tc : 1, tc > 0 || !hayUsd ? facturas : facturas.filter((f) => f.moneda === 'ARS'));
  const imputado = r2(items.reduce((s, i) => s + i.equivalenteArs, 0));
  const fechas = pagos.map((p) => p.fecha_operacion).filter(Boolean).sort();
  const refs = formas.map((f) => f.referencia).filter(Boolean);
  return {
    empresa, cliente, puntoVenta, fecha: hoy, moneda: 'ARS', tipoCambio: hayUsd ? (tc || null) : null,
    comprobantes: items.map((i) => ({ id: i.factura.id, tipo: i.factura.tipo, numero: i.factura.numero, saldo: Number(i.factura.saldo), importe: i.importe, moneda: i.factura.moneda, equivalenteArs: i.equivalenteArs, parcial: i.parcial, tipoCambioFactura: i.factura.tipo_cambio ?? null })),
    cobranzaACuentaArs: aCuentaArs,
    formasDeCobro: formas,
    retenciones: ret,
    observaciones: `Cobro del ${fechas[0] ? ddmmaa(fechas[0]) : '—'}${refs.length ? ` · ref. ${refs.join(', ')}` : ''}`,
    totales: { cobrado, retenciones: totalRet, totalCobranza, imputado, aCuenta: aCuentaArs },
    avisos,
    ajuste: conDecision(ajusteCambiario(items, tc), aplicarAjuste),
  };
}

// aplicar = la persona tildó «Ajuste por tipo de cambio (3 %)». Sin decisión (null) vale lo de siempre: si corresponde.
function conDecision(ajuste, aplicarAjuste) {
  if (!ajuste) return null;
  return { ...ajuste, aplicar: !!ajuste.corresponde && (aplicarAjuste == null ? true : !!aplicarAjuste) };
}

/** Texto para pegar/seguir al cargar la cobranza a mano en Contabilium (la carga automática sigue apagada). */
export function textoContabilium(b) {
  const l = [];
  l.push(`NUEVA COBRANZA · ${b.empresa}${b.puntoVenta ? ` · PV ${b.puntoVenta.numero}` : ''}`);
  l.push(`Cliente: ${b.cliente?.razonSocial || '—'}${b.cliente?.cuit ? ` (CUIT ${b.cliente.cuit})` : ''}`);
  l.push(`Fecha: ${ddmmaa(b.fecha)}${b.tipoCambio ? ` · TC ${String(b.tipoCambio).replace('.', ',')}` : ''}`);
  l.push('Comprobantes a imputar:');
  if (!b.comprobantes.length) l.push('  (ninguno: todo a cuenta)');
  for (const c of b.comprobantes) l.push(`  ${c.tipo || ''} ${c.numero || ''}: ${c.moneda === 'USD' ? `${dolares(c.importe)} (= ${pesos(c.equivalenteArs)})` : pesos(c.importe)}${c.parcial ? ' · parcial' : ''}`);
  if (b.cobranzaACuentaArs > 0.004) l.push(`  A cuenta: ${pesos(b.cobranzaACuentaArs)}`);
  l.push('Formas de cobro:');
  for (const f of b.formasDeCobro) {
    const ch = f.cheque ? ` · ${formatoCheque(f.cheque)}${f.cheque.banco ? ` ${f.cheque.banco}` : ''} · cobro ${ddmmaa(f.cheque.fechaCobro)} · emitido el ${ddmmaa(f.cheque.fechaEmision)}${f.cheque.emisor ? ` · ${f.cheque.emisor}` : ''}` : '';
    l.push(`  ${f.forma}: ${pesos(f.importe)}${f.referencia && !f.cheque ? ` · ref. ${f.referencia}` : ''}${f.cuentaBancaria ? ` · ${f.cuentaBancaria}` : ''}${ch}`);
  }
  if (b.retenciones.length) {
    l.push('Retenciones:');
    for (const x of b.retenciones) l.push(`  ${x.tipo}${x.nroCertificado ? ` cert. ${x.nroCertificado}` : ''}: ${pesos(x.importe)}`);
  }
  l.push(`TOTAL RECIBO (bruto): ${pesos(b.totales.totalCobranza)}`);
  if (b.ajuste?.corresponde) {
    l.push(b.ajuste.aplicar
      ? `Ajuste por tipo de cambio: ${b.ajuste.tipo === 'ND' ? 'NOTA DE DÉBITO' : 'NOTA DE CRÉDITO'} ${pesos(Math.abs(b.ajuste.ajuste))} (neto ${pesos(b.ajuste.neto)} + IVA ${pesos(b.ajuste.iva)})`
      : 'Sin ajuste por tipo de cambio (acordado con el cliente).');
  }
  l.push(`Observaciones: ${b.observaciones}`);
  return l.join('\n');
}

const digitos = (s) => String(s ?? '').replace(/\D/g, '');
/** Número de comprobante comparable: «FCA 0006-00011425» → «611425»; sirve para encontrarlo citado en un texto. */
export const claveComprobante = (numero) => digitos(numero).replace(/^0+/, '');

/**
 * Sugiere qué facturas imputar SIN IA: 1) las que el comprobante cita por número; 2) una factura con el saldo exacto;
 * 3) la combinación más vieja (hasta 4) que suma el importe (±0,5 %). Devuelve { ids, motivo } o null.
 */
export function sugerirFacturas({ texto = '', citadas = [], importeArs = 0, tc = 0, facturas = [] }) {
  const abiertas = facturas.filter((f) => Number(f.saldo) > 0 && !/^NC/i.test(f.tipo || ''));
  const enArs = (f) => (f.moneda === 'USD' ? (tc > 0 ? Number(f.saldo) * tc : NaN) : Number(f.saldo));
  const hayTexto = `${texto} ${citadas.join(' ')}`;
  const nums = new Set((hayTexto.match(/\d[\d\s-]{3,}\d/g) || []).map((x) => digitos(x).replace(/^0+/, '')).filter((x) => x.length >= 4));
  const citadasIds = abiertas.filter((f) => {
    const k = claveComprobante(f.numero);
    if (!k) return false;
    const corto = digitos(String(f.numero).split('-').pop()).replace(/^0+/, '');
    return [...nums].some((n) => n === k || (corto.length >= 4 && n === corto) || (n.length >= 6 && k.endsWith(n)));
  }).map((f) => f.id);
  if (citadasIds.length) return { ids: citadasIds, motivo: 'el comprobante cita esas facturas' };
  const total = Number(importeArs) || 0;
  if (!(total > 0)) return null;
  const cerca = (a) => Math.abs(a - total) <= Math.max(1, total * 0.005);
  const exacta = abiertas.find((f) => cerca(enArs(f)));
  if (exacta) return { ids: [exacta.id], motivo: 'una factura tiene ese saldo' };
  const viejas = [...abiertas].filter((f) => Number.isFinite(enArs(f))).sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || ''))).slice(0, 12);
  let mejor = null;
  const probar = (desde, elegidas, suma) => {
    if (mejor) return;
    if (elegidas.length >= 2 && cerca(suma)) { mejor = elegidas.map((f) => f.id); return; }
    if (elegidas.length >= 4) return;
    for (let i = desde; i < viejas.length; i += 1) probar(i + 1, [...elegidas, viejas[i]], suma + enArs(viejas[i]));
  };
  probar(0, [], 0);
  return mejor ? { ids: mejor, motivo: 'esas facturas suman el importe' } : null;
}

/** Ordena las facturas dejando primero las elegidas (en el orden de la lista original). */
export const primeroElegidas = (facturas, ids = []) => [...facturas.filter((f) => ids.includes(f.id)), ...facturas.filter((f) => !ids.includes(f.id))];

/** Junta los pagos confirmados en cobranzas: los unificados por cobranza_id, el resto uno por uno. */
export function agruparCobranzas(pagos = []) {
  const grupos = new Map();
  for (const p of pagos) {
    const key = p.cobranza_id ? `c:${p.cobranza_id}` : `p:${p.id}`;
    if (!grupos.has(key)) grupos.set(key, { key, cobranzaId: p.cobranza_id || null, pagos: [] });
    grupos.get(key).pagos.push(p);
  }
  return [...grupos.values()].map((g) => {
    const clientes = new Set(g.pagos.map((p) => p.cliente_id).filter(Boolean));
    const unidades = new Set(g.pagos.map((p) => p.unidad_id).filter(Boolean));
    const totalArs = r2(g.pagos.reduce((s, p) => s + Number(p.moneda === 'USD' ? (p.importe_ars ?? 0) : (p.importe ?? 0)), 0));
    const fechas = g.pagos.map((p) => p.fecha_operacion).filter(Boolean).sort();
    return { ...g, totalArs, fecha: fechas[0] || null, mezcla: clientes.size > 1 || unidades.size > 1, sinDatos: !clientes.size || !unidades.size };
  }).sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));
}

const usdTxt = (n) => `U$S ${r2(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * 09/12 (Felipe, tarjeta de Cobranzas): qué se muestra de un cobro antes de armar la cobranza.
 * - importe en la moneda en que pagó: «U$S 1.000,00» (con su equivalente en pesos aparte), nunca «$» para dólares;
 * - cada cheque dice si es físico o e-cheq, su número y la fecha de COBRO (la que importa), y el librador como dato chico.
 * Devuelve { importe, equivalente, medios: [{ texto, cobro, librador }], recibido }.
 */
export function resumenCobro(grupo = {}) {
  const pagos = grupo.pagos || [];
  const usdPagos = pagos.filter((p) => p.moneda === 'USD');
  const enUsd = usdPagos.length > 0 && usdPagos.length === pagos.length;
  const totUsd = r2(usdPagos.reduce((s, p) => s + Number(p.importe || 0), 0));
  const totArs = r2(pagos.reduce((s, p) => s + Number(p.moneda === 'USD' ? (p.importe_ars ?? 0) : (p.importe ?? 0)), 0));
  const importe = enUsd ? usdTxt(totUsd) : pesos(totArs);
  const equivalente = enUsd ? (totArs > 0 ? `= ${pesos(totArs)}` : 'falta el tipo de cambio') : usdPagos.length ? `incluye ${usdTxt(totUsd)}` : '';
  const medios = [];
  for (const p of pagos) {
    const cheques = Array.isArray(p.cheques) ? p.cheques : [];
    if (cheques.length) {
      for (const c of cheques) {
        const e = esEcheq(c, p.tipo);
        const nro = numeroCheque(c.nro);
        medios.push({ texto: `${e ? 'E-cheq' : 'Cheque físico'}${nro ? ` N° ${nro}` : ' sin número'}`, cobro: c.fecha_pago ? `cobro ${ddmmaa(c.fecha_pago)}` : 'falta la fecha de cobro', sinFecha: !c.fecha_pago, librador: String(c.librador_nombre || '').trim() });
      }
    } else if (p.tipo === 'cheque' || p.tipo === 'echeq') {
      medios.push({ texto: `${p.tipo === 'echeq' ? 'E-cheq' : 'Cheque físico'} sin detalle`, cobro: 'falta la fecha de cobro', sinFecha: true, librador: '' });
    } else {
      medios.push({ texto: medioDePago(p) || p.tipo || '', cobro: '', sinFecha: false, librador: '' });
    }
  }
  const fechas = pagos.map((p) => p.fecha_operacion).filter(Boolean).sort();
  return { importe, equivalente, medios, recibido: fechas[0] ? ddmmaa(fechas[0]) : '—' };
}

/** ¿Se pueden unificar estos pagos? (mismo cliente y misma empresa, ninguno con recibo). */
export function puedeUnificar(pagos = []) {
  if (pagos.length < 2) return 'Elegí al menos dos pagos.';
  if (pagos.some((p) => p.estado !== 'confirmado')) return 'Solo se unifican pagos confirmados sin recibo.';
  if (new Set(pagos.map((p) => p.cliente_id).filter(Boolean)).size > 1) return 'Son de clientes distintos: una cobranza es de un solo cliente.';
  if (new Set(pagos.map((p) => p.unidad_id).filter(Boolean)).size > 1) return 'Van a empresas distintas: una cobranza es de una sola empresa.';
  return '';
}

// ─────────────────────────── Recibos: mail y WhatsApp ───────────────────────────

export function validarMails(raw = '') {
  return [...new Set(String(raw).split(/[\s,;]+/).map((m) => m.trim().toLowerCase()).filter((m) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)))];
}

/** Mail del recibo (lo que se revisa es exactamente lo que sale). */
export function mailRecibo({ cliente = 'cliente', empresa = 'Grupo Poliplast', nro = '', conCuentaCorriente = false } = {}) {
  const asunto = `Recibo ${nro} · ${empresa}`.replace(/\s+/g, ' ').trim();
  const cuerpo = [
    `Estimado/a ${cliente}:`,
    '',
    `Le enviamos adjunto el recibo ${nro} correspondiente a su pago${conCuentaCorriente ? ' y el detalle de su cuenta corriente' : ''}.`,
    'Ante cualquier consulta, puede responder este mail.',
    '',
    `Saludos, ${empresa}`,
  ].join('\n');
  return { asunto, cuerpo };
}

/** Texto para mandar por WhatsApp (el comercial lo copia; el PDF se adjunta a mano). */
export function whatsappRecibo({ cliente = '', empresa = 'Grupo Poliplast', nro = '', importe = 0, fecha = '', cheques = [] } = {}) {
  const valores = (cheques || []).map((c) => formatoCheque(c, c?.tipo)).filter(Boolean);
  const con = valores.length ? ` con ${valores.join(', ')}` : '';
  return `Hola${cliente ? ` ${cliente}` : ''}! Te paso el recibo ${nro} de ${empresa} por ${pesos(importe)}${fecha ? ` (pago del ${ddmmaa(fecha)})` : ''}${con}. Gracias por el pago. Cualquier duda, avisame.`;
}

// ─────────────────────────── Cheques y e-cheqs ───────────────────────────

export const CHEQUE_ESTADOS = [['en_cartera', 'En cartera'], ['depositado', 'Depositado'], ['endosado', 'Endosado'], ['acreditado', 'Acreditado'], ['rechazado', 'Rechazado']];
export const CHEQUE_FILTROS = [['cartera', 'En cartera y depositados'], ['acreditados', 'Acreditados'], ['endosados', 'Endosados'], ['rechazados', 'Rechazados'], ['todos', 'Todos']];
export function estadosDeFiltro(filtro) {
  if (filtro === 'acreditados') return ['acreditado'];
  if (filtro === 'endosados') return ['endosado'];
  if (filtro === 'rechazados') return ['rechazado'];
  if (filtro === 'todos') return null;
  return ['en_cartera', 'depositado'];
}
export function alertaCheque(cheque, hoy) {
  if (!['en_cartera', 'depositado'].includes(cheque?.estado) || !cheque?.fecha_pago) return null;
  const dias = diasEntre(hoy, String(cheque.fecha_pago).slice(0, 10));
  if (dias < 0) return { tipo: 'vencido', dias };
  if (dias <= 3) return { tipo: 'vence_pronto', dias };
  return null;
}

/** Qué cambia en el cheque según la acción (copia de moverCheque de PoliRecibos). Devuelve { cambios } o { error }. */
export function transicionCheque(accion, { fecha, cajaId = '', endosadoA = '', motivo = '' } = {}) {
  if (!DATE.test(fecha || '')) return { error: 'La fecha no es válida.' };
  if (accion === 'depositar') return { cambios: { estado: 'depositado', estado_fecha: fecha, caja_deposito_id: cajaId || null, endosado_a: null, rechazo_motivo: null } };
  if (accion === 'endosar') {
    if (!String(endosadoA).trim()) return { error: 'Indicá a quién se endosó.' };
    return { cambios: { estado: 'endosado', estado_fecha: fecha, endosado_a: String(endosadoA).trim().slice(0, 160), caja_deposito_id: null, rechazo_motivo: null } };
  }
  if (accion === 'acreditar') return { cambios: { estado: 'acreditado', estado_fecha: fecha, rechazo_motivo: null, ...(cajaId ? { caja_deposito_id: cajaId } : {}) } };
  if (accion === 'rechazar') return { cambios: { estado: 'rechazado', estado_fecha: fecha, rechazo_motivo: String(motivo).trim().slice(0, 300) || null } };
  if (accion === 'cartera') return { cambios: { estado: 'en_cartera', estado_fecha: null, caja_deposito_id: null, endosado_a: null, rechazo_motivo: null } };
  return { error: 'Acción desconocida.' };
}

/** Al acreditar en una caja-banco en pesos, el importe entra a esa caja (un movimiento ligado al cheque). */
export function movimientoAcreditacion({ cheque, caja, cliente = 'cliente', fecha, userId = null }) {
  if (!caja) return { mov: null };
  if (caja.moneda && caja.moneda !== 'ARS') return { mov: null, aviso: `${caja.nombre} es una caja en dólares: el cheque quedó acreditado pero no se registró el ingreso.` };
  const importe = r2(cheque?.importe);
  if (!(importe > 0)) return { mov: null };
  return { mov: { caja_id: caja.id, fecha, importe, concepto: 'cobro', contraparte: cliente, descripcion: `${formatoCheque(cheque, cheque?.pago?.tipo)} acreditado`, cheque_id: cheque.id, creado_por: userId } };
}

// ─────────────────────────── Cajas, salidas y cierre ───────────────────────────

export const CONCEPTOS = {
  cobro: 'Cobro de cliente', pago_proveedor: 'Pago a proveedor', sueldo: 'Sueldos', gasto: 'Gasto', transferencia: 'Pase entre cajas',
  cambio_moneda: 'Cambio de moneda', retiro: 'Retiro', aporte: 'Aporte', ajuste: 'Ajuste de saldo', otro: 'Otro',
};
/** Nombre lindo de un concepto (si viene uno que no está en la lista, con mayúscula y sin guiones bajos). */
export const conceptoNombre = (k) => CONCEPTOS[k] || (k ? String(k).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '—');
export const CONCEPTOS_SALIDA = ['pago_proveedor', 'sueldo', 'gasto', 'retiro', 'otro'];
export const CONCEPTOS_MANUALES = ['gasto', 'pago_proveedor', 'sueldo', 'retiro', 'aporte', 'ajuste', 'otro'];
export const TIPOS_CAJA = [['caja', 'Caja (efectivo)'], ['banco', 'Banco'], ['billetera', 'Billetera virtual']];
// 03/12: cajas de mostrador que pidió administración. Se crean con saldo inicial 0 y la persona carga el real (no se inventan saldos).
export const CAJAS_SUGERIDAS = [
  { nombre: 'Mostrador Villa Domínico', tipo: 'caja', moneda: 'ARS', responsable: '' },
  { nombre: 'Mostrador Mar del Plata', tipo: 'caja', moneda: 'ARS', responsable: '' },
];

/** Valida y arma una caja nueva o editada. */
export function cajaDesde(form = {}) {
  const nombre = String(form.nombre || '').trim();
  if (!nombre) return { error: 'Falta el nombre de la caja.' };
  const saldo = String(form.saldo_inicial ?? '').trim() === '' ? 0 : parseMonto(form.saldo_inicial);
  if (saldo == null) return { error: 'El saldo inicial no es válido.' };
  return {
    row: {
      nombre: nombre.slice(0, 120),
      tipo: TIPOS_CAJA.some(([id]) => id === form.tipo) ? form.tipo : 'caja',
      moneda: form.moneda === 'USD' ? 'USD' : 'ARS',
      unidad_id: form.unidad_id || null,
      cuenta_bancaria_id: form.cuenta_bancaria_id || null,
      responsable: String(form.responsable || '').trim() || null,
      saldo_inicial: r2(saldo),
      saldo_inicial_fecha: DATE.test(form.saldo_inicial_fecha || '') ? form.saldo_inicial_fecha : null,
      notas: String(form.notas || '').trim() || null,
      // 06/12: grupo de la caja (mostrador, caja chica, administración, gerencia, banco). Vacío = por tipo.
      ...(form.grupo !== undefined ? { grupo: GRUPOS_CAJA_IDS.has(form.grupo) ? form.grupo : null } : {}),
    },
  };
}
const GRUPOS_CAJA_IDS = new Set(['mostrador', 'chica', 'administracion', 'gerencia', 'banco']);

/** Un movimiento a mano (entra o sale). Devuelve { row } o { error }. */
export function movimientoManual({ cajaId, fecha, importe, sentido = 'sale', concepto = 'otro', contraparte = '', descripcion = '', referencia = '', userId = null } = {}) {
  const monto = parseMonto(importe);
  if (!cajaId) return { error: 'Elegí la caja.' };
  if (!DATE.test(fecha || '')) return { error: 'La fecha no es válida.' };
  if (!(monto > 0)) return { error: 'El importe no es válido.' };
  if (concepto === 'pago_proveedor' && !String(contraparte).trim()) return { error: 'Indicá a qué proveedor se le pagó.' };
  return {
    row: {
      caja_id: cajaId, fecha, importe: r2(monto * (sentido === 'entra' ? 1 : -1)), concepto: CONCEPTOS[concepto] ? concepto : 'otro',
      contraparte: String(contraparte).trim() || null, descripcion: String(descripcion).trim() || null, referencia: String(referencia).trim() || null, creado_por: userId,
    },
  };
}

/** Pase de una caja a otra (si cambian de moneda, con TC). Devuelve { rows } o { error }. */
export function paseEntreCajas({ origen, destino, fecha, importe, tc = '', importeDestino = '', descripcion = '', grupo, userId = null } = {}) {
  if (!origen || !destino) return { error: 'Elegí la caja de origen y la de destino.' };
  if (origen.id === destino.id) return { error: 'El origen y el destino son la misma caja.' };
  if (!DATE.test(fecha || '')) return { error: 'La fecha no es válida.' };
  const sale = parseMonto(importe);
  if (!(sale > 0)) return { error: 'El importe no es válido.' };
  let entra = sale;
  let cambio = null;
  if (origen.moneda !== destino.moneda) {
    cambio = parseMonto(tc);
    if (!(cambio > 0)) return { error: 'Las cajas son de distinta moneda: indicá el tipo de cambio.' };
    const explicito = parseMonto(importeDestino);
    entra = explicito > 0 ? explicito : origen.moneda === 'ARS' ? sale / cambio : sale * cambio;
  }
  const concepto = cambio ? 'cambio_moneda' : 'transferencia';
  const desc = String(descripcion).trim() || null;
  return {
    rows: [
      { caja_id: origen.id, fecha, importe: -r2(sale), concepto, contraparte: destino.nombre, descripcion: desc, tipo_cambio: cambio, grupo_id: grupo, creado_por: userId },
      { caja_id: destino.id, fecha, importe: r2(entra), concepto, contraparte: origen.nombre, descripcion: desc, tipo_cambio: cambio, grupo_id: grupo, creado_por: userId },
    ],
  };
}

/** ¿Se puede borrar este movimiento desde la pantalla? (los de un cobro o un cheque se anulan desde su origen). */
export function borrable(mov) {
  if (!mov) return 'No encuentro el movimiento.';
  if (mov.pago_id) return 'Viene de un cobro: se anula desde el pago.';
  if (mov.cheque_id) return 'Viene de un cheque acreditado: se anula volviendo el cheque a cartera.';
  if (mov.pago_proveedor_id) return 'Viene de una orden de pago a proveedor.';
  return '';
}

/** Totales de salidas por concepto (importes negativos), en la moneda de cada caja. */
export function resumenSalidas(movs = [], cajasPorId = new Map()) {
  const por = new Map();
  let ars = 0; let usd = 0;
  for (const m of movs) {
    const imp = Number(m.importe);
    if (!(imp < 0)) continue;
    const moneda = cajasPorId.get(m.caja_id)?.moneda === 'USD' ? 'USD' : 'ARS';
    const e = por.get(m.concepto) || { concepto: m.concepto, nombre: conceptoNombre(m.concepto), ars: 0, usd: 0, cantidad: 0 };
    e[moneda === 'USD' ? 'usd' : 'ars'] = r2(e[moneda === 'USD' ? 'usd' : 'ars'] + Math.abs(imp));
    e.cantidad += 1;
    por.set(m.concepto, e);
    if (moneda === 'USD') usd += Math.abs(imp); else ars += Math.abs(imp);
  }
  return { conceptos: [...por.values()].sort((a, b) => b.ars - a.ars || b.usd - a.usd), ars: r2(ars), usd: r2(usd) };
}

/** Arqueo: lo contado contra lo que dice el sistema (el sistema se recalcula en la base, no se confía en la pantalla). */
export function arqueo(sistema, contadoRaw) {
  const contado = parseMonto(contadoRaw);
  if (contado == null) return { error: 'Escribí cuánto contaste en la caja.' };
  const diferencia = r2(contado - Number(sistema || 0));
  return { contado: r2(contado), sistema: r2(sistema), diferencia, coincide: Math.abs(diferencia) < 0.005 };
}

// 09/12 (Felipe): la caja ABRE con lo que se contó al cerrar el día anterior (último cierre de recibos.cierres_caja).
export const AVISO_DIFERENCIA_APERTURA = 'Diferencia con el cierre anterior: posible error de caja o de conteo.';

/**
 * Apertura del día de una caja. cierreAnterior = { fecha, saldo_contado } (el último cierre ANTES del día) o null;
 * aperturaSistema = saldo con el que el sistema arranca el día (saldos_cajas_al.apertura); contado = lo que contaron al
 * abrir (opcional). Devuelve { base, desde, diferenciaSistema, diferenciaConteo, aviso }:
 * - base: con cuánto abre (lo contado al cierre anterior; sin cierre anterior, lo del sistema);
 * - diferenciaSistema: el sistema no arranca donde se cerró (movimientos cargados con fecha vieja después del cierre, o un
 *   cierre con diferencia sin ajustar);
 * - diferenciaConteo: lo contado hoy al abrir contra la base.
 */
export function aperturaDeCaja({ cierreAnterior = null, aperturaSistema = null, contado = null } = {}) {
  const tieneCierre = cierreAnterior && Number.isFinite(Number(cierreAnterior.saldo_contado));
  const sistema = Number.isFinite(Number(aperturaSistema)) && aperturaSistema !== null ? r2(aperturaSistema) : null;
  const base = tieneCierre ? r2(cierreAnterior.saldo_contado) : sistema;
  const desde = tieneCierre ? String(cierreAnterior.fecha || '').slice(0, 10) : '';
  const difSis = tieneCierre && sistema !== null ? r2(sistema - base) : 0;
  const c = contado === null || contado === undefined || contado === '' ? null : parseMonto(contado);
  const difConteo = c !== null && base !== null ? r2(c - base) : null;
  const hay = Math.abs(difSis) >= 0.005 || (difConteo !== null && Math.abs(difConteo) >= 0.005);
  return { base, desde, diferenciaSistema: Math.abs(difSis) >= 0.005 ? difSis : 0, diferenciaConteo: difConteo, contado: c, aviso: hay ? AVISO_DIFERENCIA_APERTURA : '' };
}

/** El último cierre de cada caja (lista ordenada por fecha descendente) → Map caja_id → cierre. */
export function ultimosCierres(cierres = []) {
  const out = new Map();
  for (const c of [...cierres].sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')))) if (!out.has(c.caja_id)) out.set(c.caja_id, c);
  return out;
}

// ─────────────────────────── Terceros: MASTIN y SERCOB ───────────────────────────

/**
 * Orden de pago de MASTIN: los comprobantes de clientes que entraron a cuentas de MASTIN, para liquidarlos.
 * pagos = pagos confirmados con unidad MASTIN. Devuelve el detalle y el texto para copiar.
 */
export function ordenMastin(pagos = [], { desde = '', hasta = '' } = {}) {
  const items = pagos
    .filter((p) => (!desde || (p.fecha_operacion || '') >= desde) && (!hasta || (p.fecha_operacion || '') <= hasta))
    .map((p) => ({ id: p.id, fecha: p.fecha_operacion, cliente: p.cliente?.razon_social || p.cliente_texto || '—', banco: p.cuenta?.banco || '', referencia: p.referencia || '', tipo: p.tipo, medio: medioDePago(p), importe: r2(p.moneda === 'USD' ? p.importe_ars : p.importe), liquidado: !!p.tercero_liquidacion_id }))
    .sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));
  const total = r2(items.reduce((s, x) => s + x.importe, 0));
  return { items, total, cantidad: items.length };
}

export function textoOrdenMastin({ items = [], total = 0 } = {}, { numero = '', fecha = '' } = {}) {
  const l = [`ORDEN DE PAGO MASTIN${numero ? ` Nº ${numero}` : ''}${fecha ? ` · ${ddmmaa(fecha)}` : ''}`, 'Comprobantes de clientes ingresados en cuentas de MASTIN:'];
  for (const x of items) l.push(`  ${ddmmaa(x.fecha)} · ${x.cliente} · ${[x.medio, x.banco].filter(Boolean).join(' ') || x.tipo || ''}${x.referencia ? ` · ref. ${x.referencia}` : ''} · ${pesos(x.importe)}`);
  l.push(`Total: ${pesos(total)} (${items.length} comprobante${items.length === 1 ? '' : 's'})`);
  return l.join('\n');
}

/** Comisión vigente (%) de un tercero en una fecha: la última carga con «desde» ≤ fecha. null si no hay ninguna. */
export function comisionVigente(historial = [], fecha = '') {
  const dia = String(fecha || '').slice(0, 10);
  const vigentes = historial.filter((h) => h && Number.isFinite(Number(h.pct)) && (!dia || String(h.desde || '') <= dia))
    .sort((a, b) => String(b.desde || '').localeCompare(String(a.desde || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return vigentes.length ? Number(vigentes[0].pct) : null;
}

/** SERCOB (07/12, Felipe): el cliente le paga a SERCOB el bruto (el recibo va por el bruto) y SERCOB nos trae en efectivo
 *  el bruto MENOS su comisión. neto = lo que tiene que traer; sercob_pagado = el efectivo que ya trajo de ese cobro.
 *  pct = comisión vigente a la fecha del cobro (0 si todavía no se cargó). */
export function estadoSercob(pago, pct = 0) {
  const importe = r2(pago?.moneda === 'USD' ? pago?.importe_ars : pago?.importe);
  const comision = r2(importe * (Number(pct) || 0) / 100);
  const neto = r2(importe - comision);
  const pagado = r2(Math.min(neto, Number(pago?.sercob_pagado) || 0));
  const falta = r2(neto - pagado);
  return { importe, comision, neto, pagado, falta, estado: falta <= 0.004 ? 'pagado' : pagado > 0 ? 'parcial' : 'pendiente' };
}

/** Reparte una entrega de SERCOB (efectivo que trae de a poco) entre los netos pendientes, del más viejo al más nuevo.
 *  historial = comisiones cargadas (cada cobro usa la vigente en su fecha). */
export function repartirEntregaSercob(pagos = [], montoRaw, historial = []) {
  let resto = parseMonto(montoRaw);
  if (!(resto > 0)) return { error: 'Escribí cuánto trajo SERCOB.' };
  const cambios = [];
  for (const p of [...pagos].sort((a, b) => String(a.fecha_operacion || '').localeCompare(String(b.fecha_operacion || '')))) {
    if (resto <= 0.004) break;
    const e = estadoSercob(p, comisionVigente(historial, p.fecha_operacion) ?? 0);
    if (e.falta <= 0.004) continue;
    const aplica = r2(Math.min(e.falta, resto));
    cambios.push({ id: p.id, sercob_pagado: r2(e.pagado + aplica), aplica });
    resto = r2(resto - aplica);
  }
  return { cambios, sobra: r2(Math.max(0, resto)) };
}

// ─────────────────────────── Diferencia de cambio (cheques y e-cheqs largos) ───────────────────────────

// Criterio por cliente (03/12, administración): con qué dólar se compara lo que pagó el cliente.
export const CRITERIOS_CAMBIO = [
  ['acreditacion', 'Dólar del día que se acredita (lo normal)'],
  ['factura', 'Dólar de la factura (ej. Wilson)'],
  ['pago', 'Dólar del día que pagó (no se ajusta)'],
];
export const TOLERANCIA_USD = 3; // diferencias de 2-3 USD se perdonan si es buen pagador

/** Busca el TC (venta) del día o el último anterior en una lista [{fecha, venta}]. */
export function tcEnFecha(filas = [], fecha) {
  if (!fecha) return null;
  let mejor = null;
  for (const f of filas) if (f.fecha <= fecha && Number(f.venta) > 0 && (!mejor || f.fecha > mejor.fecha)) mejor = f;
  return mejor ? { fecha: mejor.fecha, venta: Number(mejor.venta) } : null;
}

/**
 * El cliente pagó `importeArs` en pesos (cheque o e-cheq) y en el recibo eso se tomó como dólares al TC del recibo.
 * La plata se acredita después: según el criterio del cliente se compara contra otro dólar.
 * diferenciaArs = dólares imputados × (TC de referencia − TC del recibo). Positiva = el cliente quedó debiendo → Nota de Débito;
 * negativa = pagó de más → Nota de Crédito. Si la diferencia en USD no pasa la tolerancia, se perdona.
 */
export function diferenciaCambio({ importeArs, tcRecibo, tcAcreditacion = null, tcFactura = null, criterio = 'acreditacion', toleranciaUsd = TOLERANCIA_USD } = {}) {
  const imp = Number(importeArs) || 0;
  const tr = Number(tcRecibo) || 0;
  if (!(imp > 0) || !(tr > 0)) return { error: 'Falta el importe o el dólar del recibo.' };
  const ref = criterio === 'factura' ? Number(tcFactura) || 0 : criterio === 'pago' ? tr : Number(tcAcreditacion) || 0;
  if (!(ref > 0)) return { error: criterio === 'factura' ? 'Falta el dólar de la factura.' : 'Falta el dólar del día que se acreditó.' };
  const usd = r2(imp / tr);
  const diferenciaArs = r2(usd * (ref - tr));
  const diferenciaUsd = r2(diferenciaArs / ref);
  const tol = Math.max(0, Number(toleranciaUsd) || 0);
  const perdonada = Math.abs(diferenciaUsd) <= tol;
  const tipo = Math.abs(diferenciaArs) < 0.005 ? null : diferenciaArs > 0 ? 'ND' : 'NC';
  const total = Math.abs(diferenciaArs);
  return {
    usd, tcReferencia: ref, diferenciaArs, diferenciaUsd, tipo, perdonada,
    corresponde: !!tipo && !perdonada,
    neto: r2(total / IVA), iva: r2(total - total / IVA), total: r2(total),
  };
}

export function textoDiferenciaCambio(d, { cliente = '', empresa = '', cheque = '', criterio = 'acreditacion' } = {}) {
  if (!d || d.error) return '';
  const nombre = d.tipo === 'ND' ? 'NOTA DE DÉBITO' : 'NOTA DE CRÉDITO';
  return [
    `${nombre} por diferencia de cambio · ${empresa}`,
    `Cliente: ${cliente}`,
    cheque ? `Valor: ${cheque}` : '',
    `Dólares imputados en el recibo: ${dolares(d.usd)}`,
    `Dólar de referencia (${(CRITERIOS_CAMBIO.find(([id]) => id === criterio) || [, criterio])[1]}): ${String(d.tcReferencia).replace('.', ',')}`,
    `Neto: ${pesos(d.neto)} · IVA 21 %: ${pesos(d.iva)} · Total: ${pesos(d.total)}`,
  ].filter(Boolean).join('\n');
}

// 10/12 (Felipe: «a cada uno que tenga cajas que le muestre sus cajas y el saldo con el que cerró; si cerré con 63.000,
// al día siguiente me tiene que decir abrió con tanto, si no, hay un error de caja»). Estado de HOY de una caja para la
// tarjeta «Tus cajas» del Inicio. saldo = fila de saldos_cajas_al(hoy) (apertura/entradas/salidas/cierre), cierreHoy =
// cierre de hoy (si ya cerró), anterior = último cierre antes de hoy, apertura = apertura registrada hoy.
export function estadoCajaHoy({ saldo = null, cierreHoy = null, anterior = null, apertura = null } = {}) {
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : r2(v));
  const saldoHoy = num(saldo?.cierre);
  const cerroCon = anterior && num(anterior.saldo_contado) !== null ? { fecha: String(anterior.fecha || '').slice(0, 10), monto: r2(anterior.saldo_contado) } : null;
  const ap = aperturaDeCaja({ cierreAnterior: anterior, aperturaSistema: num(saldo?.apertura), contado: apertura ? apertura.contado : null });
  const estado = cierreHoy ? 'cerrada' : apertura ? 'abierta' : 'sin_abrir';
  const avisos = [];
  if (ap.diferenciaConteo !== null && Math.abs(ap.diferenciaConteo) >= 0.005) avisos.push({ tipo: 'conteo', monto: ap.diferenciaConteo, texto: 'Al abrir se contó distinto de lo que se cerró ayer.' });
  else if (ap.diferenciaSistema) avisos.push({ tipo: 'sistema', monto: ap.diferenciaSistema, texto: 'El sistema no arranca donde se cerró: hay movimientos con fecha vieja cargados después del cierre.' });
  const difCierre = cierreHoy ? num(cierreHoy.diferencia) : null;
  if (difCierre) avisos.push({ tipo: 'cierre', monto: difCierre, texto: 'Hoy cerró con diferencia entre lo contado y el sistema.' });
  return { estado, saldoHoy, cerroCon, abrioCon: ap.contado, cerroHoy: cierreHoy ? num(cierreHoy.saldo_contado) : null, avisos };
}

// ─────────────────────────── Numeración de recibos (11/12) ───────────────────────────

/**
 * 11/12 (Felipe: «que Nahuel y Juan Manuel puedan editar el número, por si hicieron uno manual, y que después siga
 * correlativa»): el número que sigue = el MAYOR usado + 1, en el punto de venta del último recibo (los números van
 * «0006-00001234»; también acepta números sueltos). La lista llega del más nuevo al más viejo.
 */
export function proximoNumeroRecibo(nros = []) {
  const leidos = (nros || []).map((n) => String(n || '').trim()).map((n) => {
    const m = n.match(/^(\d{1,5})\s*-\s*(\d{1,10})$/);
    if (m) return { pv: m[1], num: Number(m[2]), largo: m[2].length };
    return /^\d{1,10}$/.test(n) ? { pv: null, num: Number(n), largo: n.length } : null;
  }).filter(Boolean);
  if (!leidos.length) return '';
  const pv = leidos[0].pv;
  const mismos = leidos.filter((x) => x.pv === pv);
  const max = mismos.reduce((a, x) => (x.num > a.num ? x : a), mismos[0]);
  const sigue = String(max.num + 1).padStart(max.largo, '0');
  return pv == null ? sigue : `${pv}-${sigue}`;
}

// ─────────────────────────── Cajas: una tarjeta por caja con sus dos monedas (11/12) ───────────────────────────

const SIN_MONEDA = /\s*[(-]?\s*(pesos|ars|\$|d[oó]lares|usd|u\$s)\s*\)?\s*$/i;
/** Nombre de la caja sin la moneda: «Caja Resinplast MdP (dólares)» → «Caja Resinplast MdP». */
export const nombreSinMoneda = (nombre = '') => String(nombre || '').replace(SIN_MONEDA, '').trim() || String(nombre || '').trim();

/**
 * 11/12 (Felipe: «unificaría: caja Imperpur en pesos y dólares, y la de Resinplast también»): en pantalla, las cajas de
 * efectivo con el mismo nombre (sin la moneda) y la misma empresa van juntas en una tarjeta con sus dos monedas. En la
 * base siguen siendo filas separadas (pesos y dólares nunca se suman). Respeta el orden de entrada.
 * Devuelve [{ key, nombre, cajas: [pesos, dólares…] }].
 */
export function agruparCajasPorMoneda(cajas = []) {
  const grupos = [];
  const porClave = new Map();
  for (const c of cajas || []) {
    const juntable = c.tipo === 'caja';
    const key = juntable ? `${String(c.unidad_id || '')}|${nombreSinMoneda(c.nombre).toLowerCase()}` : `solo|${c.id}`;
    if (!porClave.has(key)) { const g = { key, nombre: juntable ? nombreSinMoneda(c.nombre) : c.nombre, cajas: [] }; porClave.set(key, g); grupos.push(g); }
    porClave.get(key).cajas.push(c);
  }
  for (const g of grupos) g.cajas.sort((a, b) => (a.moneda === 'USD') - (b.moneda === 'USD'));
  return grupos;
}

/** Total por moneda (pesos y dólares por separado, nunca sumados entre sí). saldoDe(c) elige qué saldo usar. */
export function totalesPorMoneda(cajas = [], saldoDe = (c) => c.saldo) {
  const t = { ARS: 0, USD: 0, hayUsd: false };
  for (const c of cajas || []) {
    const v = Number(saldoDe(c)) || 0;
    if (c.moneda === 'USD') { t.USD = r2(t.USD + v); t.hayUsd = true; } else t.ARS = r2(t.ARS + v);
  }
  return t;
}
