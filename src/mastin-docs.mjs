// 9/12 (Felipe): remito y «cuenta de venta y líquido producto» (LP) de MAS TIN armados solos desde la factura 0003 de
// Nicolás, en vez de copiarlos a mano de la factura a la planilla «Remitos 1101-1600». Lógica pura (datos → documento);
// el PDF lo dibuja src/mastin-docs-pdf.mjs. El CAI de la imprenta se agrega como imagen (con su vencimiento), igual que
// una firma en el editor de PDF.
import { codigoDe, productoDe } from './mastin-pedidos.mjs';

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
 * condicionVenta }. VPS = neto (sin IVA) × dólar de cada comprobante, como la planilla. Devuelve { doc, avisos }.
 */
export function remitoDesdeFacturas(facturas = [], cliente = {}, opciones = {}) {
  const lista = (Array.isArray(facturas) ? facturas : [facturas]).filter(Boolean);
  const raw = cliente?.raw || {};
  const avisos = [];
  if (!lista.length) avisos.push('Elegí al menos una factura.');
  if (lista.length > REMITO_MAX_FACTURAS) avisos.push(`Un remito lleva hasta ${REMITO_MAX_FACTURAS} comprobantes.`);
  const nombres = new Set(lista.map((f) => String(f.cliente || '').trim().toUpperCase()).filter(Boolean));
  if (nombres.size > 1) avisos.push('Las facturas son de clientes distintos: un remito es para un solo cliente.');
  const renglones = renglonesFactura(lista.flatMap((f) => f.items || []));
  if (lista.length && !renglones.length) avisos.push('Las facturas no tienen productos.');
  if (!opciones.numero) avisos.push('Falta el número de remito (talonario 0002).');
  if (!opciones.transporte) avisos.push('Falta el transporte.');
  const sinTc = lista.filter((f) => !(Number(f.tc) > 0));
  if (sinTc.length) avisos.push(`Sin dólar en ${sinTc.map((f) => f.numero).join(', ')}: el VPS queda incompleto.`);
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
      vps: lista.length && !sinTc.length ? r2(lista.reduce((s, f) => s + (Number(f.neto) || 0) * Number(f.tc), 0)) : null,
      transporte: opciones.transporte || '',
      leyenda: LEYENDA,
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
 * LP: una o varias facturas 0003 rendidas a MAS TIN. Por renglón: venta (precio de la factura) − rendición = comisión.
 * facturas: [{ numero, fecha, cliente, cuit, tc, items }]. Totales en USD y en pesos (cada factura a su dólar).
 */
export function lpDesdeFacturas(facturas = [], opciones = {}) {
  const precios = { ...RENDICION, ...(opciones.precios || {}) };
  const avisos = [];
  const clientes = new Set((facturas || []).map((f) => String(f.cuit || f.cliente || '').trim()).filter(Boolean));
  if (clientes.size > LP_MAX_CLIENTES) avisos.push(`Una LP lleva hasta ${LP_MAX_CLIENTES} clientes.`);
  const bloques = [];
  const tot = { ventaUsd: 0, comisionUsd: 0, netoUsd: 0, ventaArs: 0, comisionArs: 0, netoArs: 0 };
  for (const f of facturas || []) {
    const tc = Number(f.tc) || 0;
    if (!tc) avisos.push(`La factura ${f.numero} no tiene dólar: no se pasa a pesos.`);
    const filas = renglonesFactura(f.items).map((r) => {
      const rend = precios[r.codigo];
      if (rend == null) avisos.push(`Sin precio de rendición para ${r.descripcion} (${r.codigo}).`);
      const neto = rend == null ? null : r2(r.cantidad * rend);
      return { fecha: fechaCorta(f.fecha), codigo: r.codigo, descripcion: r.descripcion, cantidad: r.cantidad, precio: r.precio, venta: r.neto, rendicion: rend ?? null, neto, comision: neto == null ? null : r2(r.neto - neto) };
    });
    const venta = r2(filas.reduce((s, x) => s + x.venta, 0));
    const neto = r2(filas.reduce((s, x) => s + (x.neto ?? 0), 0));
    const comision = r2(venta - neto);
    tot.ventaUsd += venta; tot.netoUsd += neto; tot.comisionUsd += comision;
    if (tc) { tot.ventaArs += venta * tc; tot.netoArs += neto * tc; tot.comisionArs += comision * tc; }
    bloques.push({ factura: f.numero, cliente: f.cliente, cuit: cuitTexto(f.cuit), tc, filas, venta, neto, comision, ventaArs: tc ? r2(venta * tc) : null, netoArs: tc ? r2(neto * tc) : null, comisionArs: tc ? r2(comision * tc) : null });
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

/** ¿El CAI cargado sirve para esta fecha? cai: { numero, vence (AAAA-MM-DD), desde, hasta }. */
export function caiVigente(cai, fecha = new Date().toISOString().slice(0, 10)) {
  if (!cai?.vence) return { ok: false, motivo: 'Falta cargar el CAI de la imprenta.' };
  if (cai.vence < fecha) return { ok: false, motivo: `El CAI venció el ${fechaCorta(cai.vence)}: pedile el nuevo a la imprenta.` };
  const dias = Math.round((Date.parse(cai.vence) - Date.parse(fecha)) / 86400000);
  return { ok: true, motivo: dias <= 30 ? `El CAI vence en ${dias} días.` : '' };
}
