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

// Precio de rendición a MAS TIN por kilo (USD, sin IVA). Tomado de la LP 1208 (04/12/26): 618 SP y 770 IR a 3,80; ISO PM
// a 3,40. A CONFIRMAR con Felipe si es por producto o general; lo que no está acá queda «sin precio» y se avisa.
export const RENDICION = { 'SP-618': 3.8, '770IR': 3.8, ISOPMTAM: 3.4 };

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
 * Remito «por cuenta y orden de MAS-TIN» desde la factura 0003. factura: { numero, fecha, cliente, total, tc };
 * cliente: ficha de contabilium_clientes ({ cuit, ciudad, provincia, telefono, raw }); opciones: { numero, fecha,
 * transporte, condicionVenta }. Devuelve { doc, avisos }.
 */
export function remitoDesdeFactura(factura = {}, items = [], cliente = {}, opciones = {}) {
  const raw = cliente?.raw || {};
  const renglones = renglonesFactura(items);
  const avisos = [];
  if (!renglones.length) avisos.push('La factura no tiene productos.');
  if (!opciones.numero) avisos.push('Falta el número de remito (talonario 0002).');
  if (!opciones.transporte) avisos.push('Falta el transporte.');
  const ciudad = String(cliente?.ciudad || '').toUpperCase() === 'SIN IDENTIFICAR' ? '' : (cliente?.ciudad || '');
  const tc = Number(factura.tc) || 0;
  return {
    avisos,
    doc: {
      tipo: 'remito',
      numero: opciones.numero || '',
      fecha: fechaCorta(opciones.fecha || factura.fecha),
      factura: factura.numero || '',
      razon: factura.cliente || cliente?.razon_social || '',
      domicilio: raw.Domicilio || '',
      cp: raw.Cp || raw.CodigoPostal || '',
      telefono: cliente?.telefono || raw.Telefono || '',
      ubicacion: [ciudad, cliente?.provincia].filter(Boolean).join(', '),
      condicionVenta: opciones.condicionVenta || 'Cuenta corriente',
      cuit: cuitTexto(cliente?.cuit),
      condicionIva: CONDICION_IVA[raw.CondicionIva] || raw.CondicionIva || '',
      renglones: renglones.map((r) => ({ cantidad: r.cantidad, codigo: r.codigo, descripcion: r.descripcion })),
      cantidadTotal: r2(renglones.reduce((s, r) => s + r.cantidad, 0)),
      // VPS: valor del total de la factura en pesos (con IVA) al dólar de la factura.
      vps: tc ? r2((Number(factura.total) || 0) * tc) : null,
      transporte: opciones.transporte || '',
      leyenda: LEYENDA,
    },
  };
}

/**
 * LP: una o varias facturas 0003 rendidas a MAS TIN. Por renglón: venta (precio de la factura) − rendición = comisión.
 * facturas: [{ numero, fecha, cliente, cuit, tc, items }]. Totales en USD y en pesos (cada factura a su dólar).
 */
export function lpDesdeFacturas(facturas = [], opciones = {}) {
  const precios = { ...RENDICION, ...(opciones.precios || {}) };
  const avisos = [];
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
